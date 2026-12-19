import test from "node:test";
import assert from "node:assert/strict";
import {
  issueActionConfirmation,
  consumeActionConfirmationWithStore,
} from "../lib/action-confirmation.ts";

process.env.AUTH_SECRET = "test-only-secret-with-at-least-thirty-two-characters";

function memoryCreateOnly() {
  const values = new Map();
  return {
    values,
    async put(path, value) {
      if (values.has(path)) throw new Error("already exists");
      values.set(path, value);
    },
  };
}

test("confirmation is bound to the owner, action and exact payload", async () => {
  const payload = { summary: "Consulta", start: "2026-12-17T10:00:00Z", end: "2026-12-17T10:30:00Z" };
  const token = issueActionConfirmation("calendar.create", payload, "owner-1");
  const store = memoryCreateOnly();

  assert.equal(await consumeActionConfirmationWithStore(token, "calendar.create", payload, "owner-2", store.put), false);
  assert.equal(await consumeActionConfirmationWithStore(token, "calendar.delete", payload, "owner-1", store.put), false);
  assert.equal(await consumeActionConfirmationWithStore(token, "calendar.create", { ...payload, summary: "Outro" }, "owner-1", store.put), false);
  assert.equal(store.values.size, 0);
});

test("valid confirmation is consumed once and replay is rejected by create-only storage", async () => {
  const payload = { content: "Comprar leite", dueString: "tomorrow" };
  const token = issueActionConfirmation("todoist.create", payload, "owner@example.test");
  const store = memoryCreateOnly();

  assert.equal(await consumeActionConfirmationWithStore(token, "todoist.create", payload, "owner@example.test", store.put), true);
  await assert.rejects(
    consumeActionConfirmationWithStore(token, "todoist.create", payload, "owner@example.test", store.put),
    /already exists/,
  );
  assert.equal(store.values.size, 1);
});

test("tampered, malformed and expired confirmations are rejected", async () => {
  const payload = { taskId: "event-123", status: "completed" };
  const token = issueActionConfirmation("task.complete", payload, "owner-1");
  const store = memoryCreateOnly();

  assert.equal(await consumeActionConfirmationWithStore(token + "x", "task.complete", payload, "owner-1", store.put), false);
  assert.equal(await consumeActionConfirmationWithStore("not-a-token", "task.complete", payload, "owner-1", store.put), false);

  const originalNow = Date.now;
  try {
    Date.now = () => originalNow() + 6 * 60 * 1000;
    assert.equal(await consumeActionConfirmationWithStore(token, "task.complete", payload, "owner-1", store.put), false);
  } finally {
    Date.now = originalNow;
  }
  assert.equal(store.values.size, 0);
});

test("storage failure propagates so callers can fail closed", async () => {
  const payload = { eventId: "event-456" };
  const token = issueActionConfirmation("calendar.delete", payload, "owner-1");
  await assert.rejects(
    consumeActionConfirmationWithStore(token, "calendar.delete", payload, "owner-1", async () => {
      throw new Error("blob unavailable");
    }),
    /blob unavailable/,
  );
});


test("concurrent attempts with the same confirmation allow exactly one consumer", async () => {
  const payload = { content: "Tarefa concorrente" };
  const token = issueActionConfirmation("todoist.create", payload, "owner@example.test");
  const store = memoryCreateOnly();

  const results = await Promise.allSettled([
    consumeActionConfirmationWithStore(token, "todoist.create", payload, "owner@example.test", store.put),
    consumeActionConfirmationWithStore(token, "todoist.create", payload, "owner@example.test", store.put),
  ]);

  const accepted = results.filter(result => result.status === "fulfilled" && result.value === true);
  const rejected = results.filter(result => result.status === "rejected");
  assert.equal(accepted.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(store.values.size, 1);
});


test("Todoist completion confirmation is bound to the exact task and consumed once", async () => {
  const payload = { taskId: "task-123", content: "Comprar leite" };
  const token = issueActionConfirmation("todoist.complete", payload, "owner@example.test");
  const store = memoryCreateOnly();
  assert.equal(await consumeActionConfirmationWithStore(
    token, "todoist.complete", payload, "owner@example.test", store.put,
  ), true);
  assert.equal(await consumeActionConfirmationWithStore(
    token, "todoist.complete", { ...payload, content: "Outra tarefa" }, "owner@example.test", store.put,
  ), false);
  assert.equal(store.values.size, 1);
});
