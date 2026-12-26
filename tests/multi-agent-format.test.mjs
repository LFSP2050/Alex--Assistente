import test from "node:test";
import assert from "node:assert/strict";
import { formatMultiAgentReply } from "../lib/multi-agent-format.ts";

test("formats Calendar and Todoist results without exposing JSON", () => {
  const reply = formatMultiAgentReply({
    status: "completed",
    results: [
      { agent: "Google Calendar", status: "completed", result: { events: [] } },
      { agent: "Todoist", status: "completed", result: { tasks: [
        { content: "Ir ao banco", due: "2026-12-28", priority: 3 },
        { content: "Rever documentos", due: null, priority: 2 },
      ] } },
    ],
  });
  assert.match(reply, /Consulta concluída \(2\/2 serviços\)/);
  assert.match(reply, /Não tens compromissos registados/);
  assert.match(reply, /Ir ao banco · prazo: 28\/12\/2026 · prioridade: Alta/);
  assert.match(reply, /Rever documentos · sem prazo · prioridade: Média/);
  assert.equal(reply.includes('"tasks"'), false);
  assert.equal(reply.includes('"priority"'), false);
});

test("clearly labels partial and skipped agent results", () => {
  const reply = formatMultiAgentReply({
    status: "partial",
    results: [
      { agent: "Google Calendar", status: "failed", error: "Sessão expirada" },
      { agent: "Todoist", status: "skipped" },
    ],
  });
  assert.match(reply, /Consulta parcialmente concluída/);
  assert.match(reply, /não concluído: Sessão expirada/);
  assert.match(reply, /não executado/);
});
