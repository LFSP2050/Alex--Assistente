import test from "node:test";
import assert from "node:assert/strict";
import { validateGoalPlan, executeGoalPlan } from "../lib/autonomous-goal-engine.ts";

const registry = [
  { id: "research.search", agent: "Research", access: "read", idempotent: true, maxAttempts: 2 },
  { id: "todoist.create", agent: "Todoist", access: "isolated_write", idempotent: false, maxAttempts: 3 },
  { id: "finance.transfer", agent: "Finance", access: "protected", idempotent: false, maxAttempts: 1 },
];

const plan = {
  version: 1,
  goal: "Pesquisar e preparar uma tarefa",
  steps: [
    { id: "research", capability: "research.search", input: { query: "exemplo" }, dependsOn: [] },
    { id: "task", capability: "todoist.create", input: { content: "Rever resultado" }, dependsOn: ["research"] },
  ],
};

test("validates a bounded dependency graph before execution", () => {
  assert.deepEqual(validateGoalPlan(plan, registry).order.map(step => step.id), ["research", "task"]);
  assert.equal(validateGoalPlan({ ...plan, steps: [...plan.steps, { id: "x", capability: "missing.tool", input: {}, dependsOn: [] }] }, registry).ok, false);
  assert.equal(validateGoalPlan({ ...plan, steps: [{ ...plan.steps[0], dependsOn: ["task"] }, plan.steps[1]] }, registry).ok, false);
  assert.equal(validateGoalPlan({ ...plan, steps: [{ ...plan.steps[0], dependsOn: ["unknown"] }, plan.steps[1]] }, registry).ok, false);
  assert.equal(validateGoalPlan({ ...plan, steps: Array.from({ length: 9 }, (_, i) => ({ id: "s" + i, capability: "research.search", input: {}, dependsOn: [] })) }, registry).ok, false);
});

test("executes dependencies in order and verifies every result before dependants", async () => {
  const order = [];
  const result = await executeGoalPlan(plan, registry, {
    execute: async (_cap, _input, context) => { order.push("run:" + context.stepId); return { ok: true }; },
    verify: async (_cap, _input, output) => { order.push("verify:" + output.ok); return { ok: true, evidence: "confirmed" }; },
  });
  assert.equal(result.status, "completed");
  assert.deepEqual(order, ["run:research", "verify:true", "run:task", "verify:true"]);
});

test("retries idempotent failures but never repeats a non-idempotent write", async () => {
  let reads = 0;
  let writes = 0;
  const retryPlan = { ...plan, steps: [plan.steps[0]] };
  const retryResult = await executeGoalPlan(retryPlan, registry, {
    execute: async () => { reads++; if (reads === 1) throw new Error("temporary"); return "data"; },
    verify: async () => ({ ok: true }),
  });
  assert.equal(retryResult.status, "completed");
  assert.equal(reads, 2);

  const writePlan = { ...plan, steps: [{ ...plan.steps[1], dependsOn: [] }] };
  const writeResult = await executeGoalPlan(writePlan, registry, {
    execute: async () => { writes++; throw new Error("ambiguous response"); },
    verify: async () => ({ ok: true }),
  });
  assert.equal(writeResult.status, "failed");
  assert.equal(writes, 1);
});

test("blocks protected capabilities behind explicit approval and skips dependants", async () => {
  const protectedPlan = {
    version: 1,
    goal: "Ação protegida",
    steps: [
      { id: "approval", capability: "finance.transfer", input: {}, dependsOn: [] },
      { id: "after", capability: "research.search", input: {}, dependsOn: ["approval"] },
    ],
  };
  let executed = 0;
  let approvals = 0;
  const result = await executeGoalPlan(protectedPlan, registry, {
    execute: async () => { executed++; return null; },
    verify: async () => ({ ok: true }),
    onEvent: event => { if (event.type === "approval.required") approvals++; },
  });
  assert.equal(result.status, "needs_approval");
  assert.equal(executed, 0);
  assert.equal(approvals, 1);
  assert.deepEqual(result.results.map(item => item.status), ["needs_approval", "skipped"]);
});

test("a failed verification prevents dependent steps from running", async () => {
  let writes = 0;
  const result = await executeGoalPlan(plan, registry, {
    execute: async () => "unverified",
    verify: async () => ({ ok: false, reason: "No evidence" }),
  });
  assert.equal(result.status, "failed");
  assert.equal(writes, 0);
  assert.deepEqual(result.results.map(item => item.status), ["failed", "skipped"]);
});


test("emits an explicit terminal event with the verified execution status", async () => {
  const events = [];
  const result = await executeGoalPlan({ ...plan, steps: [plan.steps[0]] }, registry, {
    execute: async () => "data",
    verify: async () => ({ ok: true, evidence: "confirmed" }),
    onEvent: event => events.push(event),
  });
  assert.equal(result.status, "completed");
  assert.deepEqual(events.at(-1), {
    type: "goal.finished",
    status: "completed",
    completedSteps: 1,
    totalSteps: 1,
  });
});
