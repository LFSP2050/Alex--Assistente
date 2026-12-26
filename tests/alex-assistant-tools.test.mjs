import test from "node:test";
import assert from "node:assert/strict";
import { createAlexAssistantTools } from "../lib/alex-assistant-tools.ts";

test("general assistant exposes only public read-only tools", () => {
  const tools = createAlexAssistantTools({ ownerKey: "owner-test", secret: "x".repeat(40) });
  assert.deepEqual(tools.map(tool => tool.name).sort(), ["agents.list", "business.read", "calendar.create", "calendar.read", "learning.read", "metricool.read", "research.search", "todoist.create", "todoist.read"]);
  assert.ok(tools.filter(tool => tool.name.endsWith(".create")).every(tool => tool.access === "protected"));
  assert.ok(tools.filter(tool => !tool.name.endsWith(".create")).every(tool => tool.access === "read"));
});

test("general research validates bounded non-empty queries", () => {
  const tool = createAlexAssistantTools({ ownerKey: "owner-test", secret: "x".repeat(40) }).find(item => item.name === "research.search");
  assert.ok(tool);
  assert.equal(tool.validate({ query: "energia solar" }).ok, true);
  assert.equal(tool.validate({ query: "x" }).ok, false);
  assert.equal(tool.validate({ query: "energia solar", extra: true }).ok, false);
  assert.equal(tool.validate({ query: "a".repeat(501) }).ok, false);
});

test("general agent catalogue is read-only and does not expose credentials", async () => {
  const tool = createAlexAssistantTools({ ownerKey: "owner-test", secret: "x".repeat(40) }).find(item => item.name === "agents.list");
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

test("calendar and Todoist writes are protected and validate exact payloads", () => {
  const tools = createAlexAssistantTools({ ownerKey: "owner-test", secret: "x".repeat(40) });
  const calendar = tools.find(item => item.name === "calendar.create");
  const todoist = tools.find(item => item.name === "todoist.create");
  assert.equal(calendar.access, "protected");
  assert.equal(calendar.validate({ summary: "Consulta", start: "2027-01-02T10:00:00Z", end: "2027-01-02T11:00:00Z" }).ok, true);
  assert.equal(calendar.validate({ summary: "Consulta", start: "2027-01-02T11:00:00Z", end: "2027-01-02T10:00:00Z" }).ok, false);
  assert.equal(todoist.access, "protected");
  assert.equal(todoist.validate({ content: "Comprar leite", dueString: "tomorrow", priority: 2 }).ok, true);
  assert.equal(todoist.validate({ content: "Comprar leite", priority: 5 }).ok, false);
});
