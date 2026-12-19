import test from "node:test";
import assert from "node:assert/strict";
import { runCloudflareAiWithBinding } from "../lib/cloudflare-ai-core.ts";

test("Cloudflare AI adapter sends system and transcript messages and returns the model response", async () => {
  let received;
  const binding = {
    async run(model, input) {
      received = { model, input };
      return { response: "  Olá, sou o ALEX.  " };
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
});

test("Cloudflare AI adapter accepts OpenAI-compatible chat-completion output", async () => {
  const result = await runCloudflareAiWithBinding({
    async run() { return { choices: [{ message: { content: "Resposta compatível." } }] }; },
  }, "@cf/zai-org/glm-4.7-flash", { system: "sistema", transcript: "mensagem" });
  assert.equal(result, "Resposta compatível.");
});

test("Cloudflare AI adapter fails closed when binding or model output is missing", async () => {
  await assert.rejects(
    runCloudflareAiWithBinding(undefined, "@cf/zai-org/glm-4.7-flash", { system: "s", transcript: "t" }),
    /ligação Cloudflare Workers AI não está disponível/i,
  );
  await assert.rejects(
    runCloudflareAiWithBinding({ async run() { return {}; } }, "@cf/zai-org/glm-4.7-flash", { system: "s", transcript: "t" }),
    /resposta vazia/i,
  );
});
