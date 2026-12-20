import test from "node:test";
import assert from "node:assert/strict";
import { createAgentPlan } from "../lib/agent-planner.ts";

// Isolated test-only key; never use production credentials in CI fixtures.
process.env.AUTH_SECRET ??= "alex-test-only-auth-secret-32-bytes-minimum";
import { createD1PrivateStore } from "../lib/d1-private-store.ts";
import { completeExecutionStep, createExecutionJob, recordExecutionResult, startNextExecutionStep } from "../lib/orchestrator-executor.ts";
import { createOrLoadExecutionJob, readExecutionJob, saveExecutionJob } from "../lib/orchestrator-executor-store.ts";

function fakeD1() {
  const rows = new Map();
  const statement = (sql, values = []) => ({
    bind(...args) { return statement(sql, args); },
    async run() {
      if (sql.startsWith("INSERT OR IGNORE")) {
        const [key, value, updated] = values;
        if (rows.has(key)) return { meta: { changes: 0 } };
        rows.set(key, { record_key: key, record_value: value, version: 1, updated_at: updated });
        return { meta: { changes: 1 } };
      }
      if (sql.startsWith("UPDATE alex_private_records")) {
        const [value, updated, key, version] = values, row = rows.get(key);
        if (!row || row.version !== version) return { meta: { changes: 0 } };
        rows.set(key, { ...row, record_value: value, version: version + 1, updated_at: updated });
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    },
    async first() {
      const [key] = values;
      const row = rows.get(key);
      return row ? { ...row } : null;
    },
  });
  return { prepare(sql) { return statement(sql); } };
}

test("durable jobs are encrypted, owner-isolated, and idempotent", async () => {
  const store = createD1PrivateStore(fakeD1());
  const plan = createAgentPlan("Consulta a minha agenda");
  const first = await createOrLoadExecutionJob(store, plan, "owner-a", "request-1", "2026-12-19T12:00:00.000Z");
  const retry = await createOrLoadExecutionJob(store, plan, "owner-a", "request-1", "2026-12-19T12:01:00.000Z");
  const other = await readExecutionJob(store, "owner-b", "request-1");
  assert.equal(first.created, true);
  assert.equal(retry.created, false);
  assert.equal(first.job.id, retry.job.id);
  assert.equal(first.version, retry.version);
  assert.equal(other, null);
});

test("durable job transitions use compare-and-swap and verify writes", async () => {
  const store = createD1PrivateStore(fakeD1());
  const plan = createAgentPlan("Consulta a minha agenda");
  const created = await createOrLoadExecutionJob(store, plan, "owner-a", "request-2");
  const started = startNextExecutionStep(created.job);
  const saved = await saveExecutionJob(store, started, created.version);
  assert.equal(saved.version, created.version + 1);
  assert.equal(saved.job.status, "running");
  await assert.rejects(() => saveExecutionJob(store, completeExecutionStep(started, "step-1"), created.version), /changed concurrently/);
  const completed = await saveExecutionJob(store, completeExecutionStep(saved.job, "step-1"), saved.version);
  assert.equal(completed.job.status, "completed");
});

test("same idempotency key cannot silently represent a different plan", async () => {
  const store = createD1PrivateStore(fakeD1());
  await createOrLoadExecutionJob(store, createAgentPlan("Consulta a minha agenda"), "owner-a", "same-key");
  await assert.rejects(
    () => createOrLoadExecutionJob(store, createAgentPlan("Consulta tarefas no Todoist"), "owner-a", "same-key"),
    /different execution plan/,
  );
});

test("completed job replay returns the persisted read result without re-execution", async () => {
  const store = createD1PrivateStore(fakeD1());
  const plan = createAgentPlan("Consulta a minha agenda");
  const created = await createOrLoadExecutionJob(store, plan, "owner-replay", "request-replay");
  let job = startNextExecutionStep(created.job);
  job = recordExecutionResult(job, "step-1", "calendar", { status: "completed", events: [{ summary: "Evento de teste" }] });
  job = completeExecutionStep(job, "step-1");
  await saveExecutionJob(store, job, created.version);
  const replay = await createOrLoadExecutionJob(store, plan, "owner-replay", "request-replay");
  assert.equal(replay.created, false);
  assert.equal(replay.job.status, "completed");
  assert.equal(replay.job.results.length, 1);
  assert.equal(replay.job.results[0].result.events[0].summary, "Evento de teste");
});
