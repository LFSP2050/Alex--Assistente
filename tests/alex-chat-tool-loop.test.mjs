import test from "node:test";
import assert from "node:assert/strict";
import { runAlexChatToolLoop } from "../lib/alex-chat-tool-loop.ts";

const signal = new AbortController().signal;
const tool = {
  name: "research.search",
  description: "Pesquisa pública.",
  inputSchema: { type: "object", additionalProperties: false, properties: { query: { type: "string" } }, required: ["query"] },
  validate(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).length !== 1 || typeof input.query !== "string" || input.query.trim().length < 3) {
      return { ok: false, reason: "Consulta inválida." };
    }
    return { ok: true, value: { query: input.query.trim() } };
  },
  async execute(input) { return { results: [{ title: "Resultado", query: input.query }] }; }
};

test("ALEX chat executes only registered tools and returns the model's final answer", async () => {
  let round = 0;
  const result = await runAlexChatToolLoop({
    system: "ALEX",
    messages: [{ role: "user", content: "Pesquisa sobre energia solar." }],
    tools: [tool],
    signal,
    model: async () => {
      round++;
      if (round === 1) return { content: "", toolCalls: [{ id: "call_1", name: "research.search", input: { query: "energia solar" } }] };
      return { content: "Encontrei um resultado." };
    }
  });
  assert.equal(round, 2);
  assert.equal(result.reply, "Encontrei um resultado.");
  assert.deepEqual(result.toolsUsed, ["research.search"]);
});

test("ALEX chat rejects unknown tool calls", async () => {
  await assert.rejects(() => runAlexChatToolLoop({
    system: "ALEX", messages: [{ role: "user", content: "faz" }], tools: [tool], signal,
    model: async () => ({ content: "", toolCalls: [{ id: "call_2", name: "system.delete", input: {} }] })
  }), /não autorizada/);
});

test("ALEX chat never executes invalid tool arguments", async () => {
  let executed = false;
  const invalidTool = { ...tool, async execute() { executed = true; return {}; } };
  const result = await runAlexChatToolLoop({
    system: "ALEX", messages: [{ role: "user", content: "pesquisa" }], tools: [invalidTool], signal,
    model: async ({ messages }) => messages.some(message => message.role === "tool")
      ? { content: "A consulta era inválida." }
      : { content: "", toolCalls: [{ id: "call_3", name: "research.search", input: { query: "x" } }] }
  });
  assert.equal(result.reply, "A consulta era inválida.");
  assert.equal(executed, false);
});

test("ALEX chat bounds model tool loops", async () => {
  await assert.rejects(() => runAlexChatToolLoop({
    system: "ALEX", messages: [{ role: "user", content: "pesquisa" }], tools: [tool], signal,
    model: async () => ({ content: "", toolCalls: [{ id: "call_4", name: "research.search", input: { query: "energia solar" } }] })
  }), /limite de ciclos/);
});
