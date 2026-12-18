import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const worker = readFileSync(new URL("../cloudflare-worker.ts", import.meta.url), "utf8");
const reminders = readFileSync(new URL("../app/api/cron/reminders/route.ts", import.meta.url), "utf8");
const reschedule = readFileSync(new URL("../app/api/cron/reschedule/route.ts", import.meta.url), "utf8");

test("Cloudflare scheduled handler calls the business functions directly", () => {
  const scheduled = worker.slice(worker.indexOf("async scheduled"));
  assert.match(worker, /import \{ runScheduledReminders \}/);
  assert.match(worker, /import \{ runScheduledReschedule \}/);
  assert.match(scheduled, /await job\(\)/);
  assert.doesNotMatch(scheduled, /handler\.fetch/);
  assert.doesNotMatch(scheduled, /ce-vssscheduledat/);
});

test("Vercel Schedules wrappers remain on the HTTP route handlers", () => {
  assert.match(reminders, /export async function runScheduledReminders\(\)/);
  assert.match(reminders, /handleSchedule\(async \(\) => runScheduledReminders\(\)\)/);
  assert.match(reschedule, /export async function runScheduledReschedule\(\)/);
  assert.match(reschedule, /handleSchedule\(async \(\) => runScheduledReschedule\(\)\)/);
});
