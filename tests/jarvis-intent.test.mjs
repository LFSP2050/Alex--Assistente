import test from "node:test";
import assert from "node:assert/strict";
import { isJarvisDevelopmentIntent } from "../lib/jarvis-intent.ts";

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
