import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";
import type { GoogleSession } from "@/lib/google-auth";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { consumeStoredActionProposal } from "@/lib/action-proposals";

export const runtime = "nodejs";

function authError() {
  return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
}

type GooglePage<T> = { items?: T[]; nextPageToken?: string };
type CalendarListEntry = { id: string; summary?: string; primary?: boolean; selected?: boolean; accessRole?: string };
type CalendarEvent = { id: string; start?: { dateTime?: string; date?: string }; [key: string]: unknown };

async function readAllPages<T>(
  session: GoogleSession,
  path: string,
): Promise<{ items: T[]; session: typeof session; truncated: boolean }> {
  const items: T[] = [];
  let pagePath: string | null = path;
  let currentSession = session;
  let pages = 0;
  while (pagePath && pages < 100) {
    const result = await googleCalendarRequest(currentSession, pagePath);
    currentSession = result.session;
    const page = result.data as GooglePage<T> | null;
    if (Array.isArray(page?.items)) items.push(...page.items);
    pagePath = page?.nextPageToken
      ? path + (path.includes("?") ? "&" : "?") + "pageToken=" + encodeURIComponent(page.nextPageToken)
      : null;
    pages += 1;
  }
  return { items, session: currentSession, truncated: pagePath !== null };
}

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "calendar-read", 30, 60_000); if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return authError();
  try {
    const now = new Date();
    const timeMin = request.nextUrl.searchParams.get("timeMin") || now.toISOString();

    // CalendarList is the source of truth for calendars visible to this Google account.
    // Include every calendar the user has selected in Google Calendar, not only "primary".
    const calendarList = await readAllPages<CalendarListEntry>(
      session,
      "/users/me/calendarList?maxResults=250",
    );
    const calendars = calendarList.items.filter(calendar =>
      typeof calendar.id === "string" &&
      (calendar.primary === true || calendar.selected !== false)
    );

    const events: Array<CalendarEvent & { calendarId: string; calendarSummary: string }> = [];
    let currentSession = calendarList.session;
    let truncated = calendarList.truncated;

    for (const calendar of calendars) {
      const query = new URLSearchParams({
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: "2500",
        timeMin,
      });
      const result = await readAllPages<CalendarEvent>(
        currentSession,
        "/calendars/" + encodeURIComponent(calendar.id) + "/events?" + query.toString(),
      );
      currentSession = result.session;
      truncated = truncated || result.truncated;
      for (const event of result.items) {
        if (event && typeof event.id === "string") {
          events.push({
            ...event,
            calendarId: calendar.id,
            calendarSummary: calendar.summary || (calendar.primary ? "Principal" : "Outro calendário"),
          });
        }
      }
    }

    events.sort((a, b) => {
      const aStart = a.start?.dateTime || a.start?.date || "";
      const bStart = b.start?.dateTime || b.start?.date || "";
      return aStart.localeCompare(bStart);
    });

    const response = NextResponse.json({
      events,
      calendars: calendars.map(calendar => ({
        id: calendar.id,
        summary: calendar.summary || (calendar.primary ? "Principal" : "Outro calendário"),
        primary: calendar.primary === true,
      })),
      truncated,
    }, { headers: { "Cache-Control": "no-store" } });
    if (currentSession !== session) setSessionCookie(response, currentSession);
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
    try { confirmed = await (await consumeStoredActionProposal(body.proposalId, "calendar.create", payload, body.confirmationToken, session.sub)) && await consumeActionConfirmation(body.confirmationToken, "calendar.create", payload, session.sub); }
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
