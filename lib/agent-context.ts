import {
  getPersistentGoogleSession,
  googleCalendarRequest,
  savePersistentGoogleSession,
} from "@/lib/google-auth";
import { getPersistentTodoistSession, todoistRequest } from "@/lib/todoist-auth";
import { searchFirecrawl } from "@/lib/firecrawl";

const LISBON_TIME_ZONE = "Europe/Lisbon";
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;

type AgentSource = { title: string; url: string };

type AgentContextResult = {
  context: string;
  toolsUsed: string[];
  sources: AgentSource[];
  creditsEstimate: number;
};

function needsCalendar(message: string) {
  return /agenda|calend[aá]rio|compromissos|eventos|turnos?|reuni[aã]o|consulta|o que tenho (?:hoje|amanhã|esta semana)|o que está marcado|como está (?:o meu dia|a minha agenda)|quando trabalho/i.test(message);
}

function needsTasks(message: string) {
  return /tarefas?|todoist|pendentes?|atrasad[oa]s?|prazos?|a fazer|o que falta fazer|o que tenho para fazer/i.test(message);
}

function needsResearch(message: string) {
  return /pesquis(?:a|ar)|na web|na internet|not[ií]cias|atualidade|mais recente|mais atual|atualizado|pre[cç]o atual|quanto custa|fontes|site oficial|verifica online/i.test(message);
}

async function collectCalendarContext() {
  const session = await getPersistentGoogleSession();
  if (!session) return "Google Calendar: não existe uma sessão ligada.";

  const now = new Date();
  const params = new URLSearchParams({
    singleEvents: "true",
    showDeleted: "false",
    orderBy: "startTime",
    maxResults: "100",
    timeMin: now.toISOString(),
    timeMax: new Date(now.getTime() + TWO_WEEKS).toISOString(),
    timeZone: LISBON_TIME_ZONE,
  });
  const result = await googleCalendarRequest(
    session,
    "/calendars/primary/events?" + params.toString(),
  );
  await savePersistentGoogleSession(result.session);

  const events = Array.isArray(result.data?.items) ? result.data.items : [];
  const summary = events.map((event: any) => ({
    title: typeof event.summary === "string" ? event.summary : "Evento sem título",
    start: event.start?.dateTime || event.start?.date || null,
    end: event.end?.dateTime || event.end?.date || null,
    location: typeof event.location === "string" ? event.location : undefined,
    status: event.status || "confirmed",
  }));

  return [
    `Google Calendar — fuso horário ${LISBON_TIME_ZONE}; próximos 14 dias; ${summary.length} eventos.`,
    JSON.stringify(summary),
  ].join("\n");
}

async function collectTodoistContext() {
  const session = await getPersistentTodoistSession();
  if (!session) return "Todoist: não existe uma sessão ligada.";

  let cursor = "";
  const tasks: any[] = [];
  for (let page = 0; page < 2; page++) {
    const suffix = cursor ? "&cursor=" + encodeURIComponent(cursor) : "";
    const result = await todoistRequest(session, "/tasks?limit=100" + suffix);
    tasks.push(...(result.data?.results || []));
    cursor = result.data?.next_cursor || "";
    if (!cursor) break;
  }

  const active = tasks
    .filter((task: any) => !task.checked && !task.is_deleted)
    .slice(0, 100)
    .map((task: any) => ({
      title: typeof task.content === "string" ? task.content : "Tarefa sem título",
      due: task.due?.datetime || task.due?.date || null,
      priority: task.priority || 1,
      projectId: task.project_id || undefined,
    }));

  return [
    `Todoist — ${active.length} tarefas ativas apresentadas (máximo 100).`,
    JSON.stringify(active),
  ].join("\n");
}

export async function collectAgentContext(message: string): Promise<AgentContextResult> {
  const sections: string[] = [];
  const toolsUsed: string[] = [];
  const sources: AgentSource[] = [];
  let creditsEstimate = 0;

  if (needsCalendar(message)) {
    try {
      const calendarContext = await collectCalendarContext();
      sections.push(calendarContext);
      if (!calendarContext.startsWith("Google Calendar: não existe uma sessão ligada.")) toolsUsed.push("Google Calendar");
    } catch {
      sections.push("Google Calendar: não foi possível consultar os eventos. A ligação pode precisar de ser renovada.");
    }
  }

  if (needsTasks(message)) {
    try {
      const todoistContext = await collectTodoistContext();
      sections.push(todoistContext);
      if (!todoistContext.startsWith("Todoist: não existe uma sessão ligada.")) toolsUsed.push("Todoist");
    } catch {
      sections.push("Todoist: não foi possível consultar as tarefas. A autorização pode ter expirado; é necessário voltar a ligar a conta.");
    }
  }

  if (needsResearch(message)) {
    try {
      const research = await searchFirecrawl(message.slice(0, 500));
      creditsEstimate += research.creditsEstimate;
      sources.push(...research.results.map((item) => ({ title: item.title, url: item.url })));
      sections.push([
        `Pesquisa Web via Firecrawl — estimativa de ${research.creditsEstimate} créditos; ${research.results.length} resultados.`,
        JSON.stringify(research.results),
      ].join("\n"));
      toolsUsed.push("Firecrawl");
    } catch {
      sections.push("Pesquisa Web: não foi possível obter resultados atuais. Não apresentes informação como verificada na Web.");
    }
  }

  return {
    context: sections.join("\n\n"),
    toolsUsed,
    sources,
    creditsEstimate,
  };
}
