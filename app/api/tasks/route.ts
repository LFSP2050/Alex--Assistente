import { NextRequest, NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json.mjs";
import { getGoogleSession, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";
import { requireAlexRequest } from "@/lib/alex-auth";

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
  const session = getGoogleSession(request);
  if (!session) return authError();
  try {
    const from = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const { data, session: valid } = await googleCalendarRequest(session,
      "/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=" + encodeURIComponent(from));
    const tasks = (data?.items || []).filter((event: any) => event.extendedProperties?.private?.alexTask === "true" && event.extendedProperties?.private?.alexTaskStatus !== "completed");
    const response = NextResponse.json({ tasks });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível carregar tarefas." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const requestAuthError = await requireAlexRequest(request);
  if (requestAuthError) return requestAuthError;
  const session = getGoogleSession(request);
  if (!session) return authError();
  try {
    const parsedBody = await readBoundedJson(request, 16384);
    if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
    const body = parsedBody.data as any;
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
    const category = typeof body.category === "string" && reminderRules[body.category] ? body.category : "simple";
    const due = typeof body.due === "string" ? body.due : "";
    if (!title || !due || !Number.isFinite(Date.parse(due)) || Date.parse(due) <= Date.now()) {
      return NextResponse.json({ error: "Indica uma tarefa e uma data/hora futura válida." }, { status: 400 });
    }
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
