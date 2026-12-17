import { NextRequest, NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json.mjs";
import { getGoogleSession, googleCalendarRequest, savePersistentGoogleSession, setSessionCookie } from "@/lib/google-auth";
import { requireAlexRequest } from "@/lib/alex-auth";

export const runtime = "nodejs";

type Context = { params: Promise<{ eventId: string }> };

function authError() {
  return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
}

export async function PATCH(request: NextRequest, context: Context) {
  const requestAuthError = await requireAlexRequest(request);
  if (requestAuthError) return requestAuthError;
  const session = getGoogleSession(request);
  if (!session) return authError();
  try {
    const { eventId } = await context.params;
    const parsedBody = await readBoundedJson(request, 16384);
    if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
    const body = parsedBody.data as any;
    const patch: Record<string, unknown> = {};
    if (typeof body.summary === "string" && body.summary.trim()) patch.summary = body.summary.trim().slice(0, 200);
    if (typeof body.start === "string" && Number.isFinite(Date.parse(body.start))) patch.start = { dateTime: body.start };
    if (typeof body.end === "string" && Number.isFinite(Date.parse(body.end))) patch.end = { dateTime: body.end };
    if (!Object.keys(patch).length) return NextResponse.json({ error: "Não foram indicadas alterações válidas." }, { status: 400 });
    const { data, session: valid } = await googleCalendarRequest(session, "/calendars/primary/events/" + encodeURIComponent(eventId), { method: "PATCH", body: JSON.stringify(patch) });
    if (valid !== session) await savePersistentGoogleSession(valid);
    const response = NextResponse.json({ event: data });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível editar o evento." }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const requestAuthError = await requireAlexRequest(request);
  if (requestAuthError) return requestAuthError;
  const session = getGoogleSession(request);
  if (!session) return authError();
  try {
    const { eventId } = await context.params;
    const { session: valid } = await googleCalendarRequest(session, "/calendars/primary/events/" + encodeURIComponent(eventId), { method: "DELETE" });
    if (valid !== session) await savePersistentGoogleSession(valid);
    const response = NextResponse.json({ ok: true });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível eliminar o evento." }, { status: 502 });
  }
}
