import test from "node:test";
import assert from "node:assert/strict";
import { createAgentPlan } from "../lib/agent-planner.ts";
import {
  completeExecutionStep, createExecutionJob, executionIdempotencyKey, commandForExecutionStep,
  failExecutionStep, recordExecutionResult, startNextExecutionStep, runReadOnlyExecution, recoverInterruptedExecutionJob,
} from "../lib/orchestrator-executor.ts";

test("Metricool execution preserves whether the user asked for scheduled publications", () => {
  assert.equal(
    commandForExecutionStep("metricool", "Mostra o estado da Metricool"),
    "mostra o estado da Metricool",
  );
  assert.equal(
    commandForExecutionStep("metricool", "Consulta publicações agendadas na Metricool"),
    "mostra publicações agendadas na Metricool",
  );
  assert.equal(
    commandForExecutionStep("calendar", "Consulta a agenda e publicações agendadas"),
    "consulta a minha agenda",
  );
  assert.equal(commandForExecutionStep("research", "Pesquisa na web"), null);
});

test("execution jobs are owner-scoped and idempotent for the same request key", () => {
  const plan = createAgentPlan("Consulta a minha agenda e tarefas no Todoist");
  const first = createExecutionJob(plan, "owner-1", "request-123", "2026-12-19T12:00:00.000Z");
  const retry = createExecutionJob(plan, "owner-1", "request-123", "2026-12-19T12:00:00.000Z");
  const otherOwner = createExecutionJob(plan, "owner-2", "request-123", "2026-12-19T12:00:00.000Z");
  assert.equal(first.id, retry.id);
  assert.notEqual(first.id, otherOwner.id);
  assert.equal(executionIdempotencyKey("owner-1", "request-123"), executionIdempotencyKey("owner-1", "request-123"));
  assert.notEqual(executionIdempotencyKey("owner-1", "request-123"), executionIdempotencyKey("owner-2", "request-123"));
});

test("read-only steps advance strictly in dependency order", () => {
  const plan = createAgentPlan("Consulta a minha agenda e tarefas no Todoist");
  let job = createExecutionJob(plan, "owner-1", "request-456", "2026-12-19T12:00:00.000Z");
  job = startNextExecutionStep(job, "2026-12-19T12:00:01.000Z");
  assert.equal(job.status, "running");
  assert.equal(job.steps[0].status, "running");
  assert.throws(() => startNextExecutionStep(job), /already running/);
  job = completeExecutionStep(job, "step-1", "2026-12-19T12:00:02.000Z");
  assert.equal(job.status, "queued");
  assert.equal(job.steps[0].status, "completed");
  job = startNextExecutionStep(job, "2026-12-19T12:00:03.000Z");
  assert.equal(job.steps[1].status, "running");
  job = completeExecutionStep(job, "step-2", "2026-12-19T12:00:04.000Z");
  assert.equal(job.status, "completed");
});

test("writes and metered research stop before any execution", () => {
  const writePlan = createAgentPlan("Cria uma reunião na agenda");
  const writeJob = createExecutionJob(writePlan, "owner-1", "write-1");
  const blockedWrite = startNextExecutionStep(writeJob);
  assert.equal(blockedWrite.status, "blocked");
  assert.equal(blockedWrite.steps[0].status, "blocked");
  assert.equal(blockedWrite.steps[0].errorCode, "confirmation_required");

  const researchPlan = createAgentPlan("Pesquisa na web sobre ferramentas gratuitas");
  const researchJob = createExecutionJob(researchPlan, "owner-1", "research-1");
  assert.equal(startNextExecutionStep(researchJob).status, "blocked");
});

test("failed steps stop the job and reject invalid transitions", () => {
  const plan = createAgentPlan("Consulta a minha agenda");
  let job = createExecutionJob(plan, "owner-1", "failure-1");
  job = startNextExecutionStep(job);
  job = failExecutionStep(job, "step-1", "provider_unavailable");
  assert.equal(job.status, "failed");
  assert.equal(job.steps[0].status, "failed");
  assert.throws(() => completeExecutionStep(job, "step-1"), /not running/);
});

test("rejects malformed, oversized, or unsafe plans and idempotency keys", () => {
  const plan = createAgentPlan("Consulta a minha agenda");
  assert.throws(() => createExecutionJob({ ...plan, writesEnabled: true }, "owner-1", "key"), /not eligible/);
  assert.throws(() => createExecutionJob({ ...plan, steps: [] }, "owner-1", "key"), /not eligible/);
  assert.throws(() => createExecutionJob(plan, "owner-1", "x".repeat(129)), /Invalid execution idempotency/);
});

test("read results are persisted in bounded form with credential fields removed", () => {
  const plan = createAgentPlan("Consulta a minha agenda");
  let job = createExecutionJob(plan, "owner-1", "result-1");
  job = startNextExecutionStep(job);
  job = recordExecutionResult(job, "step-1", "calendar", {
    status: "completed",
    events: [{ summary: "Consulta", access_token: "must-not-persist" }],
    authorization: "must-not-persist"
  });
  assert.equal(job.results.length, 1);
  assert.equal(job.results[0].result.status, "completed");
  assert.equal(job.results[0].result.events[0].summary, "Consulta");
  assert.equal("access_token" in job.results[0].result.events[0], false);
  assert.equal("authorization" in job.results[0].result, false);
  assert.throws(() => recordExecutionResult(job, "step-1", "calendar", {}), /already exists/);
  assert.throws(() => recordExecutionResult(job, "step-2", "calendar", {}), /does not belong/);
});


test("read result sanitization redacts credentials embedded in text fields", () => {
  const plan = createAgentPlan("Consulta a minha agenda");
  let job = createExecutionJob(plan, "owner-1", "text-secret-1");
  job = startNextExecutionStep(job);
  job = recordExecutionResult(job, "step-1", "calendar", {
    description: "Bearer bearer-secret access_token=access-secret refresh-token:'refresh-secret' password=pw-secret",
    details: "JWT eyJabcdefghijk.abcdefghijk.abcdefghijk"
  });
  const stored = JSON.stringify(job.results);
  for (const secret of ["bearer-secret", "access-secret", "refresh-secret", "pw-secret", "eyJabcdefghijk"]) {
    assert.equal(stored.includes(secret), false);
  }
  assert.match(stored, /REDACTED/);
});

test("production read executor dispatches Calendar, Todoist and Metricool sequentially", async () => {
  const goal = "Consulta a minha agenda, tarefas no Todoist e publicações agendadas na Metricool";
  const plan = createAgentPlan(goal);
  assert.deepEqual(plan.steps.map(step => step.intent), ["calendar", "tasks", "metricool"]);
  const initial = createExecutionJob(plan, "owner-1", "three-read-integrations");
  const calls = [];
  const persisted = [];
  const outcome = await runReadOnlyExecution(
    initial,
    goal,
    async command => {
      calls.push(command);
      return {
        ok: true,
        status: 200,
        payload: { status: "completed", executed: true, policy: "read_only", command }
      };
    },
    async job => {
      persisted.push(job.steps.map(step => step.status));
      return job;
    }
  );

  assert.equal(outcome.job.status, "completed");
  assert.deepEqual(calls, [
    "consulta a minha agenda",
    "mostra as minhas tarefas",
    "mostra publicações agendadas na Metricool"
  ]);
  assert.deepEqual(outcome.job.results.map(result => result.intent), ["calendar", "tasks", "metricool"]);
  assert.ok(persisted.some(statuses => statuses[0] === "completed" && statuses[1] === "pending"));
  assert.deepEqual(outcome.job.steps.map(step => step.status), ["completed", "completed", "completed"]);
});

test("production read executor persists unexpected dispatch exceptions and stops", async () => {
  const goal = "Consulta a minha agenda e tarefas no Todoist";
  const initial = createExecutionJob(createAgentPlan(goal), "owner-1", "dispatch-exception");
  const calls = [];
  const persisted = [];
  const outcome = await runReadOnlyExecution(
    initial,
    goal,
    async command => {
      calls.push(command);
      throw new Error("provider transport details must not leak");
    },
    async job => {
      persisted.push(job);
      return job;
    }
  );
  assert.deepEqual(calls, ["consulta a minha agenda"]);
  assert.equal(outcome.job.status, "failed");
  assert.equal(outcome.job.steps[0].status, "failed");
  assert.equal(outcome.job.steps[0].errorCode, "dispatch_exception");
  assert.equal(outcome.job.steps[1].status, "pending");
  assert.equal(outcome.failure?.status, 502);
  assert.match(outcome.failure?.message || "", /não será repetido automaticamente/);
  assert.equal(persisted.at(-1)?.status, "failed");
});

test("production read executor stops after an integration failure without dispatching later steps", async () => {
  const goal = "Consulta a minha agenda e tarefas no Todoist";
  const initial = createExecutionJob(createAgentPlan(goal), "owner-1", "stop-on-error");
  const calls = [];
  const outcome = await runReadOnlyExecution(
    initial,
    goal,
    async command => {
      calls.push(command);
      return { ok: false, status: 401, payload: { error: "integration not connected" } };
    },
    async job => job
  );
  assert.deepEqual(calls, ["consulta a minha agenda"]);
  assert.equal(outcome.job.status, "failed");
  assert.equal(outcome.job.steps[0].errorCode, "integration_auth_required");
  assert.equal(outcome.job.steps[1].status, "pending");
  assert.equal(outcome.failure?.status, 401);
});


test("recovery resumes queued jobs without replaying completed read steps", () => {
  const goal = "Consulta a minha agenda e tarefas no Todoist";
  const plan = createAgentPlan(goal);
  let job = createExecutionJob(plan, "owner-recovery", "queued-recovery", "2026-12-20T00:00:00.000Z");
  job = startNextExecutionStep(job, "2026-12-20T00:00:01.000Z");
  job = recordExecutionResult(job, "step-1", "calendar", { status: "completed", executed: true });
  job = completeExecutionStep(job, "step-1", "2026-12-20T00:00:02.000Z");
  const recovered = recoverInterruptedExecutionJob(job, "2026-12-20T00:00:03.000Z");
  assert.equal(recovered?.status, "queued");
  assert.equal(recovered?.steps[0].status, "completed");
  assert.equal(recovered?.steps[1].status, "pending");
  assert.equal(recovered?.results.length, 1);
});

test("recovery resets only a stale in-flight read step and preserves its attempt count", () => {
  const job = startNextExecutionStep(
    createExecutionJob(createAgentPlan("Consulta a minha agenda"), "owner-recovery", "stale-read", "2026-12-20T00:00:00.000Z"),
    "2026-12-20T00:00:01.000Z"
  );
  assert.equal(recoverInterruptedExecutionJob(job, "2026-12-20T00:04:59.000Z"), null);
  const recovered = recoverInterruptedExecutionJob(job, "2026-12-20T00:05:02.000Z");
  assert.equal(recovered?.status, "queued");
  assert.equal(recovered?.steps[0].status, "pending");
  assert.equal(recovered?.steps[0].attempts, 1);
  assert.equal(recovered?.steps[0].errorCode, "recovered_after_interruption");
  const resumed = startNextExecutionStep(recovered, "2026-12-20T00:05:03.000Z");
  assert.equal(resumed.steps[0].attempts, 2);
  assert.equal(resumed.steps[0].errorCode, null);
});

test("recovery refuses failed, completed, blocked, and unsafe in-flight jobs", () => {
  const base = createExecutionJob(createAgentPlan("Consulta a minha agenda"), "owner-recovery", "no-recover");
  assert.equal(recoverInterruptedExecutionJob({ ...base, status: "completed" }, "2026-12-20T01:00:00.000Z"), null);
  assert.equal(recoverInterruptedExecutionJob({ ...base, status: "failed" }, "2026-12-20T01:00:00.000Z"), null);
  assert.equal(recoverInterruptedExecutionJob({ ...base, status: "blocked" }, "2026-12-20T01:00:00.000Z"), null);
  const running = startNextExecutionStep(base, "2026-12-20T00:00:01.000Z");
  const unsafe = { ...running, steps: running.steps.map(step => ({ ...step, action: "confirm", requiresUserConfirmation: true })) };
  assert.throws(() => recoverInterruptedExecutionJob(unsafe, "2026-12-20T00:06:00.000Z"), /Only unconfirmed read-only/);
});
