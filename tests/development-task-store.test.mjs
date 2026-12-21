import test from "node:test";
import assert from "node:assert/strict";
import { createD1DevelopmentTaskStore } from "../lib/development-task-store.ts";

function fakeD1() {
  const rows = new Map();
  return {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() {
          if (!sql.startsWith("SELECT")) throw new Error("Unexpected query");
          const [owner, task, now] = values;
          const row = rows.get(owner + ":" + task);
          return row && row.expires_at > now ? structuredClone(row) : null;
        },
        async run() {
          if (sql.startsWith("INSERT OR IGNORE")) {
            const [owner, task, ciphertext, expires, updated] = values;
            const key = owner + ":" + task;
            if (rows.has(key)) return { meta: { changes: 0 } };
            rows.set(key, { owner_hash: owner, task_id: task, ciphertext, version: 1, expires_at: expires, updated_at: updated });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE")) {
            const [ciphertext, expires, updated, owner, task, version] = values;
            const key = owner + ":" + task, row = rows.get(key);
            if (!row || row.version !== version || row.expires_at <= updated) return { meta: { changes: 0 } };
            rows.set(key, { ...row, ciphertext, expires_at: expires, updated_at: updated, version: version + 1 });
            return { meta: { changes: 1 } };
          }
          throw new Error("Unexpected query");
        }
      };
      return statement;
    },
    rows
  };
}
const state = {
  schemaVersion: 1, taskId: "task_123456789012345", ownerId: "user@example.test",
  status: "running", step: 0, messages: [{ role: "user", content: "Inspect code" }],
  updatedAt: new Date().toISOString()
};
const secret = "0123456789abcdef0123456789abcdef";

test("encrypts task state at rest and supports owner-scoped CAS", async () => {
  const db = fakeD1();
  const store = createD1DevelopmentTaskStore(db, secret);
  assert.equal(await store.create(state), true);
  assert.equal(await store.create(state), false);
  const stored = [...db.rows.values()][0];
  assert.equal(stored.ciphertext.includes("Inspect code"), false);
  assert.equal(stored.ciphertext.includes("user@example.test"), false);
  const loaded = await store.load(state.taskId, state.ownerId);
  assert.equal(loaded.version, 1);
  assert.deepEqual(loaded.state.messages, state.messages);
  assert.equal(await store.load(state.taskId, "another-user"), null);
  const next = { ...loaded.state, step: 1 };
  assert.equal(await store.compareAndSwap(state.taskId, state.ownerId, 1, next), true);
  assert.equal(await store.compareAndSwap(state.taskId, state.ownerId, 1, next), false);
  assert.equal((await store.load(state.taskId, state.ownerId)).version, 2);
});

test("rejects short encryption secrets and invalid task identity", async () => {
  assert.throws(() => createD1DevelopmentTaskStore(fakeD1(), "short"), /pelo menos 32 bytes/);
  const store = createD1DevelopmentTaskStore(fakeD1(), secret);
  await assert.rejects(store.load("bad", state.ownerId), /Identidade da tarefa inválida/);
});
