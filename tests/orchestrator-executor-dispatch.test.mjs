import test from "node:test";
import assert from "node:assert/strict";
import { commandForExecutionStep } from "../lib/orchestrator-executor.ts";

test("executor maps Calendar, Todoist and Metricool read steps to scoped commands", () => {
  assert.equal(commandForExecutionStep("calendar", "Consulta agenda"), "consulta a minha agenda");
  assert.equal(commandForExecutionStep("tasks", "Consulta tarefas"), "mostra as minhas tarefas");
  assert.equal(commandForExecutionStep("metricool", "Mostra o estado da Metricool"), "mostra o estado da Metricool");
  assert.equal(
    commandForExecutionStep("metricool", "Consulta publicações agendadas na Metricool"),
    "mostra publicações agendadas na Metricool"
  );
});

test("executor refuses intents without an explicitly allow-listed read command", () => {
  assert.equal(commandForExecutionStep("research", "Pesquisa na web"), null);
  assert.equal(commandForExecutionStep("conversation", "Cria uma publicação"), null);
  assert.equal(commandForExecutionStep("unknown", "faz qualquer coisa"), null);
});
