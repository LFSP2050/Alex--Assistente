import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const worker = readFileSync(new URL("../cloudflare-worker.ts", import.meta.url), "utf8");
const remindersRoute = readFileSync(new URL("../app/api/cron/reminders/route.ts", import.meta.url), "utf8");
const rescheduleRoute = readFileSync(new URL("../app/api/cron/reschedule/route.ts", import.meta.url), "utf8");
const remindersJob = readFileSync(new URL("../lib/cron-reminders.ts", import.meta.url), "utf8");
const rescheduleJob = readFileSync(new URL("../lib/cron-reschedule.ts", import.meta.url), "utf8");

test("Cloudflare scheduled handler calls the business functions directly", () => {
  const scheduled = worker.slice(worker.indexOf("async scheduled"));
  assert.match(scheduled, /await import\("\.\/lib\/cron-reminders\.ts"\)\)\.runScheduledReminders/);
  assert.match(scheduled, /await import\("\.\/lib\/cron-reschedule\.ts"\)\)\.runScheduledReschedule/);
  assert.match(scheduled, /await job\(\)/);
  assert.doesNotMatch(scheduled, /handler\.fetch/);
  assert.doesNotMatch(scheduled, /ce-vssscheduledat/);
});

test("Vercel Schedules wrappers remain isolated in Next.js route modules", () => {
  assert.match(remindersRoute, /handleSchedule\(async \(\) => runScheduledReminders\(\)\)/);
  assert.match(rescheduleRoute, /handleSchedule\(async \(\) => runScheduledReschedule\(\)\)/);
  assert.match(remindersJob, /export async function runScheduledReminders\(\)/);
  assert.match(rescheduleJob, /export async function runScheduledReschedule\(\)/);
  assert.doesNotMatch(remindersRoute, /export async function runScheduledReminders/);
  assert.doesNotMatch(rescheduleRoute, /export async function runScheduledReschedule/);
});
