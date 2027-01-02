import test from "node:test";
import assert from "node:assert/strict";
import {
  ALEX_CAPABILITY_REGISTRY,
  READ_ONLY_CAPABILITIES,
  dispatchReadOnlyCapability,
  validateCapabilityInput,
  validateRegisteredCapabilityInput,
} from "../lib/jarvis-runtime.ts";

test("the capability registry contains only explicit read-only operations", () => {
  assert.deepEqual(Object.keys(READ_ONLY_CAPABILITIES).sort(), [
    "agents.list", "browser.read", "business.read", "calendar.read", "help.show", "home.read", "learning.read", "metricool.read", "model.chat", "research.search", "system.status", "todoist.read",
  ]);
  for (const manifest of Object.values(READ_ONLY_CAPABILITIES)) {
    assert.equal(manifest.access, "read_only");
  }
});


test("the shared autonomous tool registry is the central capability validation gate", () => {
  assert.deepEqual(ALEX_CAPABILITY_REGISTRY.names(), Object.keys(READ_ONLY_CAPABILITIES).sort());
  assert.equal(ALEX_CAPABILITY_REGISTRY.modelTools().length, Object.keys(READ_ONLY_CAPABILITIES).length);
  assert.equal(ALEX_CAPABILITY_REGISTRY.decide("calendar.read", { windowDays: 7 }).status, "ready");
  assert.equal(ALEX_CAPABILITY_REGISTRY.decide("calendar.read", { windowDays: 8 }).status, "invalid");
  assert.equal(ALEX_CAPABILITY_REGISTRY.decide("calendar.create", {}).status, "unknown_tool");
  assert.equal(validateRegisteredCapabilityInput("todoist.read", { limit: 30 }).ok, true);
  assert.equal(validateRegisteredCapabilityInput("todoist.read", { limit: 30, unexpected: true }).ok, false);
  assert.equal(ALEX_CAPABILITY_REGISTRY.decide("todoist.read", { limit: 30, dueDate: "2026-12-24" }).status, "ready");
  assert.equal(validateRegisteredCapabilityInput("todoist.read", { limit: 30, dueDate: "2026-12-24" }).ok, true);
  assert.equal(ALEX_CAPABILITY_REGISTRY.decide("todoist.read", { limit: 30, dueDate: "not-a-date" }).status, "invalid");
});

test("input schemas reject unknown IDs, arbitrary URLs and unexpected fields", () => {
  assert.equal(validateCapabilityInput("admin.execute", {}).ok, false);
  assert.equal(validateCapabilityInput("research.search", { query: "solar", url: "https://evil.example" }).ok, false);
  assert.equal(validateCapabilityInput("model.chat", { message: "hello", code: "fetch(...)" }).ok, false);
  assert.equal(validateCapabilityInput("agents.list", { ownerId: "other-user" }).ok, false);
});

test("input schemas enforce bounds and types", () => {
  assert.equal(validateCapabilityInput("model.chat", { message: "hello" }).ok, true);
  assert.equal(validateCapabilityInput("model.chat", { message: " " }).ok, false);
  assert.equal(validateCapabilityInput("model.chat", { message: "x".repeat(2001) }).ok, false);
  assert.equal(validateCapabilityInput("research.search", { query: "AI" }).ok, false);
  assert.equal(validateCapabilityInput("research.search", { query: "solar energy" }).ok, true);
  assert.equal(validateCapabilityInput("calendar.read", { windowDays: 7 }).ok, true);
  assert.equal(validateCapabilityInput("calendar.read", { windowDays: 8 }).ok, false);
  assert.equal(validateCapabilityInput("todoist.read", { limit: 30 }).ok, true);
  assert.equal(validateCapabilityInput("todoist.read", { limit: 51 }).ok, false);
  assert.equal(validateCapabilityInput("todoist.read", { limit: 30, dueDate: "2026-12-24" }).ok, true);
  assert.equal(validateCapabilityInput("todoist.read", { limit: 30, dueDate: "not-a-date" }).ok, false);
  assert.equal(validateCapabilityInput("todoist.read", { limit: 30, dueDate: "2026-12-24", projectId: "unexpected" }).ok, false);
  assert.equal(validateCapabilityInput("metricool.read", { windowDays: 30 }).ok, true);
  assert.equal(validateCapabilityInput("metricool.read", { windowDays: 94 }).ok, false);
  assert.equal(validateCapabilityInput("metricool.read", { brandId: "8979655" }).ok, false);
  assert.equal(validateCapabilityInput("business.read", {}).ok, true);
  assert.equal(validateCapabilityInput("browser.read", { url: "https://example.com" }).ok, true);
  assert.equal(validateCapabilityInput("browser.read", { url: "https://example.com", followText: "Sobre" }).ok, true);
  assert.equal(validateCapabilityInput("browser.read", { url: "https://example.com", followText: "x".repeat(121) }).ok, false);
  assert.equal(validateCapabilityInput("browser.read", { url: "https://example.com", followText: "" }).ok, false);
  assert.equal(validateCapabilityInput("browser.read", { url: "file:///etc/passwd" }).ok, false);
  assert.equal(validateCapabilityInput("learning.read", {}).ok, true);
  assert.equal(validateCapabilityInput("learning.read", { owner: "other" }).ok, false);
  assert.equal(validateCapabilityInput("business.read", { owner: "other" }).ok, false);
  assert.equal(validateCapabilityInput("todoist.read", { limit: 10, projectId: "arbitrary" }).ok, false);
});

test("dispatcher invokes only the registered handler with validated input", async () => {
  let called = false;
  const result = await dispatchReadOnlyCapability(
    "agents.list",
    {},
    { "agents.list": async (input, context) => {
      called = true;
      assert.deepEqual(input, {});
      assert.equal(context.ownerId, null);
      return "catalogue";
    } },
    { ownerId: null, requestId: "test-run" }
  );
  assert.equal(called, true);
  assert.equal(result, "catalogue");
});

test("dispatcher fails closed for unknown IDs, invalid input and missing handlers", async () => {
  const context = { ownerId: null, requestId: null };
  await assert.rejects(() => dispatchReadOnlyCapability("unknown.action", {}, {}, context), /not registered/i);
  await assert.rejects(() => dispatchReadOnlyCapability("agents.list", { url: "https://example.com" }, { "agents.list": async () => "bad" }, context), /does not accept input/i);
  await assert.rejects(() => dispatchReadOnlyCapability("agents.list", {}, {}, context), /No server handler/i);
});

test("every registered read-only capability can dispatch only through its matching handler", async () => {
  const cases = [
    ["model.chat", { message: "hello" }],
    ["research.search", { query: "solar energy" }],
    ["calendar.read", { windowDays: 7 }],
    ["todoist.read", { limit: 30, dueDate: "2026-12-24" }],
    ["metricool.read", { windowDays: 30 }],
    ["business.read", {}],
    ["learning.read", {}],
    ["agents.list", {}],
    ["system.status", {}],
    ["help.show", {}],
    ["home.read", {}],
    ["browser.read", { url: "https://example.com" }],
  ];
  for (const [capabilityId, input] of cases) {
    let called = false;
    const handlers = {
      [capabilityId]: async () => {
        called = true;
        return capabilityId;
      },
    };
    const result = await dispatchReadOnlyCapability(
      capabilityId,
      input,
      handlers,
      { ownerId: null, requestId: "coverage-test" }
    );
    assert.equal(called, true);
    assert.equal(result, capabilityId);
  }
});

test("dispatcher aborts a capability when its deadline expires", async () => {
  const handlers = {
    "agents.list": async (_input, context) => new Promise((resolve) => {
      context.signal?.addEventListener("abort", () => resolve("aborted"), { once: true });
    }),
  };
  const keepAlive = setTimeout(() => {}, 50);
  try {
    await assert.rejects(
      () => dispatchReadOnlyCapability(
        "agents.list",
        {},
        handlers,
        { ownerId: null, requestId: "timeout-test" },
        { timeoutMs: 5 }
      ),
      /Capability timed out/i
    );
  } finally {
    clearTimeout(keepAlive);
  }
});

test("dispatcher respects caller cancellation and rejects invalid timeout bounds", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => dispatchReadOnlyCapability(
      "agents.list",
      {},
      { "agents.list": async (_input, context) => {
        assert.equal(context.signal?.aborted, true);
        return "never";
      } },
      { ownerId: null, requestId: "cancel-test", signal: controller.signal }
    ),
    /Capability aborted/i
  );
  await assert.rejects(
    () => dispatchReadOnlyCapability("agents.list", {}, { "agents.list": async () => "ok" }, { ownerId: null, requestId: null }, { timeoutMs: 0 }),
    /Invalid capability timeout/i
  );
});
