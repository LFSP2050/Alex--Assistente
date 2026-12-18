import { handleSchedule } from "@vercel/schedules";
import { getPersistentGoogleSession, getValidGoogleSession, googleCalendarRequest, savePersistentGoogleSession } from "@/lib/google-auth";
import { getPersistentTodoistSession, todoistRequest } from "@/lib/todoist-auth";
import { sendDuePushReminders } from "@/lib/push-reminders";
import { runOptionalProvider } from "@/lib/optional-provider";

export const runtime = "nodejs";

async function loadEvents(initial: any) {
  let session = initial;
  const now = Date.now();
  const timeMin = new Date(now - 10 * 60 * 1000).toISOString();
  const timeMax = new Date(now + 25 * 60 * 60 * 1000).toISOString();
  const events: any[] = [];
  let pageToken = "";
  for (let page = 0; page < 5; page++) {
    const next = pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "";
    const result = await googleCalendarRequest(session,
      "/calendars/primary/events?singleEvents=true&showDeleted=false&maxResults=250&timeMin=" + encodeURIComponent(timeMin) + "&timeMax=" + encodeURIComponent(timeMax) + next);
    session = result.session;
    events.push(...(result.data?.items || []));
    pageToken = result.data?.nextPageToken || "";
    if (!pageToken) break;
  }
  if (pageToken) throw new Error("ALEX reminders: Google Calendar pagination limit reached; refusing to process an incomplete event list.");
  return { session, events };
}

async function loadTasks(initial: any) {
  let session = initial;
  let cursor = "";
  const tasks: any[] = [];
  for (let page = 0; page < 5; page++) {
    const next = cursor ? "&cursor=" + encodeURIComponent(cursor) : "";
    const result = await todoistRequest(session, "/tasks?limit=200" + next);
    session = result.session;
    tasks.push(...(result.data?.results || []));
    cursor = result.data?.next_cursor || "";
    if (!cursor) break;
  }
  if (cursor) throw new Error("ALEX reminders: Todoist pagination limit reached; refusing to process an incomplete task list.");
  return { session, tasks };
}

export async function runScheduledReminders() {
  try {
    let googleSession = await getPersistentGoogleSession();
    if (!googleSession) {
      console.info("ALEX push reminders skipped: Google Calendar is not connected.");
      return;
    }
    const calendar = await loadEvents(googleSession);
    googleSession = calendar.session;
    const tasks = await runOptionalProvider(async () => {
      const todoistSession = await getPersistentTodoistSession();
      if (!todoistSession) return [] as any[];
      const todoist = await loadTasks(todoistSession);
      return todoist.tasks;
    }, [] as any[], error => {
      // Todoist is optional. A stale/revoked Todoist connection must not
      // suppress reminders for Google Calendar events.
      console.warn("ALEX Todoist reminders skipped; Google Calendar reminders continue", error);
    });
    const result = await sendDuePushReminders(calendar.events, tasks);
    await savePersistentGoogleSession(await getValidGoogleSession(googleSession!));
    console.info("ALEX automatic push reminders completed", {
      calendarEvents: calendar.events.length,
      todoistTasks: tasks.length,
      ...result,
    });
  } catch (error) {
    console.error("ALEX automatic push reminders failed", error);
    throw error;
  }
}

export const POST = handleSchedule(async () => runScheduledReminders());
