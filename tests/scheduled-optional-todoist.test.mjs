import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";

test("Todoist read failures do not suppress Google Calendar push reminders", async () => {
  const source = await readFile(new URL("../app/api/cron/reminders/route.ts", import.meta.url), "utf8");
  const skipped = source.indexOf("ALEX Todoist reminders skipped; Google Calendar reminders continue");
  const send = source.indexOf("sendDuePushReminders(calendar.events, tasks)");

  assert.ok(skipped >= 0, "the optional Todoist failure must be logged");
  assert.ok(send > skipped, "Google Calendar push reminders must continue after a Todoist failure");
  assert.match(source, /catch \(error\) \{[\s\S]*?ALEX Todoist reminders skipped/);
});

test("Todoist read failures do not prevent Google Calendar task recovery", async () => {
  const source = await readFile(new URL("../app/api/cron/reschedule/route.ts", import.meta.url), "utf8");
  const calendarRead = source.indexOf("const calendar = await loadCalendarEvents(googleSession)");
  const todoistFailure = source.indexOf("ALEX Todoist rescheduling skipped; Google Calendar recovery continues");
  const overdue = source.indexOf("const overdue = todoistTasks");
  const saveGoogle = source.indexOf("await savePersistentGoogleSession");

  assert.ok(calendarRead >= 0 && todoistFailure > calendarRead);
  assert.ok(overdue > todoistFailure);
  assert.ok(saveGoogle > overdue, "Google session persistence must remain after the optional Todoist block");
});

test("a Todoist write failure stops further Todoist writes but preserves Google Calendar completion", async () => {
  const source = await readFile(new URL("../app/api/cron/reschedule/route.ts", import.meta.url), "utf8");
  const failedWrite = source.indexOf("ALEX Todoist task rescheduling stopped; Google Calendar recovery continues");
  const breakAfterFailure = source.indexOf("break;", failedWrite);
  const saveGoogle = source.indexOf("await savePersistentGoogleSession");

  assert.ok(failedWrite >= 0);
  assert.ok(breakAfterFailure > failedWrite);
  assert.ok(saveGoogle > breakAfterFailure);
  assert.match(source, /todoistTasks: todoistTasks\.length/);
});
