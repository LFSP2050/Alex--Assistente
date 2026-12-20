import test from "node:test";
import assert from "node:assert/strict";
import { detectConnectedDataIntent } from "../lib/chat-data-intent.mjs";

test("detects calendar requests in Portuguese", () => {
  assert.deepEqual(detectConnectedDataIntent("Mostra a minha agenda de amanhã"), { calendar: true, todoist: false, metricool: false });
  assert.deepEqual(detectConnectedDataIntent("Que compromissos tenho esta semana?"), { calendar: true, todoist: false, metricool: false });
});

test("detects temporal agenda questions without an explicit calendar noun", () => {
  assert.deepEqual(detectConnectedDataIntent("O que tenho amanhã?"), { calendar: true, todoist: false, metricool: false });
});

test("detects Todoist task requests", () => {
  assert.deepEqual(detectConnectedDataIntent("Quais são as tarefas pendentes e os prazos?"), { calendar: false, todoist: true, metricool: false });
});

test("detects combined calendar and task requests", () => {
  assert.deepEqual(detectConnectedDataIntent("Compara a agenda com as minhas tarefas Todoist"), { calendar: true, todoist: true, metricool: false });
});

test("detects Metricool and social network requests", () => {
  assert.deepEqual(detectConnectedDataIntent("Mostra as minhas redes sociais no Metricool"), { calendar: false, todoist: false, metricool: true });
  assert.deepEqual(detectConnectedDataIntent("Quero consultar as publicações e analíticas"), { calendar: false, todoist: false, metricool: true });
});

test("does not trigger connected data reads for unrelated conversation", () => {
  assert.deepEqual(detectConnectedDataIntent("Ajuda-me a escrever uma mensagem"), { calendar: false, todoist: false, metricool: false });
});
