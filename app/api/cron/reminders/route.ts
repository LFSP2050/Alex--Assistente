import { getPersistentGoogleSession, getValidGoogleSession, googleCalendarRequest, savePersistentGoogleSession } from "@/lib/google-auth";
import { getPersistentTodoistSession, todoistRequest } from "@/lib/todoist-auth";
import { sendDuePushReminders } from "@/lib/push-reminders";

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
  return { session, tasks };
}

async function runReminders() {
  try {
    let googleSession = await getPersistentGoogleSession();
    if (!googleSession) {
      console.info("ALEX push reminders skipped: Google Calendar is not connected.");
      return;
    }
    const calendar = await loadEvents(googleSession);
    googleSession = calendar.session;
    let tasks: any[] = [];
    const todoistSession = await getPersistentTodoistSession();
    if (todoistSession) {
      const todoist = await loadTasks(todoistSession);
      tasks = todoist.tasks;
    }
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

export async function POST(request: Request) {
  const { env } = (await import("@opennextjs/cloudflare")).getCloudflareContext();
  const secret = (env as unknown as { CRON_SECRET?: string }).CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    await runReminders();
    return Response.json({ ok: true, job: "reminders" });
  } catch (error) {
    console.error("ALEX scheduled job failed", error);
    return Response.json({ error: "Scheduled job failed" }, { status: 500 });
  }
}
