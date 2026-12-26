import test from "node:test";
import assert from "node:assert/strict";
import { createAlexAssistantTools } from "../lib/alex-assistant-tools.ts";

test("general assistant exposes only public read-only tools", () => {
  const tools = createAlexAssistantTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ["agents.list", "research.search"]);
  assert.ok(tools.every(tool => tool.access === "read"));
});

test("general research validates bounded non-empty queries", () => {
  const tool = createAlexAssistantTools().find(item => item.name === "research.search");
  assert.ok(tool);
  assert.equal(tool.validate({ query: "energia solar" }).ok, true);
  assert.equal(tool.validate({ query: "x" }).ok, false);
  assert.equal(tool.validate({ query: "energia solar", extra: true }).ok, false);
  assert.equal(tool.validate({ query: "a".repeat(501) }).ok, false);
});

test("general agent catalogue is read-only and does not expose credentials", async () => {
  const tool = createAlexAssistantTools().find(item => item.name === "agents.list");
  assert.ok(tool);
  assert.equal(tool.validate({}).ok, true);
  assert.equal(tool.validate({ extra: true }).ok, false);
  const output = await tool.execute({}, {
    ownerId: "owner-test",
    taskId: "12345678901234567890",
    signal: new AbortController().signal
  });
  assert.ok(Array.isArray(output.agents));
  assert.ok(output.agents.length > 0);
  assert.ok(output.agents.every(agent => !("token" in agent) && !("secret" in agent)));
});
