import { getPersistentGoogleSession, getValidGoogleSession, googleCalendarRequest, savePersistentGoogleSession } from "@/lib/google-auth";
import { getPersistentTodoistSession, todoistRequest } from "@/lib/todoist-auth";
import { saveNoSlotAlerts } from "@/lib/reschedule-alerts";
import { isWithinRescheduleWindow } from "@/lib/reschedule-time";
import { runOptionalProvider } from "@/lib/optional-provider";
import { assertEmergencyActive } from "./emergency-state.ts";

const DAY = 24 * 60 * 60 * 1000;
const TIME_ZONE = "Europe/Lisbon";
const STEP = 15 * 60 * 1000;

function localDateKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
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
function taskDueTime(task: any): number | null {
  const due = task.due;
  if (!due || due.is_recurring) return null;
  const timed = due.datetime || (typeof due.date === "string" && due.date.includes("T") ? due.date : null);
  if (timed) {
    const value = Date.parse(timed);
    return Number.isFinite(value) ? value : null;
  }
  if (typeof due.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(due.date)) {
    return due.date < localDateKey(new Date()) ? Date.now() - 1 : null;
  }
  return null;
}
function taskDuration(task: any) {
  const amount = Number(task.duration?.amount || 30);
  const unit = task.duration?.unit;
  const minutes = unit === "day" ? amount * 8 * 60 : amount;
  return Math.max(15, Math.min(240, Number.isFinite(minutes) ? minutes : 30)) * 60 * 1000;
}
function nextFreeSlot(events: any[], duration: number, from: number) {
  const busy = events
    .filter(event => event.status !== "cancelled" && event.transparency !== "transparent")
    .map(event => ({ start: startOf(event), end: endOf(event) }))
    .filter(slot => slot.start !== null && slot.end !== null && slot.end > from);
  let candidate = Math.ceil(from / STEP) * STEP;
  const limit = from + 30 * DAY;
  while (candidate + duration <= limit) {
    const allowed = isWithinRescheduleWindow(new Date(candidate), new Date(candidate + duration));
    if (allowed && !busy.some(slot => candidate < (slot.end as number) && candidate + duration > (slot.start as number))) return candidate;
    candidate += STEP;
  }
  return null;
}
async function loadCalendarEvents(initial: any) {
  let session = initial;
  const now = Date.now();
  const timeMin = new Date(now - 365 * DAY).toISOString();
  const timeMax = new Date(now + 31 * DAY).toISOString();
  let pageToken = "";
  const events: any[] = [];
  for (let page = 0; page < 10; page++) {
    const suffix = pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "";
    const result = await googleCalendarRequest(session,
      "/calendars/primary/events?singleEvents=true&showDeleted=false&maxResults=250&timeMin=" + encodeURIComponent(timeMin) + "&timeMax=" + encodeURIComponent(timeMax) + suffix);
    session = result.session;
    events.push(...(result.data?.items || []));
    pageToken = result.data?.nextPageToken || "";
    if (!pageToken) break;
  }
  if (pageToken) throw new Error("ALEX rescheduler: Google Calendar pagination limit reached; refusing to reschedule against an incomplete calendar.");
  return { session, events };
}
async function loadTodoistTasks(initial: any) {
  let session = initial;
  let cursor = "";
  const tasks: any[] = [];
  for (let page = 0; page < 10; page++) {
    const suffix = cursor ? "&cursor=" + encodeURIComponent(cursor) : "";
    const result = await todoistRequest(session, "/tasks?limit=200" + suffix);
    session = result.session;
    tasks.push(...(result.data?.results || []));
    cursor = result.data?.next_cursor || "";
    if (!cursor) break;
  }
  if (cursor) throw new Error("ALEX rescheduler: Todoist pagination limit reached; refusing to reschedule an incomplete task list.");
  return { session, tasks };
}

export async function runScheduledReschedule() {
  try {
    let googleSession = await getPersistentGoogleSession();
    let todoistSession: Awaited<ReturnType<typeof getPersistentTodoistSession>> = null;
    if (!googleSession) {
      console.info("ALEX rescheduler skipped: Google Calendar is not connected.");
      return;
    }

    const now = Date.now();
    const calendar = await loadCalendarEvents(googleSession);
    googleSession = calendar.session;

    // Legacy ALEX calendar tasks can be rescheduled with Google Calendar alone.
    const legacyOverdue = calendar.events.filter(event =>
      event.extendedProperties?.private?.alexTask === "true" &&
      event.extendedProperties?.private?.alexTaskStatus !== "completed" &&
      event.status !== "cancelled" &&
      (startOf(event) ?? now) < now
    );
    const legacyMoved: Array<{ id: string; title: string; newStart: string }> = [];
    const legacySkipped: string[] = [];
    for (const task of legacyOverdue) {
      const oldStart = startOf(task) ?? now;
      const oldEnd = endOf(task) ?? (oldStart + 30 * 60 * 1000);
      const duration = Math.max(15 * 60 * 1000, Math.min(4 * 60 * 60 * 1000, oldEnd - oldStart));
      const slot = nextFreeSlot(calendar.events.filter(event => event.id !== task.id), duration, now + 5 * 60 * 1000);
      if (!slot) { legacySkipped.push(task.id); continue; }
      const privateProps = { ...(task.extendedProperties?.private || {}), alexTask: "true",
        alexTaskStatus: "open", rescheduleCount: String(Number(task.extendedProperties?.private?.rescheduleCount || 0) + 1),
        autoRescheduledAt: new Date(now).toISOString() };
      const description = [task.description || "Tarefa gerida pelo ALEX.", "Reagendada automaticamente pelo ALEX por ter ficado por concluir."].join("\n");
      await assertEmergencyActive();
      const updated = await googleCalendarRequest(googleSession!, "/calendars/primary/events/" + encodeURIComponent(task.id), {
        method: "PATCH",
        body: JSON.stringify({
          start: { dateTime: new Date(slot).toISOString() },
          end: { dateTime: new Date(slot + duration).toISOString() },
          description,
          extendedProperties: { private: privateProps },
        }),
      });
      googleSession = updated.session;
      calendar.events = calendar.events.map(event => event.id === task.id ? {
        ...task, start: { dateTime: new Date(slot).toISOString() }, end: { dateTime: new Date(slot + duration).toISOString() }
      } : event);
      legacyMoved.push({ id: task.id, title: task.extendedProperties?.private?.originalTitle || task.summary || "Tarefa", newStart: new Date(slot).toISOString() });
    }

    // Todoist is optional: connection or token failures must not disable
    // recovery of ALEX tasks stored in Google Calendar.
    const todoistTasks = await runOptionalProvider(async () => {
      const storedTodoistSession = await getPersistentTodoistSession();
      if (!storedTodoistSession) return [] as any[];
      const todoist = await loadTodoistTasks(storedTodoistSession);
      todoistSession = todoist.session;
      return todoist.tasks;
    }, [] as any[], error => {
      console.warn("ALEX Todoist rescheduling skipped; Google Calendar recovery continues", error);
      todoistSession = null;
    });

    const overdue = todoistTasks
      .filter(task => !task.checked && !task.is_deleted && !task.parent_id && taskDueTime(task) !== null && (taskDueTime(task) as number) < now)
      .sort((a, b) => Number(b.priority || 1) - Number(a.priority || 1));
    const moved: Array<{ id: string; title: string; newDue: string }> = [];
    const skipped: string[] = [];

    for (const task of overdue) {
      const duration = taskDuration(task);
      const slot = nextFreeSlot(calendar.events, duration, now + 5 * 60 * 1000);
      if (!slot) { skipped.push(task.id); continue; }

      const newDue = new Date(slot).toISOString();
      try {
        await assertEmergencyActive();
        const updated = await todoistRequest(todoistSession!, "/tasks/" + encodeURIComponent(task.id), {
          method: "POST",
          body: JSON.stringify({ due_datetime: newDue, due_lang: "pt" }),
        });
        todoistSession = updated.session;
        moved.push({ id: task.id, title: task.content || "Tarefa", newDue });
        calendar.events.push({
          id: "alex-todoist-" + task.id,
          start: { dateTime: newDue },
          end: { dateTime: new Date(slot + duration).toISOString() },
          status: "confirmed",
        });
      } catch (error) {
        // Stop further Todoist writes for this run, but keep Google Calendar
        // changes and session persistence independent of the optional provider.
        console.warn("ALEX Todoist task rescheduling stopped; Google Calendar recovery continues", error);
        todoistSession = null;
        break;
      }
    }

    if (todoistSession) {
      try {
        await assertEmergencyActive();
        await saveNoSlotAlerts(todoistTasks, skipped, new Date(now));
      } catch (error) {
        console.warn("ALEX Todoist no-slot alerts skipped; Google Calendar recovery continues", error);
      }
    }
    await savePersistentGoogleSession(await getValidGoogleSession(googleSession!));
    console.info("ALEX task rescheduler completed", {
      calendarEvents: calendar.events.length,
      googleCalendarConnected: true,
      todoistConnected: Boolean(todoistSession),
      legacyCalendarOverdue: legacyOverdue.length,
      legacyCalendarRescheduled: legacyMoved,
      legacyCalendarNoSlot: legacySkipped.length,
      todoistTasks: todoistTasks.length,
      overdue: overdue.length,
      rescheduled: moved,
      noSlot: skipped.length,
    });
  } catch (error) {
    console.error("ALEX task rescheduler failed", error);
    throw error;
  }
}

