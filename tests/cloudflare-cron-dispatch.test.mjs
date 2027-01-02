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
  assert.match(worker, /import \{ runScheduledReminders \} from "\.\/lib\/cron-reminders\.ts"/);
  assert.match(worker, /import \{ runScheduledReschedule \} from "\.\/lib\/cron-reschedule\.ts"/);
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

test("scheduled jobs recheck emergency state before external side effects", async () => {
  const pushJob = readFileSync(new URL("../lib/push-reminders.ts", import.meta.url), "utf8");
  assert.match(remindersJob, /import \{ assertEmergencyActive \} from "\.\/emergency-state\.ts"/);
  assert.match(remindersJob, /await assertEmergencyActive\(\);[\s\S]*?sendDuePushReminders\(calendar\.events, tasks\)/);
  assert.match(pushJob, /for \(const item of candidates\) \{\s*await assertEmergencyActive\(\);/);
  assert.match(pushJob, /await assertEmergencyActive\(\);\s*const result = await sendPushNotification/);
  assert.match(rescheduleJob, /await assertEmergencyActive\(\);\s*const updated = await googleCalendarRequest/);
  assert.match(rescheduleJob, /await assertEmergencyActive\(\);\s*const updated = await todoistRequest/);
  assert.match(rescheduleJob, /await assertEmergencyActive\(\);\s*await saveNoSlotAlerts/);
});

test("daily autonomous development is owner-scoped, bounded to one UTC-day task, retry window and idempotent", () => {
  assert.match(worker, /startDailyAutonomousDevelopment\(env\)/);
  assert.match(worker, /now\.getUTCHours\(\) === 3/);
  assert.match(worker, /ALEX:daily-development:v1:/);
  assert.match(worker, /deriveDevelopmentOwnerKey\(env\.AUTH_SECRET, owner\.sub\)/);
  assert.match(worker, /createD1DevelopmentTaskStore\(env\.ALEX_DB, env\.AUTH_SECRET\)/);
  assert.match(worker, /ALEX_DEVELOPMENT_WORKFLOW\.create\(/);
  assert.match(worker, /ALEX_DEVELOPMENT_WORKFLOW\.get\(taskId\)/);
  assert.match(worker, /no persistent owner session/);
  assert.match(worker, /Nunca faças merge, deploy, publicação externa, alteração de permissões ou gastos/);
});

test("daily autonomous development never starts a Workflow without persisted D1 task state", () => {
  assert.match(worker, /const created = await store\.create\(initial\)/);
  assert.match(worker, /if \(!created\) \{[\s\S]*?const persisted = await store\.load\(taskId, ownerKey\)/);
  assert.match(worker, /if \(!persisted\) \{[\s\S]*?return \{ started: false, retryable: true, reason: "task_state_not_persisted" \}/);
  assert.match(worker, /const persisted = await store\.load\(taskId, ownerKey\)[\s\S]*?ALEX_DEVELOPMENT_WORKFLOW\.create\(/);
});

test("daily autonomous development is inside the existing scheduled job and keeps the existing cron triggers", () => {
  assert.match(worker, /"\*\/30 \* \* \* \*"/);
  assert.match(worker, /"\*\/15 \* \* \* \*"/);
  const scheduled = worker.slice(worker.indexOf("async scheduled"));
  assert.match(scheduled, /await runScheduledReschedule\(\);[\s\S]*?startDailyAutonomousDevelopment\(env\)/);
  assert.match(scheduled, /await runScheduledAutoevolution\(\)/);
});


test("daily Workflow recovery is bounded to one new instance after a persisted failure and confirmed errored status", () => {
  assert.match(worker, /existing\?\.state\.status === "failed"/);
  assert.match(worker, /previousStatus\.status === "errored"/);
  assert.match(worker, /workflowId = taskId \+ "-recovery-1"/);
  assert.match(worker, /ALEX_DEVELOPMENT_WORKFLOW\.get\(workflowId\)/);
  assert.match(worker, /isWorkflowInstanceNotFound\(recoveryLookupError\)/);
  assert.match(worker, /recovery_workflow_status_unavailable/);
  assert.match(worker, /ALEX_DEVELOPMENT_WORKFLOW\.create\(\{[\s\S]*?id: workflowId/);
  assert.match(worker, /prior_workflow_status_unavailable/);
  assert.doesNotMatch(worker, /\.restart\(/);
});

test("daily Workflow recovery does not create another attempt when the recovery instance already exists", () => {
  assert.match(worker, /const recovery = await env\.ALEX_DEVELOPMENT_WORKFLOW\.get\(workflowId\)/);
  assert.match(worker, /return \{ started: false, reconciled: true, taskId, recoveryStatus: recoveryStatus\.status \}/);
  assert.match(worker, /same task-derived branch\/PR identity/);
});
