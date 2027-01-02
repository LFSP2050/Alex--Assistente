import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync(new URL("../app/api/development-agent/workflow/approval/route.ts", import.meta.url), "utf8");
const workflow = readFileSync(new URL("../lib/development-agent-workflow.ts", import.meta.url), "utf8");
const engine = readFileSync(new URL("../lib/development-agent.ts", import.meta.url), "utf8");
const ui = readFileSync(new URL("../app/development/page.tsx", import.meta.url), "utf8");

test("approval endpoint is same-origin, owner-authenticated, rate-limited and task-owner scoped", () => {
  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /getGoogleSessionOrPersistent\(request\)/);
  assert.match(route, /enforceDistributedRateLimit\(request, "development-workflow-approval"/);
  assert.match(route, /deriveDevelopmentOwnerKey\(secret, session\.sub\)/);
  assert.match(route, /store\.load\(body\.taskId, ownerKey\)/);
});

test("approval can only release the exact persisted pending call and is recorded with compare-and-swap", () => {
  assert.match(route, /state\.status !== "needs_approval" \|\| !pending \|\| pending\.callId !== body\.callId/);
  assert.match(route, /approvedCallId: body\.callId/);
  assert.match(route, /store\.compareAndSwap\(body\.taskId, ownerKey, current\.version, approved\)/);
  assert.match(route, /approvedCallId: body\.callId, mode: state\.workflowMode \|\| "development"/);
});

test("durable workflow revalidates the stored approval before executing the protected tool", () => {
  assert.match(workflow, /state\.approvedCallId !== payload\.approvedCallId/);
  assert.match(workflow, /pending\.callId !== payload\.approvedCallId/);
  assert.match(workflow, /approvedToolCall: \{ callId: pending\.callId, tool: pending\.tool, input: pending\.input \}/);
  assert.match(engine, /tool\.access !== "protected"/);
  assert.match(engine, /approved\.callId !== pending\.callId/);
  assert.match(engine, /JSON\.stringify\(approved\.input\) !== JSON\.stringify\(pending\.input\)/);
});

test("the owner sees an explicit approval control and it resumes the durable workflow", () => {
  assert.match(ui, /result\.status === "needs_approval"/);
  assert.match(ui, /Aprovar e continuar/);
  assert.match(ui, /api\/development-agent\/workflow\/approval/);
  assert.match(ui, /JSON\.stringify\(\{ taskId, callId: result\.pendingApproval\.callId \}\)/);
});
