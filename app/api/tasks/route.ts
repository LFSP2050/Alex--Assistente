import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { consumeStoredActionProposal } from "@/lib/action-proposals";

export const runtime = "nodejs";

const reminderRules: Record<string, number[]> = {
  important: [1440, 120],
  meeting: [1440, 60],
  shift: [60],
  simple: [30],
};
const labels: Record<string, string> = {
  important: "Importante", meeting: "Consulta / reunião", shift: "Turno de trabalho", simple: "Tarefa simples",
};

function authError() {
  return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
}

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "task-read", 30, 60_000); if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return authError();
  try {
    const from = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const { data, session: valid } = await googleCalendarRequest(session,
      "/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=" + encodeURIComponent(from));
    const tasks = (data?.items || []).filter((event: any) => event.extendedProperties?.private?.alexTask === "true" && event.extendedProperties?.private?.alexTaskStatus !== "completed");
    const response = NextResponse.json({ tasks }, { headers: { "Cache-Control": "no-store" } });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível carregar tarefas." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "task-write", 10, 60_000); if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return authError();
  try {
    const body = await readBoundedJson(request, 16_384) as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
    const category = typeof body.category === "string" && reminderRules[body.category] ? body.category : "simple";
    const due = typeof body.due === "string" ? body.due : "";
    if (!title || !due || !Number.isFinite(Date.parse(due)) || Date.parse(due) <= Date.now()) {
      return NextResponse.json({ error: "Indica uma tarefa e uma data/hora futura válida." }, { status: 400 });
    }
    const payload = { title, category, due };
    let confirmed = false;
    try { confirmed = await (await consumeStoredActionProposal(body.proposalId, "task.create", payload, body.confirmationToken, session.sub)) && await consumeActionConfirmation(body.confirmationToken, "task.create", payload, session.sub); }
    catch { return NextResponse.json({ error: "O serviço de confirmação está indisponível. A ação não foi executada." }, { status: 503 }); }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
    const start = new Date(due);
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    const { data, session: valid } = await googleCalendarRequest(session, "/calendars/primary/events", {
      method: "POST",
      body: JSON.stringify({
        summary: "Tarefa: " + title,
        description: "Tarefa gerida pelo ALEX. Categoria: " + labels[category] + ".",
        start: { dateTime: start.toISOString() },
        end: { dateTime: end.toISOString() },
        reminders: { useDefault: false, overrides: reminderRules[category].map(minutes => ({ method: "popup", minutes })) },
        extendedProperties: { private: { alexTask: "true", alexTaskStatus: "open", category, originalTitle: title } },
      }),
    });
    const response = NextResponse.json({ task: data, reminderMinutes: reminderRules[category] }, { status: 201 });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível criar a tarefa." }, { status: 502 });
  }
}
