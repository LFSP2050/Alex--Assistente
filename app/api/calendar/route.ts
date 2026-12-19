import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, getValidGoogleSession, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";
import { consumeActionConfirmation } from "@/lib/action-confirmation";

export const runtime = "nodejs";

function authError() {
  return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
}

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "calendar-read", 30, 60_000); if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return authError();
  try {
    const now = new Date();
    const timeMin = request.nextUrl.searchParams.get("timeMin") || now.toISOString();
    const { data, session: valid } = await googleCalendarRequest(session, "/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=50&timeMin=" + encodeURIComponent(timeMin));
    const response = NextResponse.json({ events: data?.items || [] }, { headers: { "Cache-Control": "no-store" } });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro ao consultar o calendário." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "calendar-write", 10, 60_000); if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return authError();
  try {
    const body = await readBoundedJson(request, 16_384) as Record<string, unknown>;
    const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 200) : "";
    const start = typeof body.start === "string" ? body.start : "";
    const end = typeof body.end === "string" ? body.end : "";
    if (!summary || !start || !end || !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) {
      return NextResponse.json({ error: "Indica um título e horários válidos; o fim deve ser posterior ao início." }, { status: 400 });
    }
    const payload = { summary, start, end };
    let confirmed = false;
    try { confirmed = await consumeActionConfirmation(body.confirmationToken, "calendar.create", payload, session.sub); }
    catch { return NextResponse.json({ error: "O serviço de confirmação está indisponível. A ação não foi executada." }, { status: 503 }); }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
    const { data, session: valid } = await googleCalendarRequest(session, "/calendars/primary/events", {
      method: "POST",
      body: JSON.stringify({ summary, start: { dateTime: start }, end: { dateTime: end } }),
    });
    const response = NextResponse.json({ event: data }, { status: 201 });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível criar o evento." }, { status: 502 });
  }
}
