// Cloudflare AI response normalization regression coverage.
import test from "node:test";
import assert from "node:assert/strict";
import { runCloudflareAiWithBinding } from "../lib/cloudflare-ai-core.ts";

const invoke = (output) => runCloudflareAiWithBinding(
  { async run() { return output; } },
  "@cf/zai-org/glm-4.7-flash",
  { system: "sistema", transcript: "mensagem" },
);

test("sends system and transcript messages and returns direct model response", async () => {
  let received;
  const binding = { async run(model, input) { received = { model, input }; return { response: " Olá, ALEX. " }; } };
  assert.equal(await runCloudflareAiWithBinding(binding, "@cf/zai-org/glm-4.7-flash", { system: "s", transcript: "t" }), "Olá, ALEX.");
  assert.equal(received.model, "@cf/zai-org/glm-4.7-flash");
  assert.deepEqual(received.input.messages, [{ role: "system", content: "s" }, { role: "user", content: "t" }]);
  assert.equal(received.input.max_completion_tokens, 1200);
});

test("accepts OpenAI-compatible chat-completion output", async () => {
  assert.equal(await invoke({ choices: [{ message: { content: "Resposta compatível." } }] }), "Resposta compatível.");
});

test("accepts nested result/data envelopes and text blocks", async () => {
  assert.equal(await invoke({ result: { choices: [{ message: { content: [{ type: "text", text: "Resposta aninhada." }] } }] } }), "Resposta aninhada.");
  assert.equal(await invoke({ data: { output_text: "Resposta em data." } }), "Resposta em data.");
  assert.equal(await invoke({ choices: [{ message: { content: [{ type: "output_text", content: { text: "Bloco alternativo." } }] } }] }), "Bloco alternativo.");
});

test("accepts object choices, delta output and nested message wrappers", async () => {
  assert.equal(await invoke({ choices: { message: { content: "Escolha em objeto." } } }), "Escolha em objeto.");
  assert.equal(await invoke({ choices: [{ delta: { content: "Resposta incremental." } }] }), "Resposta incremental.");
  assert.equal(await invoke({ message: { content: { text: "Mensagem aninhada." } } }), "Mensagem aninhada.");
});

test("diagnoses empty OpenAI-compatible envelopes without logging prompt or metadata values", async () => {
  await assert.rejects(invoke({ id: "private-id", object: "chat.completion", choices: [{ message: { content: null }, finish_reason: "stop" }] }),
    error => {
      assert.match(error.message, /choices=1/);
      assert.match(error.message, /content=null/);
      assert.doesNotMatch(error.message, /private-id/);
      return true;
    });
});

test("fails closed when binding or model output is missing", async () => {
  await assert.rejects(runCloudflareAiWithBinding(undefined, "model", { system: "s", transcript: "t" }), /ligação Cloudflare Workers AI não está disponível/i);
  await assert.rejects(invoke({}), /não devolveu texto utilizável/i);
});
