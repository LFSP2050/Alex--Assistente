import test from "node:test";
import assert from "node:assert/strict";
import { classifyIntent, createExecutionPlan, parseCalendarEventCommand, parseTodoistCompleteCommand, parseTodoistTaskCommand, parseTodoistUpdateCommand } from "../lib/orchestrator-core.ts";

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


test("parses only explicit Todoist task chat commands", () => {
  assert.deepEqual(parseTodoistTaskCommand("Adiciona tarefa: Comprar leite"), {
    content: "Comprar leite",
  });
  assert.deepEqual(parseTodoistTaskCommand("Cria uma tarefa no Todoist: Ligar ao banco; prazo: amanhã às 10:00; prioridade: p1"), {
    content: "Ligar ao banco",
    dueString: "amanhã às 10:00",
    priority: "p1",
  });
  assert.deepEqual(parseTodoistTaskCommand("Regista tarefa: Entregar documento; prioridade: p3; prazo: sexta-feira"), {
    content: "Entregar documento",
    dueString: "sexta-feira",
    priority: "p3",
  });
});

test("ambiguous or malformed task requests never become a write draft", () => {
  for (const message of [
    "adiciona tarefa comprar leite",
    "adiciona tarefa: ",
    "adiciona tarefa: Comprar leite; amanhã",
    "adiciona tarefa: Comprar leite; prioridade: p5",
    "adiciona tarefa: Comprar leite; prazo:",
    "adiciona tarefa: " + "x".repeat(501),
    "apaga tarefa: Comprar leite",
  ]) {
    assert.equal(parseTodoistTaskCommand(message), null, message);
  }
  assert.equal(createExecutionPlan("adiciona tarefa: Comprar leite").capability, "model.chat");
});

test("chat task creation obtains explicit confirmation before posting to Todoist", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const parser = page.indexOf("parseTodoistTaskCommand(text)");
  const confirmation = page.indexOf('prepareConfirmedAction("todoist.create",todoistDraft)', parser);
  const write = page.indexOf('fetch("/api/todoist/tasks"', confirmation);
  assert.ok(parser >= 0 && confirmation > parser && write > confirmation);
  assert.match(page, /Criação cancelada\. Não foi criada nenhuma tarefa\./);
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
  assert.deepEqual(parseCalendarEventCommand(
    "Cria evento: Consulta; início: 2026-12-20T10:00:00+00:00; fim: 2026-12-20T10:30:00+00:00"
  ), {
    summary: "Consulta",
    start: "2026-12-20T10:00:00+00:00",
    end: "2026-12-20T10:30:00+00:00",
  });
  assert.deepEqual(parseCalendarEventCommand(
    "Adiciona um evento no Google Calendar: Dentista; inicio: 2026-12-21T11:00:00+01:00; fim: 2026-12-21T11:30:00+01:00"
  ), {
    summary: "Dentista",
    start: "2026-12-21T11:00:00+01:00",
    end: "2026-12-21T11:30:00+01:00",
  });
});

test("ambiguous or malformed Calendar event commands never become write drafts", () => {
  for (const message of [
    "cria evento consulta amanhã às 10",
    "cria evento: Consulta",
    "cria evento: Consulta; início: 2026-12-20T10:00:00; fim: 2026-12-20T10:30:00",
    "cria evento: Consulta; início: 2026-12-20T10:30:00Z; fim: 2026-12-20T10:00:00Z",
    "cria evento: Consulta; início: 2026-12-20T10:00:00Z; início: 2026-12-20T10:05:00Z; fim: 2026-12-20T10:30:00Z",
    "cria evento: Consulta; início: inválido; fim: 2026-12-20T10:30:00Z",
    "cria evento: Consulta; início: 2026-02-31T10:00:00Z; fim: 2026-02-31T10:30:00Z",
    "cria evento: Consulta; início: 2026-12-20T10:00:00+15:00; fim: 2026-12-20T10:30:00+15:00",
    "cria evento: Consulta; início: 2026-12-20T10:00:00Z; fim: 2026-12-20T10:30:00Z; local: Santarém",
    "cria evento: " + "x".repeat(201) + "; início: 2026-12-20T10:00:00Z; fim: 2026-12-20T10:30:00Z",
  ]) {
    assert.equal(parseCalendarEventCommand(message), null, message);
  }
  assert.equal(createExecutionPlan("cria evento: Consulta; início: 2026-12-20T10:00:00Z; fim: 2026-12-20T10:30:00Z").capability, "model.chat");
});

test("chat Calendar creation requires explicit confirmation before posting", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const parser = page.indexOf("parseCalendarEventCommand(text)");
  const confirmation = page.indexOf('prepareConfirmedAction("calendar.create",calendarDraft)', parser);
  const write = page.indexOf('fetch("/api/calendar"', confirmation);
  assert.ok(parser >= 0 && confirmation > parser && write > confirmation);
  assert.match(page, /Criação cancelada\. Não foi criado nenhum evento\./);
});


test("parses only explicit Todoist task completion commands", () => {
  assert.deepEqual(parseTodoistCompleteCommand("Conclui tarefa no Todoist: Comprar leite"), {
    content: "Comprar leite",
  });
  assert.deepEqual(parseTodoistCompleteCommand("Marca como concluída a tarefa no Todoist: Ligar ao banco"), {
    content: "Ligar ao banco",
  });
  for (const message of [
    "conclui tarefa: Comprar leite",
    "conclui tarefa no Todoist Comprar leite",
    "conclui tarefa no Todoist: ",
    "conclui tarefa no Todoist: " + "x".repeat(501),
    "apaga tarefa no Todoist: Comprar leite",
  ]) {
    assert.equal(parseTodoistCompleteCommand(message), null, message);
  }
});

test("chat Todoist completion resolves one exact active task and confirms before POST", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const parser = page.indexOf("parseTodoistCompleteCommand(text)");
  const list = page.indexOf('fetch("/api/todoist/tasks"', parser);
  const confirmation = page.indexOf('prepareConfirmedAction("todoist.complete",payload)', list);
  const write = page.indexOf('fetch("/api/todoist/tasks/complete"', confirmation);
  assert.ok(parser >= 0 && list > parser && confirmation > list && write > confirmation);
  assert.match(page, /Não encontrei uma tarefa ativa com esse título no Todoist/);
  assert.match(page, /Encontrei várias tarefas com esse mesmo título no Todoist/);
  assert.match(page, /Conclusão cancelada\. A tarefa continua por concluir\./);
});

test("Todoist completion endpoint is owner-bound, same-origin and consumes a one-use confirmation", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../app/api/todoist/tasks/complete/route.ts", import.meta.url), "utf8");
  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /enforceRateLimit\(request, "todoist-complete"/);
  assert.match(route, /getTodoistSession\(request\)/);
  assert.match(route, /"todoist\.complete"/);
  assert.match(route, /session\.owner_email\.toLowerCase\(\)/);
  assert.match(route, /\/tasks\/.*\/close/);
});


test("parses only labelled Todoist task update commands", () => {
  assert.deepEqual(parseTodoistUpdateCommand(
    "Atualiza tarefa no Todoist: Comprar leite; novo título: Comprar leite e pão; prazo: amanhã às 18:00; prioridade: p1"
  ), {
    currentContent: "Comprar leite",
    content: "Comprar leite e pão",
    dueString: "amanhã às 18:00",
    priority: "p1",
  });
  assert.deepEqual(parseTodoistUpdateCommand(
    "Altera a tarefa no Todoist: Ligar ao banco; prazo: sexta-feira"
  ), {
    currentContent: "Ligar ao banco",
    dueString: "sexta-feira",
  });
  for (const message of [
    "atualiza tarefa: Comprar leite; prazo: amanhã",
    "atualiza tarefa no Todoist: Comprar leite",
    "atualiza tarefa no Todoist: ; prazo: amanhã",
    "atualiza tarefa no Todoist: Comprar leite; prioridade: p5",
    "atualiza tarefa no Todoist: Comprar leite; prazo:",
    "atualiza tarefa no Todoist: Comprar leite; local: Santarém",
    "atualiza tarefa no Todoist: Comprar leite; prioridade: p1; prioridade: p2",
    "atualiza tarefa no Todoist: " + "x".repeat(501) + "; prazo: amanhã",
  ]) {
    assert.equal(parseTodoistUpdateCommand(message), null, message);
  }
});

test("chat Todoist update resolves one exact active task and confirms before POST", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const parser = page.indexOf("parseTodoistUpdateCommand(text)");
  const list = page.indexOf('fetch("/api/todoist/tasks"', parser);
  const confirmation = page.indexOf('prepareConfirmedAction("todoist.update",payload)', list);
  const write = page.indexOf('fetch("/api/todoist/tasks/update"', confirmation);
  assert.ok(parser >= 0 && list > parser && confirmation > list && write > confirmation);
  assert.match(page, /Não encontrei uma tarefa ativa com esse título no Todoist/);
  assert.match(page, /Encontrei várias tarefas com esse mesmo título no Todoist/);
  assert.match(page, /Alteração cancelada\. A tarefa mantém os dados anteriores\./);
});

test("Todoist update endpoint checks owner, origin, confirmation and stale task content", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../app/api/todoist/tasks/update/route.ts", import.meta.url), "utf8");
  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /enforceRateLimit\(request, "todoist-update"/);
  assert.match(route, /getTodoistSession\(request\)/);
  assert.match(route, /"todoist\.update"/);
  assert.match(route, /session\.owner_email\.toLowerCase\(\)/);
  assert.match(route, /current\.data\?\.content !== currentContent/);
  assert.match(route, /method: "POST"/);
});
