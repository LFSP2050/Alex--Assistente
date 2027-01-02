
test("the durable execution loop accepts a validated domain-neutral assistant policy", async () => {
  const policy = "És o ALEX, assistente geral. Usa apenas ferramentas registadas e respeita aprovações.";
  let receivedSystem = "";
  const state = await runDevelopmentAgent({
    ownerId: "owner",
    taskId: "general_agent_policy_123",
    prompt: "Resume a minha agenda e tarefas.",
    systemPrompt: policy,
    store: memoryStore(),
    tools: [],
    model: async ({ system }) => { receivedSystem = system; return { content: "Concluído." }; }
  });
  assert.equal(receivedSystem, policy);
  assert.equal(state.status, "completed");
  await assert.rejects(runDevelopmentAgent({
    ownerId: "owner", taskId: "invalid_agent_policy_123", prompt: "Executa",
    systemPrompt: " ", store: memoryStore(), tools: [], model: async () => ({ content: "x" })
  }), /Invalid development task identity or prompt/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { runDevelopmentAgent } from "../lib/development-agent.ts";
import { deriveDevelopmentOwnerKey } from "../lib/development-task-store.ts";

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

test("durable execution checkpoints each model call and each tool execution separately", async () => {
  const store = memoryStore();
  const checkpoints = [];
  let modelCalls = 0;
  let toolCalls = 0;
  const state = await runDevelopmentAgent({
    ownerId: "opaque-owner-key",
    taskId: "durable_task_123456789",
    prompt: "Inspect safely",
    store,
    tools: [{
      name: "repo.read",
      access: "read",
      description: "Read a file.",
      inputSchema: { type: "object", additionalProperties: false },
      validate: input => ({ ok: true, value: input }),
      execute: async () => { toolCalls++; return { ok: true }; }
    }],
    model: async () => {
      modelCalls++;
      return modelCalls === 1
        ? { content: "Reading.", toolCalls: [{ id: "read1", name: "repo.read", input: {} }] }
        : { content: "Finished." };
    },
    durableStep: {
      async do(name, callback) {
        checkpoints.push(name);
        return callback();
      }
    }
  });
  assert.equal(state.status, "completed");
  assert.deepEqual(checkpoints, [
    "development-model-1",
    "development-tool-1-read1",
    "development-model-2"
  ]);
  assert.equal(modelCalls, 2);
  assert.equal(toolCalls, 1);
});

test("opaque workflow owner keys are stable, secret-bound and do not reveal the source identity", async () => {
  const secret = "local-test-secret-with-at-least-32-bytes-long";
  const first = await deriveDevelopmentOwnerKey(secret, "google-subject-123");
  const repeat = await deriveDevelopmentOwnerKey(secret, "google-subject-123");
  const otherOwner = await deriveDevelopmentOwnerKey(secret, "google-subject-456");
  const otherSecret = await deriveDevelopmentOwnerKey("another-local-secret-with-at-least-32-bytes", "google-subject-123");
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(first, repeat);
  assert.notEqual(first, "google-subject-123");
  assert.notEqual(first, otherOwner);
  assert.notEqual(first, otherSecret);
  await assert.rejects(deriveDevelopmentOwnerKey("short", "google-subject-123"));
});


test("executes a protected tool only after an exact owner approval on resume", async () => {
  const store = memoryStore();
  let executions = 0;
  const protectedTool = {
    name: "account.send",
    access: "protected",
    description: "Send an external action.",
    inputSchema: { type: "object", additionalProperties: false },
    validate: input => ({ ok: true, value: input }),
    execute: async input => { executions++; return { sent: true, input }; }
  };
  const initial = await runDevelopmentAgent({
    ownerId: "owner", taskId: "approval_task_123456789", prompt: "Send this",
    store, tools: [protectedTool],
    model: async () => ({ content: "Approval required.", toolCalls: [{ id: "send1", name: "account.send", input: { recipient: "test" } }] })
  });
  assert.equal(initial.status, "needs_approval");
  assert.equal(initial.pendingApproval.callId, "send1");
  assert.equal(executions, 0);

  await assert.rejects(runDevelopmentAgent({
    ownerId: "owner", taskId: "approval_task_123456789", prompt: "Continue",
    store, tools: [protectedTool],
    approvedToolCall: { callId: "send1", tool: "account.send", input: { recipient: "other" } },
    model: async () => ({ content: "Completed." })
  }), /does not match the pending operation/);
  assert.equal(executions, 0);

  await assert.rejects(runDevelopmentAgent({
    ownerId: "owner", taskId: "approval_task_123456789", prompt: "Continue",
    store, tools: [protectedTool],
    approvedToolCall: { callId: "send1", tool: "account.send", input: { recipient: "test" } },
    model: async () => ({ content: "Must not run." })
  }), /approval is missing or does not match/);
  assert.equal(executions, 0);

  const pendingState = await store.load("approval_task_123456789", "owner");
  assert.ok(pendingState);
  assert.equal(await store.compareAndSwap("approval_task_123456789", "owner", pendingState.version, {
    ...pendingState.state, approvedCallId: "send1"
  }), true);

  const resumed = await runDevelopmentAgent({
    ownerId: "owner", taskId: "approval_task_123456789", prompt: "Continue",
    store, tools: [protectedTool],
    approvedToolCall: { callId: "send1", tool: "account.send", input: { recipient: "test" } },
    model: async () => ({ content: "Completed after approval." })
  });
  assert.equal(resumed.status, "completed");
  assert.equal(executions, 1);
  assert.equal(resumed.messages.filter(message => message.role === "tool" && message.name === "account.send").length, 1);
});

test("does not resume a protected task without explicit approval", async () => {
  const store = memoryStore();
  const tool = {
    name: "account.send", access: "protected", description: "Send.",
    inputSchema: { type: "object" }, validate: input => ({ ok: true, value: input }),
    execute: async () => { throw new Error("must not execute"); }
  };
  await runDevelopmentAgent({
    ownerId: "owner", taskId: "approval_required_123456", prompt: "Send",
    store, tools: [tool],
    model: async () => ({ content: "", toolCalls: [{ id: "c1", name: "account.send", input: {} }] })
  });
  await assert.rejects(runDevelopmentAgent({
    ownerId: "owner", taskId: "approval_required_123456", prompt: "Continue",
    store, tools: [tool], model: async () => ({ content: "No." })
  }), /approval is missing/);
});

test("durable workflow gives each model and tool checkpoint its own timeout signal", async () => {
  const signals = [];
  let modelCalls = 0;
  const state = await runDevelopmentAgent({
    ownerId: "owner",
    taskId: "per_step_signal_task_12345",
    prompt: "Inspect",
    store: memoryStore(),
    tools: [{
      name: "repo.read",
      access: "read",
      description: "Read a file.",
      inputSchema: { type: "object", additionalProperties: false },
      validate: input => ({ ok: true, value: input }),
      execute: async (_input, context) => { signals.push(context.signal); return { ok: true }; }
    }],
    model: async ({ signal }) => {
      signals.push(signal);
      modelCalls++;
      return modelCalls === 1
        ? { content: "Reading.", toolCalls: [{ id: "read1", name: "repo.read", input: {} }] }
        : { content: "Complete." };
    },
    durableStep: { do: async (_name, callback) => callback() }
  });
  assert.equal(state.status, "completed");
  assert.equal(signals.length, 3);
  assert.ok(signals.every(signal => signal instanceof AbortSignal));
  assert.equal(new Set(signals).size, 3);
});


test("replays a completed durable tool checkpoint without repeating its external side effect", async () => {
  const store = memoryStore();
  const checkpointResults = new Map();
  let modelCalls = 0;
  let externalExecutions = 0;
  let simulateLostDelivery = true;

  const durableStep = {
    async do(name, callback) {
      if (checkpointResults.has(name)) return structuredClone(checkpointResults.get(name));
      const result = await callback();
      checkpointResults.set(name, structuredClone(result));
      // Simulate the Workflow process losing the response after the checkpoint
      // has durably recorded a successful external tool result, before D1 CAS.
      if (name === "development-tool-1-read1" && simulateLostDelivery) {
        simulateLostDelivery = false;
        throw new Error("simulated interruption after durable checkpoint");
      }
      return result;
    }
  };

  const args = {
    ownerId: "opaque-owner-key",
    taskId: "checkpoint_replay_task_123",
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
    durableStep
  };

  await assert.rejects(runDevelopmentAgent(args), /simulated interruption/);
  const interrupted = await store.load(args.taskId, args.ownerId);
  assert.equal(interrupted.state.status, "failed");
  assert.equal(externalExecutions, 1);

  const resumed = await runDevelopmentAgent(args);
  assert.equal(resumed.status, "completed");
  assert.equal(resumed.result, "Finished after recovery.");
  assert.equal(externalExecutions, 1, "the checkpoint replay must not repeat the external side effect");
  assert.equal(resumed.messages.filter(message => message.role === "tool" && message.name === "repo.read").length, 1);
  assert.equal(
    resumed.messages.filter(message => message.role === "assistant" && message.toolCalls?.some(call => call.id === "read1")).length,
    1,
    "recovery must not duplicate the persisted assistant tool-call message"
  );
  assert.deepEqual([...checkpointResults.keys()], [
    "development-model-1",
    "development-tool-1-read1",
    "development-model-2"
  ]);
});


test("development tasks can exceed the former eight-step ceiling without losing checkpoints", async () => {
  const store = memoryStore();
  let modelCalls = 0;
  let toolExecutions = 0;
  const checkpoints = [];
  const state = await runDevelopmentAgent({
    ownerId: "owner",
    taskId: "extended_step_budget_12345",
    prompt: "Inspect and validate a multi-part change.",
    store,
    tools: [{
      name: "repo.read",
      access: "read",
      description: "Read a bounded repository resource.",
      inputSchema: { type: "object", additionalProperties: false },
      validate: input => ({ ok: true, value: input }),
      execute: async () => ({ ok: true, sequence: ++toolExecutions })
    }],
    model: async () => {
      modelCalls++;
      return modelCalls <= 12
        ? { content: "Continue the inspection.", toolCalls: [{ id: "read" + modelCalls, name: "repo.read", input: {} }] }
        : { content: "Inspection and validation completed." };
    },
    durableStep: {
      async do(name, callback) {
        checkpoints.push(name);
        return callback();
      }
    }
  });
  assert.equal(state.status, "completed");
  assert.equal(state.step, 13);
  assert.equal(modelCalls, 13);
  assert.equal(toolExecutions, 12);
  assert.equal(state.messages.filter(message => message.role === "tool").length, 12);
  assert.ok(checkpoints.includes("development-model-9"));
  assert.ok(checkpoints.includes("development-tool-9-read9"));
});

test("resumes a failed durable task with a fresh step budget without replaying completed external tools", async () => {
  const store = memoryStore();
  const id = "resume_task_1234567890";
  let toolExecutions = 0;
  let modelExecutions = 0;
  const checkpoints = [];
  const initial = {
    schemaVersion: 1, taskId: id, ownerId: "owner", workflowMode: "assistant",
    status: "failed", step: 1,
    messages: [
      { role: "user", content: "Executa uma tarefa de teste." },
      { role: "assistant", content: "Vou criar a tarefa.", toolCalls: [{ id: "create1", name: "todoist.create", input: { content: "Teste" } }] },
      { role: "tool", toolCallId: "create1", name: "todoist.create", content: JSON.stringify({ created: true }) }
    ],
    result: "Limite de passos atingido; a tarefa precisa de ser retomada ou dividida.",
    updatedAt: new Date().toISOString()
  };
  assert.equal(await store.create(initial), true);
  const state = await runDevelopmentAgent({
    ownerId: "owner", taskId: id, prompt: "Continua e apresenta o resultado.",
    store, maxSteps: 1,
    tools: [{
      name: "todoist.create", access: "protected", description: "Cria uma tarefa com aprovação.",
      inputSchema: { type: "object" }, validate: input => ({ ok: true, value: input }),
      execute: async () => { toolExecutions++; return { created: true }; }
    }],
    model: async ({ messages }) => {
      modelExecutions++;
      assert.ok(messages.some(message => message.role === "tool" && message.toolCallId === "create1"));
      return { content: "A tarefa de teste já tinha sido criada. Execução retomada e concluída." };
    },
    durableStep: { async do(name, callback) { checkpoints.push(name); return callback(); } }
  });
  assert.equal(state.status, "completed");
  assert.equal(state.step, 2);
  assert.equal(modelExecutions, 1);
  assert.equal(toolExecutions, 0);
  assert.deepEqual(checkpoints, ["development-model-2"], "resume must use the next monotonic checkpoint and must not replay the completed tool");
});
