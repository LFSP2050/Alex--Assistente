import test from "node:test";
import assert from "node:assert/strict";
import { createAgentPlan } from "../lib/agent-planner.ts";

test("creates ordered plans for multi-domain read requests without executing them", () => {
  const plan = createAgentPlan("Consulta a minha agenda, tarefas no Todoist e publicações agendadas na Metricool");
  assert.equal(plan.status, "ready");
  assert.equal(plan.writesEnabled, false);
  assert.equal(plan.executionPolicy, "allow_list_only");
  assert.deepEqual(plan.steps.map(step => step.intent), ["calendar", "tasks", "metricool"]);
  assert.deepEqual(plan.steps.map(step => step.dependsOn), [[], ["step-1"], ["step-2"]]);
  assert.ok(plan.steps.every(step => step.action === "read" && !step.requiresUserConfirmation));
});

test("detects Portuguese accented topics without requiring brand names", () => {
  const plan = createAgentPlan("Consulta as minhas publicações agendadas e reuniões");
  assert.deepEqual(plan.steps.map(step => step.intent), ["calendar", "metricool"]);
});

test("metered research is explicitly marked for confirmation", () => {
  const plan = createAgentPlan("Pesquisa na web sobre ferramentas gratuitas");
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].intent, "research");
  assert.equal(plan.steps[0].action, "confirm");
  assert.equal(plan.steps[0].requiresUserConfirmation, true);
  assert.equal(plan.writesEnabled, false);
});

test("write requests remain confirmation-gated and never become write capabilities", () => {
  const plan = createAgentPlan("Cria uma reunião na agenda e publica nas redes sociais");
  assert.equal(plan.writesEnabled, false);
  assert.ok(plan.steps.every(step => step.action === "confirm" && step.requiresUserConfirmation));
  assert.ok(plan.steps.every(step => step.capability !== "calendar.write" && step.capability !== "metricool.write"));
});

test("direct Portuguese publish and schedule imperatives are confirmation-gated", () => {
  for (const goal of [
    "Publica um post na Metricool",
    "Agenda uma reunião na minha agenda",
    "Publique uma atualização nas redes sociais"
  ]) {
    const plan = createAgentPlan(goal);
    assert.ok(plan.steps.length > 0, goal);
    assert.ok(plan.steps.every(step => step.action === "confirm" && step.requiresUserConfirmation), goal);
  }
});

test("read requests mentioning scheduled publications are not mistaken for writes", () => {
  const plan = createAgentPlan("Consulta publicações agendadas na Metricool");
  assert.equal(plan.steps[0].intent, "metricool");
  assert.equal(plan.steps[0].action, "read");
  assert.equal(plan.steps[0].requiresUserConfirmation, false);
});

test("empty or oversized goals require clarification", () => {
  assert.equal(createAgentPlan("").status, "needs_clarification");
  assert.equal(createAgentPlan("x".repeat(2001)).status, "needs_clarification");
  assert.deepEqual(createAgentPlan("").steps, []);
});

test("chat UI requests a plan before dispatching a multi-domain command", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const planRequest = source.indexOf('fetch("/api/orchestrator/plan"');
  const dispatcher = source.indexOf('fetch("/api/commands"');
  assert.notEqual(planRequest, -1, "chat UI must call the authenticated planner");
  assert.notEqual(dispatcher, -1, "single-domain safe commands retain the existing dispatcher");
  assert.ok(planRequest < dispatcher, "planning must happen before command dispatch");
});

test("chat UI blocks confirmation-required plans and routes only read-only multi-step plans to the executor", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const confirmationGate = source.indexOf("if(steps.some(step=>step.requiresUserConfirmation))");
  const confirmationReturn = source.indexOf("return;", confirmationGate);
  const multiStepGate = source.indexOf("if(steps.length>1)", confirmationReturn);
  const nonReadGate = source.indexOf('if(steps.some(step=>step.action!=="read"))', multiStepGate);
  const nonReadReturn = source.indexOf("return;", nonReadGate);
  const executor = source.indexOf('fetch("/api/orchestrator/execute"', nonReadReturn);
  const dispatcher = source.indexOf('fetch("/api/commands"');
  assert.notEqual(confirmationGate, -1, "confirmation-required plans need a hard UI gate");
  assert.ok(confirmationReturn > confirmationGate && confirmationReturn < multiStepGate,
    "confirmation-required plans must return before execution");
  assert.notEqual(nonReadGate, -1, "multi-step plans must reject any non-read action");
  assert.ok(nonReadReturn > nonReadGate && nonReadReturn < executor,
    "non-read multi-step plans must return before the executor");
  assert.notEqual(executor, -1, "multi-step read-only plans must use the sequential executor");
  assert.ok(executor < dispatcher, "multi-step execution must not fall through to single-command dispatch");
});

test("chat UI fails closed when the central planner is unavailable", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const planRequest = source.indexOf('fetch("/api/orchestrator/plan"');
  const failClosed = source.indexOf("Não consegui validar o plano com o motor central", planRequest);
  const failureReturn = source.indexOf("return;", failClosed);
  const dispatcher = source.indexOf('fetch("/api/commands"', planRequest);
  assert.notEqual(failClosed, -1, "planner errors must stop command processing");
  assert.ok(failureReturn > failClosed && failureReturn < dispatcher,
    "the UI must return before dispatch when planning fails");
});
