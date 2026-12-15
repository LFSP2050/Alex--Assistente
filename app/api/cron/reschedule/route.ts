import { NextRequest, NextResponse } from "next/server";
import { get, put } from "@vercel/blob";
import { getPersistentGoogleSession, getValidGoogleSession, googleCalendarRequest, savePersistentGoogleSession } from "@/lib/google-auth";

export const runtime = "nodejs";
const DAY = 24 * 60 * 60 * 1000;
const TIME_ZONE = "Europe/Lisbon";

function localParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  return { hour: Number(parts.find(p => p.type === "hour")?.value || 0), minute: Number(parts.find(p => p.type === "minute")?.value || 0) };
}
function startOf(event: any): number | null {
  const value = event.start?.dateTime || event.start?.date;
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
}
function endOf(event: any): number | null {
  const value = event.end?.dateTime || event.end?.date;
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
}
function nextFreeSlot(events: any[], taskId: string, duration: number, from: number) {
  const busy = events.filter(event => event.id !== taskId && event.status !== "cancelled" && event.transparency !== "transparent")
    .map(event => ({ start: startOf(event), end: endOf(event) }))
    .filter(x => x.start !== null && x.end !== null && x.end > from);
  const step = 15 * 60 * 1000;
  let candidate = Math.ceil(from / step) * step;
  const limit = from + 30 * DAY;
  while (candidate + duration <= limit) {
    const local = localParts(new Date(candidate));
    const endLocal = localParts(new Date(candidate + duration));
    const allowed = local.hour >= 8 && (endLocal.hour < 21 || (endLocal.hour === 21 && endLocal.minute === 0));
    if (allowed && !busy.some(slot => candidate < (slot.end as number) && candidate + duration > (slot.start as number))) return candidate;
    candidate += step;
  }
  return null;
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  try {
    let session = await getPersistentGoogleSession();
    if (!session) return NextResponse.json({ error: "Google Calendar ainda não foi guardado para execução automática. Liga novamente o Google no ALEX." }, { status: 409 });

    const now = Date.now();
    const timeMin = new Date(now - 365 * DAY).toISOString();
    const timeMax = new Date(now + 31 * DAY).toISOString();
    let pageToken = "";
    let events: any[] = [];
    for (let page = 0; page < 10; page++) {
      const suffix = pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "";
      const result = await googleCalendarRequest(session,
        "/calendars/primary/events?singleEvents=true&showDeleted=false&maxResults=250&timeMin=" + encodeURIComponent(timeMin) + "&timeMax=" + encodeURIComponent(timeMax) + suffix);
      session = result.session;
      events.push(...(result.data?.items || []));
      pageToken = result.data?.nextPageToken || "";
      if (!pageToken) break;
    }

    const overdue = events.filter(event =>
      event.extendedProperties?.private?.alexTask === "true" &&
      event.extendedProperties?.private?.alexTaskStatus !== "completed" &&
      event.status !== "cancelled" &&
      (startOf(event) ?? now) < now
    );
    const moved: Array<{ id: string; title: string; newStart: string }> = [];
    const skipped: string[] = [];

    for (const task of overdue) {
      const oldStart = startOf(task) ?? now;
      const oldEnd = endOf(task) ?? (oldStart + 30 * 60 * 1000);
      const duration = Math.max(15 * 60 * 1000, Math.min(4 * 60 * 60 * 1000, oldEnd - oldStart));
      const slot = nextFreeSlot(events, task.id, duration, now + 5 * 60 * 1000);
      if (!slot) { skipped.push(task.id); continue; }
      const privateProps = { ...(task.extendedProperties?.private || {}), alexTask: "true",
        alexTaskStatus: "open", rescheduleCount: String(Number(task.extendedProperties?.private?.rescheduleCount || 0) + 1),
        autoRescheduledAt: new Date(now).toISOString() };
      const description = [task.description || "Tarefa gerida pelo ALEX.", "Reagendada automaticamente pelo ALEX por ter ficado por concluir."].join("\n");
      const updated = await googleCalendarRequest(session, "/calendars/primary/events/" + encodeURIComponent(task.id), {
        method: "PATCH",
        body: JSON.stringify({
          start: { dateTime: new Date(slot).toISOString() },
          end: { dateTime: new Date(slot + duration).toISOString() },
          description,
          extendedProperties: { private: privateProps },
        }),
      });
      session = updated.session;
      const replacement = { ...task, start: { dateTime: new Date(slot).toISOString() }, end: { dateTime: new Date(slot + duration).toISOString() } };
      events = events.map(event => event.id === task.id ? replacement : event);
      moved.push({ id: task.id, title: task.extendedProperties?.private?.originalTitle || task.summary || "Tarefa", newStart: new Date(slot).toISOString() });
    }

    await savePersistentGoogleSession(await getValidGoogleSession(session));
    return NextResponse.json({ ok: true, checked: events.length, overdue: overdue.length, rescheduled: moved, noSlot: skipped.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Falha na rotina automática." }, { status: 502 });
  }
}
