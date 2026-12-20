import test from "node:test";
import assert from "node:assert/strict";
import { runCloudflareAiWithBinding, extractCloudflareAiText } from "../lib/cloudflare-ai-core.ts";

const input = { system: "Responde em português de Portugal.", transcript: "UTILIZADOR: Olá" };

test("Cloudflare AI adapter sends system and transcript messages and returns the model response", async () => {
  let received;
  const binding = {
    async run(model, payload) {
      received = { model, payload };
      return { response: "  Olá, sou o ALEX.  " };
    },
  };
  const result = await runCloudflareAiWithBinding(binding, "@cf/zai-org/glm-4.7-flash", input);
  assert.equal(result, "Olá, sou o ALEX.");
  assert.equal(received.model, "@cf/zai-org/glm-4.7-flash");
  assert.deepEqual(received.payload.messages, [
    { role: "system", content: input.system },
    { role: "user", content: input.transcript },
  ]);
  assert.equal(received.payload.max_completion_tokens, 1200);
});

test("extracts common Workers AI and OpenAI-compatible response envelopes", () => {
  assert.equal(extractCloudflareAiText({ response: " native " }), "native");
  assert.equal(extractCloudflareAiText({ result: { response: "nested result" } }), "nested result");
  assert.equal(extractCloudflareAiText({ data: { output_text: "nested data" } }), "nested data");
  assert.equal(extractCloudflareAiText({ choices: [{ message: { content: "chat completion" } }] }), "chat completion");
  assert.equal(extractCloudflareAiText({ choices: [{ message: { content: [{ type: "text", text: "content block" }] } }] }), "content block");
  assert.equal(extractCloudflareAiText({ output_text: "output text" }), "output text");
  assert.equal(extractCloudflareAiText({ output: [{ content: [{ text: "output block" }] }] }), "output block");
  assert.equal(extractCloudflareAiText({ choices: [{ text: "choice text" }] }), "choice text");
});

test("Cloudflare AI adapter fails closed when binding or model output is missing", async () => {
  await assert.rejects(runCloudflareAiWithBinding(undefined, "model", input), /ligação Cloudflare Workers AI não está disponível/i);
  await assert.rejects(
    runCloudflareAiWithBinding({ async run() { return {}; } }, "model", input),
    /não devolveu texto reconhecível/i,
  );
});
