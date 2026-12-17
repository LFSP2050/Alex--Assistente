import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, googleCalendarRequest, savePersistentGoogleSession, setSessionCookie } from "@/lib/google-auth";
import { requireAlexRequest } from "@/lib/alex-auth";

export const runtime = "nodejs";
type Context = { params: Promise<{ taskId: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  const authError = await requireAlexRequest(request);
  if (authError) return authError;
  const session = getGoogleSession(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
  try {
    const { taskId } = await context.params;
    const body = await request.json();
    if (body.status !== "completed") return NextResponse.json({ error: "Estado de tarefa inválido." }, { status: 400 });
    const { data: current, session: first } = await googleCalendarRequest(session, "/calendars/primary/events/" + encodeURIComponent(taskId));
    if (current?.extendedProperties?.private?.alexTask !== "true") return NextResponse.json({ error: "Esta tarefa não pertence ao ALEX." }, { status: 404 });
    const privateProps = { ...(current.extendedProperties?.private || {}), alexTaskStatus: "completed", completedAt: new Date().toISOString() };
    const { data, session: valid } = await googleCalendarRequest(first, "/calendars/primary/events/" + encodeURIComponent(taskId), {
      method: "PATCH", body: JSON.stringify({ extendedProperties: { private: privateProps }, summary: "Concluída: " + (privateProps.originalTitle || current.summary || "Tarefa") }),
    });
    if (valid !== session) await savePersistentGoogleSession(valid);
    const response = NextResponse.json({ task: data });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível concluir a tarefa." }, { status: 502 });
  }
}
