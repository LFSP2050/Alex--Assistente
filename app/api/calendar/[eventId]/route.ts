import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSession, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";

export const runtime = "nodejs";

type Context = { params: Promise<{ eventId: string }> };

function authError() {
  return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
}

export async function PATCH(request: NextRequest, context: Context) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = enforceRateLimit(request, "calendar-write", 10, 60_000); if (limited) return limited;
  const session = getGoogleSession(request);
  if (!session) return authError();
  try {
    const { eventId } = await context.params;
    const body = await readBoundedJson(request, 16_384) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof body.summary === "string" && body.summary.trim()) patch.summary = body.summary.trim().slice(0, 200);
    if (typeof body.start === "string" && Number.isFinite(Date.parse(body.start))) patch.start = { dateTime: body.start };
    if (typeof body.end === "string" && Number.isFinite(Date.parse(body.end))) patch.end = { dateTime: body.end };
    if (!Object.keys(patch).length) return NextResponse.json({ error: "Não foram indicadas alterações válidas." }, { status: 400 });
    const { data, session: valid } = await googleCalendarRequest(session, "/calendars/primary/events/" + encodeURIComponent(eventId), { method: "PATCH", body: JSON.stringify(patch) });
    const response = NextResponse.json({ event: data });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível editar o evento." }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = enforceRateLimit(request, "calendar-write", 10, 60_000); if (limited) return limited;
  const session = getGoogleSession(request);
  if (!session) return authError();
  try {
    const { eventId } = await context.params;
    const { session: valid } = await googleCalendarRequest(session, "/calendars/primary/events/" + encodeURIComponent(eventId), { method: "DELETE" });
    const response = NextResponse.json({ ok: true });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível eliminar o evento." }, { status: 502 });
  }
}
