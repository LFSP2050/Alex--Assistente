import test from "node:test";
import assert from "node:assert/strict";
import { createD1DevelopmentTaskStore } from "../lib/development-task-store.ts";
import { runDevelopmentAgent } from "../lib/development-agent.ts";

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


test("recovers a checkpointed tool result from encrypted D1 state after a simulated Workflow restart", async () => {
  const db = fakeD1();
  let store = createD1DevelopmentTaskStore(db, secret);
  const checkpointResults = new Map();
  let modelCalls = 0;
  let externalExecutions = 0;
  let simulateLostDelivery = true;
  const taskId = "durable_d1_checkpoint_123";
  const ownerId = "opaque-owner-key-for-d1";
  const args = {
    ownerId,
    taskId,
    prompt: "Inspect safely",
    store,
    tools: [{
      name: "repo.read",
      access: "read",
      description: "Read a file.",
      inputSchema: { type: "object", additionalProperties: false },
      validate: input => ({ ok: true, value: input }),
      execute: async () => {
        externalExecutions++;
        return { revision: "abc123", files: 2 };
      }
    }],
    model: async () => {
      modelCalls++;
      return modelCalls === 1
        ? { content: "Reading.", toolCalls: [{ id: "read1", name: "repo.read", input: {} }] }
        : { content: "Finished after recovery." };
    },
    durableStep: {
      async do(name, callback) {
        if (checkpointResults.has(name)) return structuredClone(checkpointResults.get(name));
        const result = await callback();
        checkpointResults.set(name, structuredClone(result));
        if (name === "development-tool-1-read1" && simulateLostDelivery) {
          simulateLostDelivery = false;
          throw new Error("simulated interruption after durable checkpoint");
        }
        return result;
      }
    }
  };

  await assert.rejects(runDevelopmentAgent(args), /simulated interruption/);
  const interrupted = await store.load(taskId, ownerId);
  assert.equal(interrupted.state.status, "failed");
  assert.equal(interrupted.state.step, 1);
  assert.equal(externalExecutions, 1);

  // A new store instance represents a fresh Workflow isolate reading the same D1.
  store = createD1DevelopmentTaskStore(db, secret);
  args.store = store;
  const resumed = await runDevelopmentAgent(args);

  assert.equal(resumed.status, "completed");
  assert.equal(resumed.result, "Finished after recovery.");
  assert.equal(externalExecutions, 1, "the external tool side effect must not repeat");
  assert.equal(resumed.messages.filter(message => message.role === "tool" && message.name === "repo.read").length, 1);
  assert.equal(
    resumed.messages.filter(message => message.role === "assistant" && message.toolCalls?.some(call => call.id === "read1")).length,
    1,
    "the persisted assistant tool-call message must not be duplicated"
  );
  assert.equal(modelCalls, 2);
});
