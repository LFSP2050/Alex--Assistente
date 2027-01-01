import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { getTodoistSessionOrPersistent } from "@/lib/todoist-auth";
import { issueActionConfirmation, type ConfirmableAction } from "@/lib/action-confirmation";
import { createActionProposal } from "@/lib/action-proposals";
import { isMetricoolMediaCompatible, parseMetricoolLocalDateTime } from "@/lib/metricool";

export const runtime = "nodejs";

type RecordValue = Record<string, unknown>;
const actions = new Set<ConfirmableAction>([
  "calendar.create", "calendar.update", "calendar.delete",
  "task.create", "task.complete", "todoist.create", "todoist.complete", "todoist.update", "metricool.post.create", "home.service",
]);

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function date(value: unknown) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : "";
}

function normalizePayload(action: ConfirmableAction, input: RecordValue): RecordValue | null {
  if (action === "calendar.create") {
    const summary = text(input.summary, 200), start = date(input.start), end = date(input.end);
    if (!summary || !start || !end || Date.parse(end) <= Date.parse(start)) return null;
    return { summary, start, end };
  }
  if (action === "calendar.update") {
    const eventId = text(input.eventId, 512);
    const calendarId = text(input.calendarId, 512) || "primary";
    const summary = text(input.summary, 200);
    const start = input.start === undefined ? "" : date(input.start);
    const end = input.end === undefined ? "" : date(input.end);
    if (!eventId || (input.start !== undefined && !start) || (input.end !== undefined && !end) ||
      (!summary && !start && !end) || (start && end && Date.parse(end) <= Date.parse(start))) return null;
    return { eventId, calendarId, ...(summary ? { summary } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}) };
  }
  if (action === "calendar.delete") {
    const eventId = text(input.eventId, 512);
    const calendarId = text(input.calendarId, 512) || "primary";
    return eventId ? { eventId, calendarId } : null;
  }
  if (action === "task.create") {
    const title = text(input.title, 200);
    const category = ["important", "meeting", "shift", "simple"].includes(String(input.category)) ? String(input.category) : "simple";
    const due = date(input.due);
    if (!title || !due || Date.parse(due) <= Date.now()) return null;
    return { title, category, due };
  }
  if (action === "task.complete") {
    const taskId = text(input.taskId, 512);
    return taskId ? { taskId, status: "completed" } : null;
  }
  if (action === "metricool.post.create") {
    const postText = text(input.text, 5_000);
    const dateTime = typeof input.dateTime === "string" && Number.isFinite(parseMetricoolLocalDateTime(input.dateTime)) ? input.dateTime : "";
    const allowed = new Set(["facebook", "instagram", "tiktok", "youtube", "linkedin", "twitter", "threads", "bluesky"]);
    const brandId = typeof input.brandId === "string" && /^\d+$/.test(input.brandId) ? input.brandId : "";
    const providers = Array.isArray(input.providers) ? input.providers : [];
    const media = Array.isArray(input.media) ? input.media : [];
    const youtubeTitle = text(input.youtubeTitle, 100);
    const youtubeType = input.youtubeType === "short" ? "short" : "video";
    const youtubeMadeForKids = input.youtubeMadeForKids === true;
    if (!postText || !dateTime || parseMetricoolLocalDateTime(dateTime) <= Date.now() || !brandId || providers.length < 1 || providers.length > 5 ||
      (providers.includes("youtube") && (typeof input.youtubeMadeForKids !== "boolean" || (input.youtubeType !== undefined && !["video", "short"].includes(String(input.youtubeType))))) ||
      !providers.every(value => typeof value === "string" && allowed.has(value)) || new Set(providers).size !== providers.length ||
      media.length > 10 || !media.every(value => typeof value === "string" && value.length <= 2048 && /^https:\/\//.test(value) && isMetricoolMediaCompatible(value, providers as string[])) ||
      (providers.includes("youtube") && (!youtubeTitle || !media.some(value => typeof value === "string" && /\.(mp4|mov)(\?|#|$)/i.test(value))))) return null;
    return { text: postText, dateTime, providers, media, brandId, ...(providers.includes("youtube") ? { youtubeTitle, youtubeType, youtubeMadeForKids } : {}) };
  }
  if (action === "todoist.create") {
    const content = text(input.content, 500);
    const projectId = text(input.projectId, 128);
    const dueString = text(input.dueString, 200);
    const priority = ["p1", "p2", "p3", "p4"].includes(String(input.priority)) ? String(input.priority) : "";
    if (!content) return null;
    return { content, ...(projectId ? { projectId } : {}), ...(dueString ? { dueString } : {}), ...(priority ? { priority } : {}) };
  }
  if (action === "todoist.complete") {
    const taskId = text(input.taskId, 128);
    const content = text(input.content, 500);
    if (!taskId || !content) return null;
    return { taskId, content };
  }
  if (action === "todoist.update") {
    const taskId = text(input.taskId, 128);
    const content = text(input.content, 500);
    const priority = ["p1", "p2", "p3", "p4"].includes(String(input.priority)) ? String(input.priority) : "";
    if (!taskId || !content || !priority) return null;
    return { taskId, content, priority };
  }
  if (action === "home.service") {
    const services: Record<string, string[]> = {
      light: ["turn_on", "turn_off", "toggle"],
      switch: ["turn_on", "turn_off", "toggle"],
      cover: ["open_cover", "close_cover", "stop_cover"],
      climate: ["turn_off"],
      scene: ["turn_on"],
      script: ["turn_on"],
    };
    const domain = text(input.domain, 40);
    const service = text(input.service, 40);
    const entityIds = Array.isArray(input.entityIds) ? input.entityIds : [];
    if (!Object.prototype.hasOwnProperty.call(services, domain) || !services[domain].includes(service) ||
        entityIds.length < 1 || entityIds.length > 20 ||
        !entityIds.every(id => typeof id === "string" && id.length <= 200 && id.startsWith(domain + "."))) return null;
    return { domain, service, entityIds };
  }
  return null;
}

function summaryFor(action: ConfirmableAction, payload: RecordValue) {
  switch (action) {
    case "calendar.create": return "Confirmas a criação deste evento no Google Calendar?\n\n" + payload.summary + "\nInício: " + payload.start + "\nFim: " + payload.end + "\n\nEsta ação altera a tua agenda.";
    case "calendar.update": return "Confirmas a alteração deste evento no Google Calendar?\n\nEvento: " + payload.eventId + "\n" + (payload.summary ? "Título: " + payload.summary + "\n" : "") + (payload.start ? "Início: " + payload.start + "\n" : "") + (payload.end ? "Fim: " + payload.end + "\n" : "");
    case "calendar.delete": return "Confirmas a eliminação do evento " + payload.eventId + " do Google Calendar?\n\nEsta ação não pode ser desfeita pelo ALEX.";
    case "task.create": return "Confirmas a criação desta tarefa ALEX no Google Calendar?\n\n" + payload.title + "\nCategoria: " + payload.category + "\nData: " + payload.due;
    case "task.complete": return "Confirmas que pretendes marcar a tarefa " + payload.taskId + " como concluída?";
    case "todoist.create": return "Confirmas a criação desta tarefa no Todoist?\n\n" + payload.content + (payload.dueString ? "\nPrazo: " + payload.dueString : "") + (payload.priority ? "\nPrioridade: " + payload.priority : "");
    case "todoist.complete": return "Confirmas que pretendes marcar esta tarefa como concluída no Todoist?\n\n" + payload.content;
    case "todoist.update": return "Confirmas a alteração desta tarefa no Todoist?\n\nID: " + payload.taskId + "\nNovo título: " + payload.content + "\nNova prioridade: " + payload.priority + "\n\nA tarefa ainda não foi alterada.";
    case "metricool.post.create": return "Confirmas o agendamento desta publicação no Metricool?\n\n" + payload.text + "\nRedes: " + (payload.providers as string[]).join(", ") + "\nData: " + payload.dateTime + (payload.youtubeTitle ? "\nTítulo YouTube: " + payload.youtubeTitle + "\nFormato: " + payload.youtubeType + "\nDestinado a crianças: " + (payload.youtubeMadeForKids ? "Sim" : "Não") : "") + "\nMultimédia: " + (payload.media as string[]).length + " ficheiro(s).\n\nA publicação será agendada para publicação automática nas redes selecionadas.";
    case "home.service": return "Confirmas o controlo do dispositivo Home Assistant?\n\n" + payload.domain + "." + payload.service + "\nEntidades: " + (payload.entityIds as string[]).join(", ") + "\n\nEsta ação altera dispositivos da tua casa.";
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "action-prepare", 20, 60_000);
  if (limited) return limited;

  try {
    const body = await readBoundedJson(request, 8_192) as RecordValue;
    const action = body?.action as ConfirmableAction;
    if (!actions.has(action)) return NextResponse.json({ error: "Ação de confirmação desconhecida." }, { status: 400 });
    if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
      return NextResponse.json({ error: "Dados da ação inválidos." }, { status: 400 });
    }

    let owner = "";
    if (action.startsWith("todoist.")) {
      const google = await getGoogleSessionOrPersistent(request);
      if (!google) return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX." }, { status: 401 });
      const session = await getTodoistSessionOrPersistent(request);
      if (!session || session.owner_email.trim().toLowerCase() !== google.email.trim().toLowerCase()) return NextResponse.json({ error: "Liga o Todoist à mesma conta proprietária do ALEX." }, { status: 401 });
      owner = session.owner_email.toLowerCase();
    } else {
      const session = await getGoogleSessionOrPersistent(request);
      if (!session) return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
      owner = session.sub;
    }

    const payload = normalizePayload(action, body.payload as RecordValue);
    if (!payload) return NextResponse.json({ error: "Os dados da ação são inválidos ou incompletos." }, { status: 400 });
    const confirmationToken = issueActionConfirmation(action, payload, owner);
    const summary = summaryFor(action, payload);
    const proposal = await createActionProposal({ owner, action, payload, token: confirmationToken, summary });
    return NextResponse.json({
      confirmationToken,
      proposalId: proposal.id,
      summary,
      expiresInSeconds: 300,
      policy: "explicit_confirmation_required",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível preparar a confirmação." }, { status: 503 });
  }
}
