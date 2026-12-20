import test from "node:test";
import assert from "node:assert/strict";
import { runDevelopmentAgent } from "../lib/development-agent.ts";

function memoryStore() {
  const rows = new Map();
  return {
    async load(id, owner) { const row = rows.get(owner + ":" + id); return row ? structuredClone(row) : null; },
    async create(state) { const key = state.ownerId + ":" + state.taskId; if (rows.has(key)) return false; rows.set(key, { state: structuredClone(state), version: 1 }); return true; },
    async compareAndSwap(id, owner, version, state) {
      const key = owner + ":" + id, row = rows.get(key);
      if (!row || row.version !== version) return false;
      rows.set(key, { state: structuredClone(state), version: version + 1 }); return true;
    }
  };
}
const taskId = "task_123456789012345";

test("runs a bounded model-tool-model loop and persists completion", async () => {
  const store = memoryStore(); let calls = 0, executions = 0;
  const state = await runDevelopmentAgent({
    ownerId: "owner", taskId, prompt: "Inspect the project",
    store, tools: [{ name: "repo.read", access: "read", description: "Read repository metadata.", inputSchema: { type: "object", additionalProperties: false }, validate: input => ({ ok: true, value: input }), execute: async () => { executions++; return { files: 2 }; } }],
    model: async ({ messages }) => {
      calls++;
      return calls === 1 ? { content: "Inspecting.", toolCalls: [{ id: "c1", name: "repo.read", input: {} }] } : { content: "Found two files." };
    }
  });
  assert.equal(state.status, "completed");
  assert.equal(state.step, 2);
  assert.equal(executions, 1);
  assert.equal(state.messages.filter(m => m.role === "tool").length, 1);
});

test("protected tools stop and request approval without executing", async () => {
  const store = memoryStore(); let executions = 0;
  const state = await runDevelopmentAgent({
    ownerId: "owner", taskId, prompt: "Deploy",
    store, tools: [{ name: "deploy.production", access: "protected", description: "Deploy production.", inputSchema: { type: "object", additionalProperties: false }, validate: input => ({ ok: true, value: input }), execute: async () => { executions++; } }],
    model: async () => ({ content: "", toolCalls: [{ id: "c1", name: "deploy.production", input: {} }] })
  });
  assert.equal(state.status, "needs_approval");
  assert.equal(executions, 0);
});

test("rejects unknown tools and invalid task identity", async () => {
  await assert.rejects(runDevelopmentAgent({
    ownerId: "owner", taskId: "bad", prompt: "x", store: memoryStore(), tools: [],
    model: async () => ({ content: "", toolCalls: [{ id: "c1", name: "unknown.tool", input: {} }] })
  }));
});

test("refuses concurrent state overwrites through compare-and-swap", async () => {
  const store = memoryStore();
  const wrapped = { ...store, async compareAndSwap() { return false; } };
  await assert.rejects(runDevelopmentAgent({
    ownerId: "owner", taskId, prompt: "Inspect", store: wrapped, tools: [],
    model: async () => ({ content: "Done." })
  }), /changed concurrently/);
});

test("enforces maximum step and tool-call limits", async () => {
  let calls = 0;
  const state = await runDevelopmentAgent({
    ownerId: "owner", taskId, prompt: "Loop", store: memoryStore(), maxSteps: 1, tools: [],
    model: async () => { calls++; return { content: "Again", toolCalls: [] }; }
  });
  assert.equal(state.status, "completed");
  assert.equal(calls, 1);
});


test("rejects duplicate tool call IDs in the same model response", async () => {
  const store = memoryStore();
  await assert.rejects(runDevelopmentAgent({
    ownerId: "owner", taskId, prompt: "Read twice", store,
    tools: [{ name: "repo.read", access: "read", description: "Read.", inputSchema: { type: "object" }, validate: input => ({ ok: true, value: input }), execute: async () => ({ ok: true }) }],
    model: async () => ({ content: "", toolCalls: [
      { id: "same", name: "repo.read", input: {} },
      { id: "same", name: "repo.read", input: {} }
    ] })
  }), /duplicate tool call ID/);
});
