import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, getPersistentGoogleSession, getValidGoogleSession, googleCalendarRequest, savePersistentGoogleSession, setSessionCookie } from "@/lib/google-auth";
import { selectGoogleSession } from "@/lib/alex-auth-policy.mjs";
import { requireAlexRequest } from "@/lib/alex-auth";

export const runtime = "nodejs";

function authError() {
  return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
}

export async function GET(request: NextRequest) {
  const authError = await requireAlexRequest(request);
  if (authError) return authError;
  const session = selectGoogleSession(getGoogleSession(request), await getPersistentGoogleSession());
  if (!session) return authError();
  try {
    const now = new Date();
    const timeMin = request.nextUrl.searchParams.get("timeMin") || now.toISOString();
    const { data, session: valid } = await googleCalendarRequest(session, "/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=50&timeMin=" + encodeURIComponent(timeMin));
    if (valid !== session) await savePersistentGoogleSession(valid);
    const response = NextResponse.json({ events: data?.items || [] });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro ao consultar o calendário." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireAlexRequest(request);
  if (authError) return authError;
  const session = getGoogleSession(request);
  if (!session) return authError();
  try {
    const body = await request.json();
    const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 200) : "";
    const start = typeof body.start === "string" ? body.start : "";
    const end = typeof body.end === "string" ? body.end : "";
    if (!summary || !start || !end || !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) {
      return NextResponse.json({ error: "Indica um título e horários válidos; o fim deve ser posterior ao início." }, { status: 400 });
    }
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
