import test from "node:test";
import assert from "node:assert/strict";
import { restoreJarvisChatHistory, serializeJarvisChatHistory } from "../lib/jarvis-chat-history.ts";

test("round-trips the visible conversation while excluding confirmation tokens and payloads", () => {
  const serialized = serializeJarvisChatHistory([
    { role: "user", content: "Cria um evento." },
    {
      role: "assistant", content: "Confirma o evento.", agent: "Calendar",
      pendingCalendar: { token: "secret-bearer-token", payload: { summary: "Private event" }, status: "pending" }
    }
  ]);
  assert.equal(serialized.includes("secret-bearer-token"), false);
  assert.equal(serialized.includes("Private event"), false);
  const restored = restoreJarvisChatHistory(serialized);
  assert.equal(restored.length, 2);
  assert.match(restored[1].content, /confirmação expirou/);
  assert.equal("pendingCalendar" in restored[1], false);
});

test("rejects malformed or unknown-version chat storage", () => {
  assert.deepEqual(restoreJarvisChatHistory("{"), []);
  assert.deepEqual(restoreJarvisChatHistory(JSON.stringify({ version: 99, messages: [] })), []);
});

test("bounds restored history and validates message roles", () => {
  const messages = Array.from({ length: 80 }, (_, i) => ({ role: i === 0 ? "system" : "user", content: "Mensagem " + i }));
  const restored = restoreJarvisChatHistory(JSON.stringify({ version: 1, messages }));
  assert.equal(restored.length, 60);
  assert.equal(restored[0].content, "Mensagem 20");
  assert.equal(restored.every(item => item.role === "user"), true);
});

test("restores only the safe identifiers needed for an explicit protected-operation approval", () => {
  const serialized = serializeJarvisChatHistory([{
    role: "assistant",
    content: "A tarefa aguarda a tua aprovação.",
    pendingDevApproval: {
      taskId: "approval_task_123456",
      callId: "call_1",
      tool: "repo.write",
      status: "pending",
      input: { path: "secret.txt", content: "must not persist" },
      token: "must-not-persist"
    }
  }]);
  assert.equal(serialized.includes("must-not-persist"), false);
  assert.equal(serialized.includes("secret.txt"), false);
  const restored = restoreJarvisChatHistory(serialized);
  assert.deepEqual(restored[0].pendingDevApproval, {
    taskId: "approval_task_123456",
    callId: "call_1",
    tool: "repo.write",
    status: "pending"
  });
});

test("rejects malformed protected-operation approval identifiers", () => {
  const restored = restoreJarvisChatHistory(JSON.stringify({
    version: 1,
    messages: [{
      role: "assistant",
      content: "Approval",
      pendingDevApproval: {
        taskId: "bad",
        callId: "call_1",
        tool: "repo.write",
        status: "pending"
      }
    }]
  }));
  assert.equal(restored[0].pendingDevApproval, undefined);
});
