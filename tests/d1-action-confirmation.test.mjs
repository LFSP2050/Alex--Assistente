import test from "node:test";
import assert from "node:assert/strict";
import {
  issueActionConfirmation,
  consumeActionConfirmation,
} from "../lib/action-confirmation.ts";
import { configureD1PrivateStore } from "../lib/d1-runtime.ts";

process.env.AUTH_SECRET = "test-only-secret-with-at-least-thirty-two-characters";

function memoryD1() {
  const records = new Map();
  return {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() { const row = records.get(values[0]); return row ? { ...row } : null; },
        async all() { return { results: [] }; },
        async run() {
          if (!sql.startsWith("INSERT OR IGNORE")) throw new Error("Unexpected D1 query.");
          if (records.has(values[0])) return { meta: { changes: 0 } };
          records.set(values[0], { record_key: values[0], record_value: values[1], version: 1, updated_at: values[2] });
          return { meta: { changes: 1 } };
        },
      };
      return statement;
    },
  };
}

test("Cloudflare action confirmations consume D1 nonce exactly once", async () => {
  configureD1PrivateStore(memoryD1());
  const payload = { title: "Test", start: "2026-12-18T10:00:00Z" };
  const token = issueActionConfirmation("calendar.create", payload, "owner@example.test");

  const attempts = await Promise.allSettled([
    consumeActionConfirmation(token, "calendar.create", payload, "owner@example.test"),
    consumeActionConfirmation(token, "calendar.create", payload, "owner@example.test"),
  ]);
  assert.equal(attempts.filter(result => result.status === "fulfilled" && result.value === true).length, 1);
  assert.equal(attempts.filter(result => result.status === "rejected" && /already been consumed/.test(String(result.reason))).length, 1);
});
