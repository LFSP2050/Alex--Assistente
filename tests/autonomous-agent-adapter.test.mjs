import test from "node:test";
import assert from "node:assert/strict";
import { createAutonomousExecutionTools } from "../lib/autonomous-agent-adapter.ts";

const definitions = [
  { name: "calendar.read", domain: "calendar", description: "Read calendar.", access: "read", inputSchema: { type: "object", additionalProperties: false }, validate: input => Object.keys(input).length ? { ok: false, reason: "No arguments." } : { ok: true, value: {} } },
  { name: "repo.create_draft_pull_request", domain: "development", description: "Create isolated Draft PR.", access: "isolated_write", inputSchema: { type: "object", additionalProperties: false }, validate: input => Object.keys(input).length ? { ok: false, reason: "No arguments." } : { ok: true, value: {} } },\n  { name: "calendar.create", domain: "calendar", description: "Create calendar event.", access: "write_confirm", inputSchema: { type: "object", additionalProperties: false }, validate: input => Object.keys(input).length ? { ok: false, reason: "No arguments." } : { ok: true, value: {} } },
  { name: "system.shutdown", domain: "system", description: "Disabled operation.", access: "blocked", inputSchema: { type: "object", additionalProperties: false }, validate: () => ({ ok: true, value: {} }) },
];

test("adapter maps registry policy to the durable executor without weakening approvals", async () => {
  let readCount = 0;
  let writeCount = 0;\n  let isolatedWriteCount = 0;
  const tools = createAutonomousExecutionTools(definitions, {
    "calendar.read": async () => { readCount++; return { events: [] }; },
    "calendar.create": async () => { writeCount++; return { created: true }; },\n    "repo.create_draft_pull_request": async () => { isolatedWriteCount++; return { draft: true }; },
    "system.shutdown": async () => { throw new Error("must never be exposed"); },
  });
  assert.deepEqual(tools.map(tool => [tool.name, tool.access]), [
    ["calendar.read", "read"], ["repo.create_draft_pull_request", "isolated_write"], ["calendar.create", "protected"],
  ]);
  assert.equal(tools[0].validate({}).ok, true);
  assert.equal(tools[0].validate({ unexpected: true }).ok, false);
  assert.equal(tools[1].validate({}).ok, true);\n  await tools[1].execute({}, { ownerId: "owner", taskId: "task", signal: new AbortController().signal });\n  assert.equal(isolatedWriteCount, 1);
  await tools[0].execute({}, { ownerId: "owner", taskId: "task", signal: new AbortController().signal });
  assert.equal(readCount, 1);
  assert.equal(writeCount, 0);
});

test("adapter refuses to build an incomplete server-side tool registry", () => {
  assert.throws(() => createAutonomousExecutionTools(definitions, {
    "calendar.read": async () => ({}),
  }), /Missing server-side handler/);
});
