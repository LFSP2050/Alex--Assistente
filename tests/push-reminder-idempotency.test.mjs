import test from "node:test";
import assert from "node:assert/strict";
import { reservePushReminderWithStore } from "../lib/push-reminder-idempotency.ts";

function createOnlyStore() {
  const values = new Map();
  return {
    values,
    async put(path, body, options) {
      assert.equal(options.allowOverwrite, false);
      if (values.has(path)) {
        const error = new Error("already exists");
        error.statusCode = 409;
        throw error;
      }
      values.set(path, body);
    },
  };
}

test("a reminder can be claimed only once", async () => {
  const store = createOnlyStore();
  assert.equal(await reservePushReminderWithStore("calendar:event-1:2030-01-01:60", store.put.bind(store)), true);
  assert.equal(await reservePushReminderWithStore("calendar:event-1:2030-01-01:60", store.put.bind(store)), false);
  assert.equal(store.values.size, 1);
});

test("concurrent claims produce exactly one winner", async () => {
  const store = createOnlyStore();
  const claim = () => reservePushReminderWithStore("todoist:task-1:2030-01-01:30", store.put.bind(store));
  const results = await Promise.all([claim(), claim(), claim(), claim()]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(store.values.size, 1);
});

test("different reminder keys are isolated and paths do not expose source identifiers", async () => {
  const store = createOnlyStore();
  await reservePushReminderWithStore("calendar:private-event-id:2030-01-01:60", store.put.bind(store));
  await reservePushReminderWithStore("todoist:private-task-id:2030-01-01:30", store.put.bind(store));
  const paths = [...store.values.keys()];
  assert.equal(paths.length, 2);
  assert.ok(paths.every((path) => !path.includes("private-")));
});

test("storage failures fail closed", async () => {
  await assert.rejects(
    reservePushReminderWithStore("calendar:event-2:2030-01-01:60", async () => {
      throw new Error("blob unavailable");
    }),
    /blob unavailable/,
  );
});

test("invalid reminder keys are rejected", async () => {
  await assert.rejects(
    reservePushReminderWithStore("", async () => {}),
    /Chave de lembrete inválida/,
  );
});
