import test from "node:test";
import assert from "node:assert/strict";
import { classifyIntent, createExecutionPlan } from "../lib/orchestrator-core.ts";

test("routes known read-only capabilities through the allow-list", () => {
  const cases = [
    ["mostrar agentes", "agents", "agents.list", "none", false],
    ["estado do sistema", "status", "system.status", "none", false],
    ["ajuda", "help", "help.show", "none", false],
    ["consulta a minha agenda", "calendar", "calendar.read", "google_required", false],
    ["mostra as minhas tarefas", "tasks", "todoist.read", "account_required", false],
    ["mostra o estado da Metricool", "metricool", "metricool.read", "google_required", false],
    ["mostra publicações agendadas", "metricool", "metricool.read", "google_required", false],
    ["mostra o meu negócio", "business", "business.read", "account_required", false],
    ["mostra os meus produtos digitais", "business", "business.read", "account_required", false],
    ["mostra a minha memória", "learning", "learning.read", "account_required", false],
    ["o que aprendeste sobre mim", "learning", "learning.read", "account_required", false],
    ["mostra a minha memória", "learning", "learning.read", "account_required", false],
    ["o que aprendeste sobre mim", "learning", "learning.read", "account_required", false],
    ["abre o Todoist", "tasks", "todoist.read", "account_required", false],
    ["pesquisa energia solar", "research", "research.search", "account_required", true],
    ["explica inteligência artificial", "conversation", "model.chat", "account_required", true],
  ];
  for (const [message, intent, capability, authentication, metered] of cases) {
    const plan = createExecutionPlan(message);
    assert.equal(plan.intent, intent);
    assert.equal(plan.capability, capability);
    assert.equal(plan.authentication, authentication);
    assert.equal(plan.metered, metered);
    assert.equal(plan.policy, "read_only");
  }
});

test("unknown or potentially dangerous requests never become write capabilities", () => {
  for (const message of [
    "apaga todos os meus eventos",
    "transfere dinheiro da minha conta",
    "desliga o alarme de casa",
    "envia uma mensagem ao meu chefe",
    "adiciona um evento à agenda",
    "agenda uma reunião para amanhã",
    "atualiza a minha tarefa",
    "paga esta fatura",
    "publica um post na Metricool",
    "agenda uma publicação nas redes sociais",
    "cria um produto digital no meu negócio",
  ]) {
    const plan = createExecutionPlan(message);
    assert.equal(plan.intent, "conversation");
    assert.equal(plan.policy, "read_only");
    assert.equal(plan.metered, true);
    assert.equal(plan.capability, "model.chat");
  }
});

test("intent classification is accent-insensitive and case-insensitive", () => {
  assert.equal(classifyIntent("CONSULTA O CALENDÁRIO"), "calendar");
  assert.equal(classifyIntent("PESQUISA na WEB sobre energia"), "research");
  assert.equal(classifyIntent("MOSTRA AS PUBLICAÇÕES AGENDADAS"), "metricool");
  assert.equal(classifyIntent("MOSTRA O MEU NEGÓCIO"), "business");
  assert.equal(classifyIntent("MOSTRA A MINHA MEMÓRIA"), "learning");
  assert.equal(classifyIntent("MOSTRA A MINHA MEMÓRIA"), "learning");
});
