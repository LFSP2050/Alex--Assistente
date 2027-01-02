import test from "node:test";
import assert from "node:assert/strict";
import { createAutonomousToolRegistry } from "../lib/autonomous-tool-registry.ts";

const objectValidator = (input) => {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => key !== "query") ||
      typeof input.query !== "string" || !input.query.trim() || input.query.length > 120) {
    return { ok: false, reason: "Expected a query." };
  }
  return { ok: true, value: { query: input.query.trim() } };
};

const definitions = () => [
  {
    name: "research.search",
    domain: "research",
    description: "Search public information.",
    access: "read",
    inputSchema: { type: "object", additionalProperties: false, properties: { query: { type: "string" } }, required: ["query"] },
    validate: objectValidator,
  },
  {
    name: "repo.create_draft_pull_request",
    domain: "development",
    description: "Create a task-scoped Draft PR.",
    access: "isolated_write",
    inputSchema: { type: "object", additionalProperties: false, properties: { query: { type: "string" } }, required: ["query"] },
    validate: objectValidator,
  },
  {
    name: "calendar.create",
    domain: "calendar",
    description: "Create a calendar event after owner confirmation.",
    access: "write_confirm",
    inputSchema: { type: "object", additionalProperties: false, properties: { query: { type: "string" } }, required: ["query"] },
    validate: objectValidator,
  },
  {
    name: "system.shutdown",
    domain: "system",
    description: "Disabled operation.",
    access: "blocked",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    validate: () => ({ ok: true, value: {} }),
  },
];

test("registry rejects duplicate names and malformed registrations", () => {
  assert.throws(() => createAutonomousToolRegistry([...definitions(), definitions()[0]]));
  assert.throws(() => createAutonomousToolRegistry([{ ...definitions()[0], name: "Bad Name" }]));
  assert.throws(() => createAutonomousToolRegistry([{ ...definitions()[0], access: "automatic_write" }]));
});

test("model manifest contains read, isolated and confirmable tools but not blocked tools", () => {
  const registry = createAutonomousToolRegistry(definitions());
  assert.deepEqual(registry.modelTools().map(tool => tool.name), ["research.search", "repo.create_draft_pull_request", "calendar.create"]);
  assert.deepEqual(registry.names(), ["calendar.create", "repo.create_draft_pull_request", "research.search", "system.shutdown"]);
});

test("read tools become executable only after strict server validation", () => {
  const registry = createAutonomousToolRegistry(definitions());
  assert.equal(registry.decide("research.search", { query: "  weather  " }).status, "ready");
  assert.deepEqual(registry.decide("research.search", { query: "  weather  " }).input, { query: "weather" });
  assert.equal(registry.decide("research.search", { query: "   " }).status, "invalid");
  assert.equal(registry.decide("research.search", { query: "x", extra: true }).status, "invalid");
});

test("task-scoped isolated writes are executable while protected mutations still require approval", () => {
  const registry = createAutonomousToolRegistry(definitions());
  assert.equal(registry.decide("repo.create_draft_pull_request", { query: "fix tests" }).status, "ready");
  assert.equal(registry.decide("calendar.create", { query: "meeting" }).status, "approval_required");
});

test("mutating tools always require explicit approval", () => {
  const registry = createAutonomousToolRegistry(definitions());
  const decision = registry.decide("calendar.create", { query: "meeting" });
  assert.equal(decision.status, "approval_required");
  assert.equal(registry.decide("calendar.create", { query: "meeting", extra: true }).status, "invalid");
});

test("unknown and blocked tools fail closed", () => {
  const registry = createAutonomousToolRegistry(definitions());
  assert.equal(registry.decide("unknown.tool", {}).status, "unknown_tool");
  assert.equal(registry.decide("system.shutdown", {}).status, "blocked");
  assert.equal(registry.decide("../research.search", {}).status, "invalid");
});
