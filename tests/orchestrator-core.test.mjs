import test from "node:test";
import assert from "node:assert/strict";
import { classifyIntent, createExecutionPlan, parseCalendarEventCommand, parseTodoistCompleteCommand, parseTodoistTaskCommand } from "../lib/orchestrator-core.ts";
import { READ_ONLY_CAPABILITIES } from "../lib/jarvis-runtime.ts";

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
    ["abre o Todoist", "tasks", "todoist.read", "account_required", false],
    ["pesquisa energia solar", "research", "research.search", "account_required", false],
    ["mostra o estado da casa inteligente", "home", "home.read", "google_required", false],
    ["abre https://example.com", "browser", "browser.read", "google_required", false],
    ["segue o link \"Sobre\" em https://example.com", "browser", "browser.read", "google_required", false],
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

test("execution plans derive agent, authentication and metering from the central capability manifest", () => {
  const intents = [
    "explica inteligência artificial",
    "pesquisa energia solar",
    "consulta a minha agenda",
    "mostra as minhas tarefas",
    "mostra o estado da Metricool",
    "mostra o meu negócio",
    "mostra a minha memória",
    "mostrar agentes",
    "estado do sistema",
    "ajuda",
    "mostra o estado da casa inteligente",
    "abre https://example.com",
  ];
  for (const message of intents) {
    const plan = createExecutionPlan(message);
    const manifest = READ_ONLY_CAPABILITIES[plan.capability];
    assert.ok(manifest, "every planned capability must exist in the central manifest");
    assert.equal(plan.agent, manifest.agent);
    assert.equal(plan.authentication, manifest.authentication);
    assert.equal(plan.metered, manifest.metered);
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
  assert.equal(classifyIntent("MOSTRA O ESTADO DA CASA INTELIGENTE"), "home");
  assert.equal(classifyIntent("ABRE https://example.com"), "browser");
});

test("parses only explicit Todoist task chat commands", () => {
  assert.deepEqual(parseTodoistTaskCommand("Adiciona tarefa: Comprar leite"), { content: "Comprar leite" });
  assert.deepEqual(parseTodoistTaskCommand("Cria uma tarefa no Todoist: Ligar ao banco; prazo: amanhã às 10:00; prioridade: p1"), {
    content: "Ligar ao banco", dueString: "amanhã às 10:00", priority: "p1",
  });
  assert.deepEqual(parseTodoistTaskCommand("Regista tarefa: Entregar documento; prioridade: p3; prazo: sexta-feira"), {
    content: "Entregar documento", dueString: "sexta-feira", priority: "p3",
  });
});

test("ambiguous or malformed task requests never become a write draft", () => {
  for (const message of [
    "adiciona tarefa comprar leite", "adiciona tarefa: ", "adiciona tarefa: Comprar leite; amanhã",
    "adiciona tarefa: Comprar leite; prioridade: p5", "adiciona tarefa: Comprar leite; prazo:",
    "adiciona tarefa: " + "x".repeat(501), "apaga tarefa: Comprar leite",
  ]) assert.equal(parseTodoistTaskCommand(message), null, message);
  assert.equal(createExecutionPlan("adiciona tarefa: Comprar leite").capability, "model.chat");
});

test("Todoist priority labels map to the API's 1–4 scale with p1 highest", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../app/api/todoist/tasks/route.ts", import.meta.url), "utf8");
  assert.match(route, /p1:\s*4/);
  assert.match(route, /p2:\s*3/);
  assert.match(route, /p3:\s*2/);
  assert.match(route, /p4:\s*1/);
});

test("parses explicit Google Calendar event commands with timezone-qualified timestamps", () => {
  assert.deepEqual(parseCalendarEventCommand("Cria evento: Consulta; início: 2026-12-20T10:00:00+00:00; fim: 2026-12-20T10:30:00+00:00"), {
    summary: "Consulta", start: "2026-12-20T10:00:00+00:00", end: "2026-12-20T10:30:00+00:00",
  });
  assert.deepEqual(parseCalendarEventCommand("Adiciona um evento no Google Calendar: Dentista; inicio: 2026-12-21T11:00:00+01:00; fim: 2026-12-21T11:30:00+01:00"), {
    summary: "Dentista", start: "2026-12-21T11:00:00+01:00", end: "2026-12-21T11:30:00+01:00",
  });
});

test("ambiguous or malformed Calendar event commands never become write drafts", () => {
  for (const message of [
    "cria evento consulta amanhã às 10", "cria evento: Consulta",
    "cria evento: Consulta; início: 2026-12-20T10:00:00; fim: 2026-12-20T10:30:00",
    "cria evento: Consulta; início: 2026-12-20T10:30:00Z; fim: 2026-12-20T10:00:00Z",
    "cria evento: Consulta; início: 2026-12-20T10:00:00Z; início: 2026-12-20T10:05:00Z; fim: 2026-12-20T10:30:00Z",
    "cria evento: Consulta; início: inválido; fim: 2026-12-20T10:30:00Z",
    "cria evento: Consulta; início: 2026-02-31T10:00:00Z; fim: 2026-02-31T10:30:00Z",
    "cria evento: Consulta; início: 2026-12-20T10:00:00+15:00; fim: 2026-12-20T10:30:00+15:00",
    "cria evento: Consulta; início: 2026-12-20T10:00:00Z; fim: 2026-12-20T10:30:00Z; local: Santarém",
    "cria evento: " + "x".repeat(201) + "; início: 2026-12-20T10:00:00Z; fim: 2026-12-20T10:30:00Z",
  ]) assert.equal(parseCalendarEventCommand(message), null, message);
  assert.equal(createExecutionPlan("cria evento: Consulta; início: 2026-12-20T10:00:00Z; fim: 2026-12-20T10:30:00Z").capability, "model.chat");
});

test("parses only explicit Todoist task completion commands", () => {
  assert.deepEqual(parseTodoistCompleteCommand("Conclui tarefa no Todoist: Comprar leite"), { content: "Comprar leite" });
  assert.deepEqual(parseTodoistCompleteCommand("Marca como concluída a tarefa no Todoist: Ligar ao banco"), { content: "Ligar ao banco" });
  for (const message of [
    "conclui tarefa: Comprar leite", "conclui tarefa no Todoist Comprar leite",
    "conclui tarefa no Todoist: ", "conclui tarefa no Todoist: " + "x".repeat(501),
    "apaga tarefa no Todoist: Comprar leite",
  ]) assert.equal(parseTodoistCompleteCommand(message), null, message);
});

test("JARVIS continuation requests recover the previous durable task prompt", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(page, /lastDurableAssistantIndex >= 0 && lastDurableAssistantIndex > latestUserIndex/);
  assert.match(page, /messages\.slice\(0, lastDurableAssistantIndex\)\.reverse\(\)\.find\(message => message\.role === "user"\)/);
  assert.match(page, /Continuação da tarefa anterior\. Pedido anterior:/);
});

test("JARVIS prepares Todoist writes in chat and only executes after explicit confirmation", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(page, /fetch\("\/api\/development-agent\/workflow"/);
  assert.match(page, /fetch\("\/api\/development-agent\/workflow\/approval"/);
  assert.doesNotMatch(page, /fetch\("\/api\/orchestrate"/);
  assert.match(page, /fetch\("\/api\/actions\/prepare"/);
  assert.match(page, /pending\.status !== "pending"/);
  assert.match(page, /fetch\("\/api\/actions\/execute"/);
  assert.match(page, /Confirmar criação no Todoist/);
});

test("Todoist completion requests stay on the read-only conversation path", () => {
  const plan = createExecutionPlan("Conclui tarefa no Todoist: Comprar leite");
  assert.equal(plan.intent, "conversation");
  assert.equal(plan.capability, "model.chat");
  assert.equal(plan.policy, "read_only");
  assert.equal(plan.metered, true);
});

test("Calendar creation requests stay on the read-only conversation path", () => {
  const plan = createExecutionPlan("Cria evento: Consulta; início: 2026-12-20T10:00:00Z; fim: 2026-12-20T10:30:00Z");
  assert.equal(plan.intent, "conversation");
  assert.equal(plan.capability, "model.chat");
  assert.equal(plan.policy, "read_only");
  assert.equal(plan.metered, true);
});

test("browser intent recognizes explicit link following", () => {
  assert.equal(classifyIntent('Segue o link "Sobre" em https://example.com'), "browser");
  assert.equal(classifyIntent("segue o link em https://example.com"), "browser");
});
