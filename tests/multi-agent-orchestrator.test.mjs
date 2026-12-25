import test from "node:test";
import assert from "node:assert/strict";
import {
  createMultiAgentPlan,
  executeMultiAgentPlan,
} from "../lib/multi-agent-orchestrator.ts";

test("plans explicit multi-domain read-only requests in deterministic order", () => {
  const plan = createMultiAgentPlan("Compara a minha agenda e as minhas tarefas Todoist");
  assert.ok(plan);
  assert.equal(plan.policy, "read_only");
  assert.equal(plan.strategy, "sequential");
  assert.deepEqual(plan.steps.map(step => step.capability), ["calendar.read", "todoist.read"]);
});

test("routes the owner's exact Calendar plus Todoist read-only request to both agents", () => {
  const prompt = "Consulta o meu Google Calendar e o Todoist. Apresenta os compromissos de amanhã e as tarefas pendentes. Não alteres nem cries nada. Quero que identifiques quais os serviços que conseguiste consultar realmente.";
  const plan = createMultiAgentPlan(prompt);
  assert.ok(plan, "the natural-language read-only request must be recognized as a multi-agent plan");
  assert.deepEqual(plan.steps.map(step => step.capability), ["calendar.read", "todoist.read"]);
  assert.equal(plan.policy, "read_only");
});


test("limits a request for today to today's Lisbon date in both services", () => {
  const plan = createMultiAgentPlan("Consulta o meu Google Calendar e o Todoist. Apresenta os compromissos e tarefas pendentes de hoje, ordenados por hora e prioridade.");
  assert.ok(plan);
  assert.deepEqual(plan.steps[0].input, { windowDays: 1 });
  assert.equal(plan.steps[1].input.limit, 30);
  assert.match(plan.steps[1].input.dueDate, /^\d{4}-\d{2}-\d{2}$/);
});

test("treats agenda as a read-only noun and supports up to four distinct agents", () => {
  const agendaPlan = createMultiAgentPlan("Compara a minha agenda e as minhas tarefas");
  assert.ok(agendaPlan, "agenda as a noun must not be blocked as a write verb");
  assert.deepEqual(agendaPlan.steps.map(step => step.capability), ["calendar.read", "todoist.read"]);
  const plan = createMultiAgentPlan("Compara a agenda, tarefas, Metricool, meu negócio e novamente a agenda");
  assert.ok(plan);
  assert.equal(plan.steps.length, 4);
  assert.deepEqual(plan.steps.map(step => step.capability), [
    "calendar.read", "todoist.read", "metricool.read", "business.read",
  ]);
});

test("never turns write requests, unknown domains or single-agent requests into a plan", () => {
  for (const message of [
    "Cria uma tarefa e consulta a agenda",
    "Publica no Metricool e consulta o negócio",
    "Transfere dinheiro e consulta tarefas",
    "Consulta apenas a agenda",
    "Compara a agenda e controla as luzes",
    "Compara agenda e tarefas e pesquisa também",
  ]) assert.equal(createMultiAgentPlan(message), null, message);
});

test("executes steps sequentially and emits evidence events", async () => {
  const plan = createMultiAgentPlan("Compara a agenda e as tarefas");
  assert.ok(plan);
  const order = [];
  const events = [];
  const handlers = {
    "calendar.read": async () => { order.push("calendar"); return { count: 2 }; },
    "todoist.read": async () => { order.push("tasks"); return { count: 3 }; },
  };
  const result = await executeMultiAgentPlan(plan, handlers, { ownerId: "owner", requestId: "test" }, event => events.push(event));
  assert.deepEqual(order, ["calendar", "tasks"]);
  assert.equal(result.status, "completed");
  assert.deepEqual(result.results.map(item => item.status), ["completed", "completed"]);
  assert.equal(events.length, 2);
});

test("forwards every autonomous goal-engine event to the durable event sink", async () => {
  const plan = createMultiAgentPlan("Compara a agenda e as tarefas");
  assert.ok(plan);
  const persisted = [];
  const result = await executeMultiAgentPlan(plan, {
    "calendar.read": async () => ({ count: 1 }),
    "todoist.read": async () => ({ count: 2 }),
  }, { ownerId: "owner", requestId: "test" }, undefined, event => persisted.push(event));
  assert.equal(result.status, "completed");
  assert.deepEqual(persisted.map(event => event.type), [
    "step.started", "step.verified", "step.started", "step.verified", "goal.finished",
  ]);
  assert.equal(persisted[1].stepId, "step-1");
  assert.equal(persisted[3].stepId, "step-2");
  assert.deepEqual(persisted[4], {
    type: "goal.finished",
    status: "completed",
    completedSteps: 2,
    totalSteps: 2,
  });
});

test("stops after a failure, records it and marks later steps skipped", async () => {
  const plan = createMultiAgentPlan("Compara a agenda e as tarefas");
  assert.ok(plan);
  const order = [];
  const result = await executeMultiAgentPlan(plan, {
    "calendar.read": async () => { order.push("calendar"); throw new Error("Calendar unavailable"); },
    "todoist.read": async () => { order.push("tasks"); return {}; },
  }, { ownerId: "owner", requestId: "test" });
  assert.deepEqual(order, ["calendar"]);
  assert.equal(result.status, "failed");
  assert.deepEqual(result.results.map(item => item.status), ["failed", "skipped"]);
});

test("rejects forged steps and unsupported capabilities", async () => {
  const plan = createMultiAgentPlan("Compara a agenda e as tarefas");
  assert.ok(plan);
  const forged = { ...plan, steps: plan.steps.map((step, index) => index ? step : { ...step, capability: "admin.execute" }) };
  await assert.rejects(() => executeMultiAgentPlan(forged, {}, { ownerId: null, requestId: null }), /allow-list/);
});
