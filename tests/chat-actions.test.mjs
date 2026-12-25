import test from "node:test";
import assert from "node:assert/strict";
import { parseTodoistChatDraft, parseTodoistCompleteDraft, parseCalendarCreateDraft } from "../lib/chat-actions.ts";

test("parses an explicit Todoist task request", () => {
  assert.deepEqual(parseTodoistChatDraft("Cria tarefa no Todoist: Pagar a conta; prazo: 2027-01-05; prioridade: p2"), {
    content: "Pagar a conta", dueString: "2027-01-05", priority: "p2",
  });
});

test("supports a task without optional fields", () => {
  assert.deepEqual(parseTodoistChatDraft("Adiciona tarefa: Comprar pão"), { content: "Comprar pão" });
});

test("does not convert ambiguous prose into a write", () => {
  assert.equal(parseTodoistChatDraft("Tenho de comprar pão amanhã"), null);
  assert.equal(parseTodoistChatDraft("Cria tarefa: Comprar pão; apagar tudo"), null);
  assert.equal(parseTodoistChatDraft("Cria tarefa: " + "x".repeat(501)), null);
});


test("parses an explicit Todoist completion request", () => {
  assert.deepEqual(parseTodoistCompleteDraft("Conclui tarefa no Todoist: Pagar a conta"), { content: "Pagar a conta" });
});

test("does not infer Todoist completion from ambiguous prose", () => {
  assert.equal(parseTodoistCompleteDraft("Já paguei a conta"), null);
  assert.equal(parseTodoistCompleteDraft("Conclui tarefa: " + "x".repeat(501)), null);
});


test("parses an explicit Google Calendar event with timezone offsets", () => {
  assert.deepEqual(parseCalendarCreateDraft(
    "Cria evento no Google Calendar: Consulta; início: 2027-01-05T10:00+00:00; fim: 2027-01-05T10:45+00:00"
  ), {
    summary: "Consulta",
    start: "2027-01-05T10:00+00:00",
    end: "2027-01-05T10:45+00:00",
  });
});

test("rejects ambiguous or invalid Google Calendar writes", () => {
  assert.equal(parseCalendarCreateDraft("Tenho uma consulta amanhã às 10"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T10:00; fim: 2027-01-05T11:00"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T11:00Z; fim: 2027-01-05T10:00Z"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T10:00Z; fim: 2027-01-05T11:00Z; extra"), null);
});
