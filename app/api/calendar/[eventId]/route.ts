import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { consumeStoredActionProposal } from "@/lib/action-proposals";

export const runtime = "nodejs";

type Context = { params: Promise<{ eventId: string }> };

function authError() {
  return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
}

export async function PATCH(request: NextRequest, context: Context) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "calendar-write", 10, 60_000); if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return authError();
  try {
    const { eventId } = await context.params;
    const body = await readBoundedJson(request, 16_384) as Record<string, unknown>;
    const calendarId = typeof body.calendarId === "string" && body.calendarId.trim() ? body.calendarId.trim() : "primary";
    const patch: Record<string, unknown> = {};
    if (typeof body.summary === "string" && body.summary.trim()) patch.summary = body.summary.trim().slice(0, 200);
    if (typeof body.start === "string" && Number.isFinite(Date.parse(body.start))) patch.start = { dateTime: body.start };
    if (typeof body.end === "string" && Number.isFinite(Date.parse(body.end))) patch.end = { dateTime: body.end };
    if (!Object.keys(patch).length) return NextResponse.json({ error: "Não foram indicadas alterações válidas." }, { status: 400 });
    const payload = { eventId, calendarId, ...(typeof patch.summary === "string" ? { summary: patch.summary } : {}), ...(typeof body.start === "string" && patch.start ? { start: body.start } : {}), ...(typeof body.end === "string" && patch.end ? { end: body.end } : {}) };
    let confirmed = false;
    try { confirmed = await (await consumeStoredActionProposal(body.proposalId, "calendar.update", payload, body.confirmationToken, session.sub)) && await consumeActionConfirmation(body.confirmationToken, "calendar.update", payload, session.sub); }
    catch { return NextResponse.json({ error: "O serviço de confirmação está indisponível. A ação não foi executada." }, { status: 503 }); }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
    const { data, session: valid } = await googleCalendarRequest(session, "/calendars/" + encodeURIComponent(calendarId) + "/events/" + encodeURIComponent(eventId), { method: "PATCH", body: JSON.stringify(patch) });
    const response = NextResponse.json({ event: data });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível editar o evento." }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "calendar-write", 10, 60_000); if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return authError();
  try {
    const { eventId } = await context.params;
    const body = await readBoundedJson(request, 4_096) as Record<string, unknown>;
    const calendarId = typeof body.calendarId === "string" && body.calendarId.trim() ? body.calendarId.trim() : "primary";
    let confirmed = false;
    try { confirmed = await (await consumeStoredActionProposal(body.proposalId, "calendar.delete", { eventId, calendarId }, body.confirmationToken, session.sub)) && await consumeActionConfirmation(body.confirmationToken, "calendar.delete", { eventId, calendarId }, session.sub); }
    catch { return NextResponse.json({ error: "O serviço de confirmação está indisponível. A ação não foi executada." }, { status: 503 }); }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
    const { session: valid } = await googleCalendarRequest(session, "/calendars/" + encodeURIComponent(calendarId) + "/events/" + encodeURIComponent(eventId), { method: "DELETE" });
    const response = NextResponse.json({ ok: true });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível eliminar o evento." }, { status: 502 });
  }
}
