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
