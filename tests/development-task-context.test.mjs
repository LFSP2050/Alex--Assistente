import test from "node:test";
import assert from "node:assert/strict";
import { buildDevelopmentTaskContext } from "../lib/development-task-context.ts";

const base = {
  schemaVersion: 1,
  taskId: "previous_task_123456",
  ownerId: "owner-a",
  workflowMode: "assistant",
  status: "completed",
  step: 2,
  messages: [
    { role: "user", content: "Organiza a minha semana." },
    { role: "assistant", content: "A agenda tem dois compromissos.", toolCalls: [{ id: "old-call", name: "calendar.read", input: {} }] },
    { role: "tool", toolCallId: "old-call", name: "calendar.read", content: "dados privados antigos" },
    { role: "assistant", content: "Plano concluído." }
  ],
  result: "Plano concluído.",
  updatedAt: "2026-12-27T00:00:00.000Z"
};

test("carries bounded user and assistant context from an owner's completed task", () => {
  const messages = buildDevelopmentTaskContext(base, "owner-a", "assistant", "Agora prepara amanhã.");
  assert.deepEqual(messages, [
    { role: "user", content: "Organiza a minha semana." },
    { role: "assistant", content: "A agenda tem dois compromissos." },
    { role: "assistant", content: "Plano concluído." },
    { role: "user", content: "Agora prepara amanhã." }
  ]);
});

test("rejects context belonging to another owner", () => {
  assert.equal(buildDevelopmentTaskContext(base, "owner-b", "assistant", "Continua."), null);
});

test("rejects a previous task from another execution mode", () => {
  assert.equal(buildDevelopmentTaskContext(base, "owner-a", "development", "Continua."), null);
});

test("does not copy tasks awaiting approval or with an unresolved approval", () => {
  assert.equal(buildDevelopmentTaskContext({ ...base, status: "needs_approval", pendingApproval: { callId: "x", tool: "calendar.create", input: {}, reason: "Confirmar" } }, "owner-a", "assistant", "Continua."), null);
  assert.equal(buildDevelopmentTaskContext({ ...base, pendingApproval: { callId: "x", tool: "calendar.create", input: {}, reason: "Confirmar" } }, "owner-a", "assistant", "Continua."), null);
});

test("rejects non-terminal tasks and invalid prompts", () => {
  assert.equal(buildDevelopmentTaskContext({ ...base, status: "running" }, "owner-a", "assistant", "Continua."), null);
  assert.equal(buildDevelopmentTaskContext(base, "owner-a", "assistant", "  "), null);
});

test("bounds carried history and strips tool payloads", () => {
  const manyMessages = Array.from({ length: 10 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: "Mensagem " + index + " " + "x".repeat(4_000), toolCalls: [{ id: "secret", name: "account.send", input: { token: "never-copy" } }] }));
  const messages = buildDevelopmentTaskContext({ ...base, messages: manyMessages }, "owner-a", "assistant", "Nova tarefa.");
  assert.ok(messages.length <= 21);
  assert.equal(messages.at(-1).content, "Nova tarefa.");
  assert.ok(messages.some(message => message.content.startsWith("Mensagem 9")));
  assert.ok(!messages.some(message => message.content.startsWith("Mensagem 0")));
  assert.ok(messages.every(message => message.role !== "tool" && !("toolCalls" in message)));
  assert.ok(messages.every(message => message.content.length <= 4000));
});


test("durable workflow endpoint owner-scopes the previous task before carrying context", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../app/api/development-agent/workflow/route.ts", import.meta.url), "utf8");
  assert.match(route, /previousTaskId\?: unknown/);
  assert.match(route, /validTaskId\(body\.previousTaskId\)/);
  assert.match(route, /store\.load\(body\.previousTaskId, owner\.ownerKey\)/);
  assert.match(route, /buildDevelopmentTaskContext\(previous\.state, owner\.ownerKey, mode, body\.prompt\.trim\(\)\)/);
  assert.match(route, /status: 404/);
  assert.match(route, /status: 409/);
});

test("JARVIS persists the last completed task and sends it as the next task's context pointer", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(page, /localStorage\.setItem\("alex-last-task-id", devTaskId\)/);
  assert.match(page, /localStorage\.getItem\("alex-last-task-id"\)/);
  assert.match(page, /previousTaskId \? \{ previousTaskId \} : \{\}/);
  assert.match(page, /alex-development-task-id/);
  assert.match(page, /alex-jarvis-chat-v1/);
});


test("JARVIS only carries the previous task when its execution mode matches the new request", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(page, /alex-last-task-mode/);
  assert.match(page, /lastTaskMode === mode/);
  assert.match(page, /localStorage\.setItem\("alex-last-task-mode", data\.workflowMode/);
});


test("JARVIS recognizes the completed task immediately before a new continuation request", async () => {
  const fs = await import("node:fs/promises");
  const page = await fs.readFile(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(page, /lastDurableAssistantIndex > latestUserIndex/);
});
