import test from "node:test";
import assert from "node:assert/strict";
import { createCloudflareDevelopmentModel } from "../lib/development-agent-cloudflare.ts";

const controller = new AbortController();
const tools = [{ name: "repo.read", description: "Read a file.", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }];

test("sends documented function tools to GLM-4.7-Flash and parses tool calls", async () => {
  let request;
  const model = createCloudflareDevelopmentModel({
    binding: { async run(name, input) {
      request = { name, input };
      return { choices: [{ message: { role: "assistant", content: "", tool_calls: [
        { id: "call_1", type: "function", function: { name: "repo.read", arguments: JSON.stringify({ path: "README.md" }) } }
      ] } }] };
    } }
  });
  const result = await model({ system: "System rules", messages: [{ role: "user", content: "Read README" }], tools, signal: controller.signal });
  assert.equal(request.name, "@cf/zai-org/glm-4.7-flash");
  assert.equal(request.input.tools[0].function.name, "repo.read");
  assert.equal(request.input.tools[0].function.parameters.type, "object");
  assert.equal(request.input.parallel_tool_calls, false);
  assert.deepEqual(result.toolCalls, [{ id: "call_1", name: "repo.read", input: { path: "README.md" } }]);
});

test("serializes assistant tool calls and tool results for the next model turn", async () => {
  let request;
  const model = createCloudflareDevelopmentModel({
    binding: { async run(_name, input) { request = input; return { response: "Done." }; } }
  });
  await model({
    system: "System rules",
    messages: [
      { role: "assistant", content: "", toolCalls: [{ id: "call_1", name: "repo.read", input: { path: "README.md" } }] },
      { role: "tool", toolCallId: "call_1", name: "repo.read", content: JSON.stringify({ ok: true }) }
    ],
    tools, signal: controller.signal
  });
  assert.equal(request.messages[1].role, "assistant");
  assert.equal(request.messages[1].tool_calls[0].function.arguments, JSON.stringify({ path: "README.md" }));
  assert.equal(request.messages[2].role, "tool");
  assert.equal(request.messages[2].tool_call_id, "call_1");
});

test("fails closed on malformed tool arguments or unsupported model", async () => {
  const malformed = createCloudflareDevelopmentModel({
    binding: { async run() { return { choices: [{ message: { tool_calls: [
      { id: "call_1", function: { name: "repo.read", arguments: "{bad" } }
    ] } }] }; } }
  });
  await assert.rejects(malformed({ system: "x", messages: [], tools, signal: controller.signal }), /argumentos.*inválidos/);
  assert.throws(() => createCloudflareDevelopmentModel({
    binding: { async run() { return {}; } }, model: "@cf/unknown/model"
  }), /modelo Workers AI validado/);
});
