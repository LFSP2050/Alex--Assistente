import test from "node:test";
import assert from "node:assert/strict";
import { createGoalEngineEventStore } from "../lib/goal-engine-event-store.ts";

function memoryStore() {
  const records = new Map();
  return {
    records,
    async createOnly(key, value) {
      if (records.has(key)) return false;
      records.set(key, { key, value, version: 1, updatedAt: new Date().toISOString() });
      return true;
    },
    async listPrefix(prefix, limit, afterKey, newestFirst = false) {
      return [...records.values()]
        .filter(item => item.key.startsWith(prefix) && (!afterKey || (newestFirst ? item.key < afterKey : item.key > afterKey)))
        .sort((a, b) => newestFirst ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key))
        .slice(0, limit);
    },
  };
}

const secret = "local-test-secret-with-at-least-32-bytes-for-event-store";
const runId = "123e4567-e89b-42d3-a456-426614174000";

test("persists encrypted owner-scoped goal events and reads them back in order", async () => {
  const store = memoryStore();
  const events = createGoalEngineEventStore(store, secret);
  await events.append("owner-a", runId, { type: "step.started", stepId: "step-1", attempt: 1 });
  await new Promise(resolve => setTimeout(resolve, 2));
  await events.append("owner-a", runId, { type: "step.verified", stepId: "step-1", evidence: "verified" });

  const records = [...store.records.values()];
  assert.equal(records.length, 2);
  assert.ok(records.every(record => !record.value.includes("verified") && record.value.startsWith("v1.")));
  const result = await events.list("owner-a", runId);
  assert.deepEqual(result.map(item => item.event.type), ["step.started", "step.verified"]);
  assert.equal(result[1].event.evidence, "verified");
});

test("does not expose another owner's events and validates run IDs", async () => {
  const store = memoryStore();
  const events = createGoalEngineEventStore(store, secret);
  await events.append("owner-a", runId, { type: "step.started", stepId: "step-1", attempt: 1 });
  assert.deepEqual(await events.list("owner-b", runId), []);
  await assert.rejects(() => events.list("owner-a", "not-a-run-id"), /execução inválido/);
});

test("rejects malformed or oversized event data before persisting", async () => {
  const store = memoryStore();
  const events = createGoalEngineEventStore(store, secret);
  await assert.rejects(() => events.append("owner-a", runId, { type: "step.started", stepId: "INVALID", attempt: 1 }), /Evento do motor inválido/);
  await assert.rejects(() => events.append("owner-a", runId, { type: "step.failed", stepId: "step-1", reason: 7 }), /Motivo de falha inválido/);
  assert.equal(store.records.size, 0);
});


test("persists an explicit terminal status without requiring a step identifier", async () => {
  const store = memoryStore();
  const events = createGoalEngineEventStore(store, secret);
  await events.append("owner-a", runId, {
    type: "goal.finished",
    status: "needs_approval",
    completedSteps: 2,
    totalSteps: 3,
  });
  const result = await events.list("owner-a", runId);
  assert.deepEqual(result[0].event, {
    type: "goal.finished",
    status: "needs_approval",
    completedSteps: 2,
    totalSteps: 3,
  });
  await assert.rejects(() => events.append("owner-a", runId, {
    type: "goal.finished",
    status: "completed",
    completedSteps: 4,
    totalSteps: 3,
  }), /Estado final do motor inválido/);
});
