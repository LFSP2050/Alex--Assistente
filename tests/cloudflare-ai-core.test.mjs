// Cloudflare AI response normalization regression coverage.
import test from "node:test";
import assert from "node:assert/strict";
import { runCloudflareAiWithBinding } from "../lib/cloudflare-ai-core.ts";

const invoke = (output) => runCloudflareAiWithBinding(
  { async run() { return output; } },
  "@cf/zai-org/glm-4.7-flash",
  { system: "sistema", transcript: "mensagem" },
);

test("Cloudflare AI adapter disables GLM internal thinking and returns visible model response", async () => {
  let received;
  const binding = {
    async run(model, input) {
      received = { model, input };
      return { choices: [{ message: { role: "assistant", content: "  Olá, sou o ALEX.  " } }] };
    },
  };
  const result = await runCloudflareAiWithBinding(binding, "@cf/zai-org/glm-4.7-flash", {
    system: "Responde em português de Portugal.",
    transcript: "UTILIZADOR: Olá",
  });
  assert.equal(result, "Olá, sou o ALEX.");
  assert.equal(received.model, "@cf/zai-org/glm-4.7-flash");
  assert.deepEqual(received.input.messages, [
    { role: "system", content: "Responde em português de Portugal." },
    { role: "user", content: "UTILIZADOR: Olá" },
  ]);
  assert.equal(received.input.max_completion_tokens, 1200);
  assert.deepEqual(received.input.chat_template_kwargs, { enable_thinking: false });
});

test("accepts OpenAI-compatible chat-completion output", async () => {
  assert.equal(await invoke({ choices: [{ message: { content: "Resposta compatível." } }] }), "Resposta compatível.");
});

test("accepts nested result and data envelopes", async () => {
  assert.equal(await invoke({ result: { choices: [{ message: { content: [{ type: "text", text: "Resposta aninhada." }] } }] } }), "Resposta aninhada.");
  assert.equal(await invoke({ data: { output_text: "Resposta em data." } }), "Resposta em data.");
});

test("accepts object-shaped choices and delta content", async () => {
  assert.equal(await invoke({ choices: { message: { content: "Escolha em objeto." } } }), "Escolha em objeto.");
  assert.equal(await invoke({ choices: [{ delta: { content: "Resposta incremental." } }] }), "Resposta incremental.");
});

test("does not mistake private reasoning-only output for a user-visible answer", async () => {
  await assert.rejects(
    invoke({ choices: [{ message: { content: "", reasoning_content: "internal reasoning" } }] }),
    /resposta vazia/i,
  );
});

test("fails closed when binding or model output is missing", async () => {
  await assert.rejects(
    runCloudflareAiWithBinding(undefined, "@cf/zai-org/glm-4.7-flash", { system: "s", transcript: "t" }),
    /ligação Cloudflare Workers AI não está disponível/i,
  );
  await assert.rejects(invoke({}), /resposta vazia/i);
});
