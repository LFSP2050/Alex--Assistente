import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit } from "@/lib/api-security";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { createAlexaBinding, readAlexaBinding, type AlexaBinding } from "@/lib/alexa-binding";
import {
  allowedOwnerEmail, getPersistentGoogleSession, googleCalendarRequest,
  savePersistentGoogleSession, seal, unseal,
} from "@/lib/google-auth";
import { getPersistentTodoistSession, todoistRequest } from "@/lib/todoist-auth";
import {
  isExpectedAlexaSkill, isFreshAlexaTimestamp, readAlexaRawBody, verifyAlexaRequestSignature,
} from "@/lib/alexa-security";

export const runtime = "nodejs";
export const maxDuration = 10;

const SKILL_ID = "amzn1.ask.skill.167e0f00-960b-4964-8e62-f8eb0fc48b19";
const MAX_BODY_BYTES = 32 * 1024;
const TIME_ZONE = "Europe/Lisbon";
const pairingAttempts = new Map<string, { count: number; resetAt: number }>();

type AlexaEnvelope = {
  request?: { type?: string; timestamp?: string; intent?: { name?: string; slots?: Record<string, { value?: string }> } };
  session?: { application?: { applicationId?: string }; user?: { userId?: string } };
  context?: { System?: { application?: { applicationId?: string }; user?: { userId?: string } } };
};

function alexaResponse(text: string, shouldEndSession = true) {
  return NextResponse.json({ version: "1.0", response: {
    outputSpeech: { type: "PlainText", text: text.slice(0, 7500) }, shouldEndSession,
  } }, { headers: { "Cache-Control": "no-store" } });
}

async function persistAlexaDiagnostic(stage: string, detail: string) {
  try {
    const store = getD1PrivateStore();
    if (!store) return;
    await store.write("alex/diagnostics/alexa/latest", JSON.stringify({
      at: new Date().toISOString(),
      eventId: randomUUID(),
      stage,
      detail: detail.slice(0, 160),
    }));
  } catch (error) {
    console.error("[alexa] diagnostic persistence failed:", error instanceof Error ? error.name : "unknown");
  }
}

function getAlexaUserId(envelope: AlexaEnvelope): string | null {
  const value = envelope.context?.System?.user?.userId || envelope.session?.user?.userId;
  return typeof value === "string" && value.length >= 20 && value.length <= 512 ? value : null;
}

function safeCodeEquals(provided: string, expected: string): boolean {
  const left = Buffer.from(provided, "utf8"), right = Buffer.from(expected, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function pairingRateLimited(userId: string): boolean {
  const now = Date.now();
  let bucket = pairingAttempts.get(userId);
  if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + 60_000 };
  bucket.count += 1;
  pairingAttempts.set(userId, bucket);
  if (pairingAttempts.size > 1000) {
    for (const [key, value] of pairingAttempts) if (value.resetAt <= now) pairingAttempts.delete(key);
  }
  return bucket.count > 5;
}

async function readBinding(): Promise<AlexaBinding | null> {
  const store = getD1PrivateStore();
  if (!store) throw new Error("Armazenamento persistente D1 indisponível.");
  return readAlexaBinding(store, unseal);
}

async function createBinding(binding: AlexaBinding): Promise<boolean> {
  const store = getD1PrivateStore();
  if (!store) throw new Error("Armazenamento persistente D1 indisponível.");
  return createAlexaBinding(store, binding, seal);
}

function zonedMidnightUtc(year: number, month: number, day: number): Date {
  const guess = Date.UTC(year, month - 1, day, 0, 0, 0);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(guess));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const representedAsUtc = Date.UTC(
    Number(values.year), Number(values.month) - 1, Number(values.day),
    Number(values.hour), Number(values.minute), Number(values.second),
  );
  return new Date(guess - (representedAsUtc - guess));
}

function localDayRange(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const year = Number(values.year), month = Number(values.month), day = Number(values.day);
  const start = zonedMidnightUtc(year, month, day);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const end = zonedMidnightUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
  return { start, end, date: `${values.year}-${values.month}-${values.day}` };
}

function spokenTime(value: string) {
  return new Intl.DateTimeFormat("pt-PT", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}
function eventStart(event: any): string | null { return event?.start?.dateTime || event?.start?.date || null; }

async function readCalendarEvents(session: NonNullable<Awaited<ReturnType<typeof getPersistentGoogleSession>>>, timeMin: Date, timeMax?: Date) {
  const query = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: "100", timeMin: timeMin.toISOString() });
  if (timeMax) query.set("timeMax", timeMax.toISOString());
  const { data, session: valid } = await googleCalendarRequest(session, "/calendars/primary/events?" + query.toString());
  if (valid !== session) await savePersistentGoogleSession(valid);
  return Array.isArray(data?.items) ? data.items.filter((event: any) => event.status !== "cancelled") : [];
}

async function getOwnerGoogleSession() {
  const session = await getPersistentGoogleSession();
  const allowed = allowedOwnerEmail();
  return session && allowed && session.email.toLowerCase() === allowed ? session : null;
}

async function pairAlexa(envelope: AlexaEnvelope, userId: string, ownerEmail: string) {
  if (pairingRateLimited(userId)) return alexaResponse("Foram feitas demasiadas tentativas de associação. Tenta novamente dentro de um minuto.");
  const existing = await readBinding();
  if (existing) return existing.userId === userId
    ? alexaResponse("Este Echo já está associado ao ALEX.")
    : alexaResponse("O ALEX já está associado a outro utilizador. Não foi feita qualquer alteração.");

  const expectedCode = process.env.ALEXA_PAIRING_CODE || "";
  const suppliedCode = envelope.request?.intent?.slots?.pairingCode?.value || "";
  if (!/^\d{8}$/.test(expectedCode) || !/^\d{8}$/.test(suppliedCode) || !safeCodeEquals(suppliedCode, expectedCode)) {
    return alexaResponse("O código de associação não é válido. Verifica os oito algarismos e tenta novamente.");
  }
  const binding: AlexaBinding = { userId, ownerEmail, skillId: SKILL_ID, pairedAt: new Date().toISOString() };
  if (await createBinding(binding)) return alexaResponse("Echo associado com sucesso ao ALEX. Já podes consultar a tua agenda e as tuas tarefas.");
  const afterRace = await readBinding();
  return afterRace?.userId === userId
    ? alexaResponse("Este Echo já está associado ao ALEX.")
    : alexaResponse("Não foi possível concluir a associação. Contacta o ALEX para verificar a configuração.");
}

async function getTodoistTasks() {
  const session = await getPersistentTodoistSession();
  if (!session) return [];
  const { data } = await todoistRequest(session, "/tasks?limit=100");
  return Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
}

async function getTodayPlan(session: NonNullable<Awaited<ReturnType<typeof getPersistentGoogleSession>>>) {
  const range = localDayRange();
  const events = await readCalendarEvents(session, range.start, range.end);
  const lines = events.slice(0, 6).map((event: any) => {
    const start = eventStart(event);
    const title = typeof event.summary === "string" && event.summary.trim() ? event.summary.trim() : "Compromisso sem título";
    return start && event.start?.dateTime ? `${spokenTime(start)}: ${title}` : `Durante todo o dia: ${title}`;
  });
  try {
    const tasks = await getTodoistTasks();
    const dueToday = tasks.filter((task: any) => {
      const dueDate = task?.due?.date || task?.due?.datetime;
      return typeof dueDate === "string" && dueDate.slice(0, 10) === range.date && !task.is_completed;
    }).slice(0, 4);
    for (const task of dueToday) lines.push(`Tarefa: ${String(task.content || "Tarefa sem título").slice(0, 120)}`);
  } catch { /* The calendar plan remains useful when Todoist is unavailable. */ }
  if (!lines.length) return "Não tens compromissos nem tarefas com vencimento para hoje.";
  const more = events.length > 6 ? ` E ainda tens mais ${events.length - 6} compromissos.` : "";
  return "O teu plano para hoje. " + lines.join(". ") + "." + more;
}

async function getNextEvent(session: NonNullable<Awaited<ReturnType<typeof getPersistentGoogleSession>>>) {
  const now = new Date();
  const events = await readCalendarEvents(session, now, new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000));
  const next = events.find((event: any) => {
    const start = eventStart(event);
    return start && (event.start?.dateTime ? Date.parse(start) >= now.getTime() : Date.parse(start + "T00:00:00Z") >= now.getTime());
  });
  if (!next) return "Não encontrei próximos compromissos no teu calendário para os próximos trinta dias.";
  const start = eventStart(next), title = typeof next.summary === "string" && next.summary.trim() ? next.summary.trim() : "Compromisso sem título";
  if (!start) return "Não encontrei próximos compromissos no teu calendário para os próximos trinta dias.";
  if (!next.start?.dateTime) return "O teu próximo compromisso é " + title + ", durante todo o dia " + start + ".";
  const date = new Intl.DateTimeFormat("pt-PT", { timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long" }).format(new Date(String(start)));
  return "O teu próximo compromisso é " + title + ", " + date + " às " + spokenTime(start) + ".";
}

async function getOpenTasks(session: NonNullable<Awaited<ReturnType<typeof getPersistentGoogleSession>>>) {
  const now = new Date();
  const [calendarTasks, todoistTasks] = await Promise.all([
    readCalendarEvents(session, new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000), new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000))
      .then((events) => events.filter((event: any) =>
        event.extendedProperties?.private?.alexTask === "true" &&
        event.extendedProperties?.private?.alexTaskStatus !== "completed"
      ).map((event: any) => event.extendedProperties?.private?.originalTitle || event.summary || "Tarefa ALEX")),
    getTodoistTasks().catch(() => []),
  ]);
  const tasks = [
    ...calendarTasks.slice(0, 8).map((title: string) => "ALEX: " + title),
    ...todoistTasks.filter((task: any) => !task.is_completed).slice(0, 8).map((task: any) => "Todoist: " + String(task.content || "Tarefa sem título").slice(0, 120)),
  ].slice(0, 10);
  return tasks.length ? "Tens " + tasks.length + " tarefas pendentes. " + tasks.join(". ") + "." :
    "Não tens tarefas pendentes registadas no ALEX ou no Todoist.";
}

export async function POST(request: NextRequest) {
  if (!getD1PrivateStore()) {
    return NextResponse.json({ error: "Armazenamento persistente Alexa indisponível." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const limited = await enforceDistributedRateLimit(request, "alexa-skill", 30, 60_000);
  if (limited) return limited;
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return NextResponse.json({ error: "Tipo de conteúdo inválido." }, { status: 400 });
  }

  let rawBody: string, envelope: AlexaEnvelope;
  try {
    rawBody = await readAlexaRawBody(request, MAX_BODY_BYTES);
    await verifyAlexaRequestSignature(rawBody, request.headers.get("signaturecertchainurl"), request.headers.get("signature-256"));
    envelope = JSON.parse(rawBody) as AlexaEnvelope;
  } catch (error) {
    console.error("[alexa] request verification failed:", error instanceof Error ? error.name : "unknown");
    await persistAlexaDiagnostic("request_verification_failed", error instanceof Error ? error.name : "unknown_error");
    return NextResponse.json({ error: "Pedido Alexa não autenticado." }, { status: 400 });
  }
  if (!isFreshAlexaTimestamp(envelope.request?.timestamp)) {
    console.error("[alexa] rejected stale or invalid request timestamp");
    await persistAlexaDiagnostic("timestamp_rejected", "invalid_or_stale_timestamp");
    return NextResponse.json({ error: "Pedido Alexa expirado ou com data inválida." }, { status: 400 });
  }
  if (!isExpectedAlexaSkill(envelope, SKILL_ID)) {
    console.error("[alexa] rejected unexpected skill application ID");
    await persistAlexaDiagnostic("skill_id_rejected", "unexpected_application_id");
    return NextResponse.json({ error: "Skill Alexa não autorizada." }, { status: 400 });
  }

  const userId = getAlexaUserId(envelope);
  if (!userId) {
    console.error("[alexa] request missing a valid Alexa user ID");
    await persistAlexaDiagnostic("user_id_missing", "missing_or_invalid_user_id");
    return alexaResponse("Não foi possível identificar este utilizador Alexa.");
  }

  try {
    const googleSession = await getOwnerGoogleSession();
    if (!googleSession) return alexaResponse("A ligação segura ao Google ainda não está disponível. Abre o ALEX no Safari e volta a ligar o Google Calendar.");

    const intentName = envelope.request?.intent?.name || "";
    await persistAlexaDiagnostic("request_authenticated", intentName || envelope.request?.type || "unknown_request");
    const binding = await readBinding();
    if (!binding) {
      if (intentName === "PairALEXIntent") return pairAlexa(envelope, userId, googleSession.email);
      return alexaResponse("Antes de usar o ALEX por voz, tens de associar este Echo. Diz: o meu código de associação é, seguido dos oito algarismos.");
    }
    if (binding.userId !== userId || binding.ownerEmail.toLowerCase() !== googleSession.email.toLowerCase() || binding.skillId !== SKILL_ID) {
      return alexaResponse("Este utilizador não está autorizado a consultar os dados do ALEX.");
    }

    if (envelope.request?.type === "LaunchRequest") {
      return alexaResponse("ALEX pronto. Podes perguntar pelo plano de hoje, pelo próximo compromisso ou pelas tarefas pendentes.", false);
    }
    if (envelope.request?.type === "SessionEndedRequest") return alexaResponse("Até breve.");

    switch (intentName) {
      case "GetTodayPlanIntent": return alexaResponse(await getTodayPlan(googleSession));
      case "GetNextEventIntent": return alexaResponse(await getNextEvent(googleSession));
      case "GetTasksIntent": return alexaResponse(await getOpenTasks(googleSession));
      case "AMAZON.HelpIntent": return alexaResponse("Podes dizer: qual é o meu plano para hoje, qual é o meu próximo compromisso ou quais são as minhas tarefas.");
      case "AMAZON.StopIntent":
      case "AMAZON.CancelIntent": return alexaResponse("Até breve.");
      default: return alexaResponse("Ainda não tenho esse comando disponível. Podes perguntar pelo plano de hoje, próximo compromisso ou tarefas.");
    }
  } catch (error) {
    console.error("[alexa] request handling failed:", error instanceof Error ? error.name : "unknown");
    await persistAlexaDiagnostic("handler_failed", error instanceof Error ? error.name : "unknown_error");
    return alexaResponse("Não consegui concluir o pedido. Verifica se as ligações do Google Calendar e Todoist estão ativas e tenta novamente.");
  }
}
