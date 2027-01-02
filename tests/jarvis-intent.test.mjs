import test from "node:test";
import assert from "node:assert/strict";
import { isJarvisDevelopmentIntent } from "../lib/jarvis-intent.ts";
import { detectConnectedDataIntent } from "../lib/chat-data-intent.mjs";
import { readFileSync } from "node:fs";

test("routes Todoist requests to assistant even when task titles mention workflow or code", () => {
  assert.equal(isJarvisDevelopmentIntent(
    "Cria no meu Todoist uma tarefa com o título «ALEX TESTE FINAL — recuperação Workflow». Pede-me autorização antes de executar.",
    false,
    ""
  ), false);
  assert.equal(isJarvisDevelopmentIntent(
    'Cria uma tarefa: "corrigir o build do ALEX"',
    false,
    ""
  ), false);
});

test("routes explicit ALEX engineering requests to development", () => {
  assert.equal(isJarvisDevelopmentIntent("Corrige o workflow de deployment do ALEX.", false, ""), true);
  assert.equal(isJarvisDevelopmentIntent("Implementa a nova funcionalidade no código.", false, ""), true);
});

test("continues a development workflow only for short contextual follow-ups", () => {
  assert.equal(isJarvisDevelopmentIntent("Continua", true, "ALEX · Desenvolvimento"), true);
  assert.equal(isJarvisDevelopmentIntent("Continua", true, "ALEX · Execução"), false);
  assert.equal(isJarvisDevelopmentIntent("Consulta as minhas tarefas", true, "ALEX · Desenvolvimento"), false);
});

test("exact Calendar and Todoist lookup is forced through assistant chat, not development", () => {
  const request = "Consulta os meus próximos compromissos do Google Calendar e as minhas tarefas atuais do Todoist. Apresenta os dados reais, separados por serviço.";
  const intent = detectConnectedDataIntent(request);
  assert.equal(intent.calendar, true);
  assert.equal(intent.todoist, true);
  const page = readFileSync(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const isConnectedDataRequest = connectedDataIntent\.calendar \|\| connectedDataIntent\.todoist \|\| connectedDataIntent\.metricool/);
  assert.match(page, /!isConnectedDataRequest && isJarvisDevelopmentIntent/);
  assert.match(page, /const mode = "assistant";/);
  assert.match(page, /fetch\("\/api\/development-agent\/workflow"/);
});

test("connected data request takes priority even when prior conversation context is development", () => {
  const request = "Consulta os meus próximos compromissos do Google Calendar e as minhas tarefas atuais do Todoist.";
  const intent = detectConnectedDataIntent(request);
  const isConnectedDataRequest = intent.calendar || intent.todoist || intent.metricool;
  const developmentIntent = !isConnectedDataRequest && isJarvisDevelopmentIntent(request, false, "ALEX · Desenvolvimento");
  assert.equal(isConnectedDataRequest, true);
  assert.equal(developmentIntent, false);
});
