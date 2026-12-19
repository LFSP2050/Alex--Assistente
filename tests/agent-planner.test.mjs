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

test("write requests remain preparation only and never become write capabilities", () => {
  const plan = createAgentPlan("Cria uma reunião na agenda e publica nas redes sociais");
  assert.equal(plan.writesEnabled, false);
  assert.ok(plan.steps.every(step => step.capability !== "calendar.write" && step.capability !== "metricool.write"));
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

test("chat UI blocks multi-step and confirmation-required plans without partial execution", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const gate = source.indexOf("steps.some(step=>step.requiresUserConfirmation)||steps.length>1");
  const blockedReply = source.indexOf("não executei parcialmente nenhuma ação", gate);
  const gateReturn = source.indexOf("return;", blockedReply);
  const dispatcher = source.indexOf('fetch("/api/commands"');
  assert.notEqual(gate, -1, "multi-step or confirmation-required plans need a hard UI gate");
  assert.notEqual(blockedReply, -1, "the user must be told that no partial action ran");
  assert.ok(gateReturn > blockedReply && gateReturn < dispatcher,
    "the UI must return before reaching the command dispatcher");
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
