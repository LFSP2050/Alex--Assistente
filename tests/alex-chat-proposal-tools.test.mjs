import test from "node:test";
import assert from "node:assert/strict";
import { configureD1PrivateStore } from "../lib/d1-runtime.ts";
import { createAlexChatProposalTools } from "../lib/alex-chat-proposal-tools.ts";
import { listPendingActionProposals } from "../lib/action-proposals.ts";

process.env.AUTH_SECRET = "test-only-secret-with-at-least-thirty-two-characters";

function memoryD1() {
  const records = new Map();
  return {
    async createOnly(key, value) {
      if (records.has(key)) return false;
      records.set(key, { key, value, version: 1 });
      return true;
    },
    async listPrefix(prefix) {
      return [...records.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, item]) => ({ key, value: item.value, version: item.version }));
    },
    async read(key) {
      const item = records.get(key);
      return item ? { value: item.value, version: item.version } : null;
    },
    async compareAndSwap(key, version, value) {
      const item = records.get(key);
      if (!item || item.version !== version) return false;
      records.set(key, { key, value, version: version + 1 });
      return true;
    },
    async delete(key) { records.delete(key); }
  };
}

test("chat Todoist tool prepares an owner-bound proposal and never writes to Todoist", async () => {
  configureD1PrivateStore(memoryD1());
  const tools = createAlexChatProposalTools("owner@example.test");
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, "todoist.prepare_create");

  const valid = tools[0].validate({ content: "Comprar leite", dueString: "amanhã", priority: "p2" });
  assert.equal(valid.ok, true);
  const result = await tools[0].execute(valid.value, { signal: AbortSignal.timeout(1000) });

  assert.equal(result.approvalRequired, true);
  assert.equal(result.action, "todoist.create");
  const pending = await listPendingActionProposals("owner@example.test");
  assert.equal(pending.length, 1);
  assert.equal(pending[0].action, "todoist.create");
  assert.deepEqual(pending[0].payload, { content: "Comprar leite", dueString: "amanhã", priority: "p2" });
  assert.equal(typeof pending[0].token, "string");
});

test("chat Todoist proposal tool rejects invalid or overbroad input", async () => {
  const [tool] = createAlexChatProposalTools("owner@example.test");
  assert.equal(tool.validate({ content: "" }).ok, false);
  assert.equal(tool.validate({ content: "Tarefa", priority: "p9" }).ok, false);
  assert.equal(tool.validate({ content: "Tarefa", unexpected: true }).ok, false);
  assert.deepEqual(createAlexChatProposalTools(""), []);
});

test("chat route and JARVIS surface proposals through explicit confirmation UI", async () => {
  const { readFile } = await import("node:fs/promises");
  const route = await readFile(new URL("../app/api/chat/route.ts", import.meta.url), "utf8");
  const page = await readFile(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(route, /createAlexChatProposalTools/);
  assert.match(route, /pendingActions:/);
  assert.match(route, /pendingProposalIdsBefore/);
  assert.match(page, /data\.pendingActions/);
  assert.match(page, /pendingTodoist:/);
  assert.match(page, /confirmTodoistTask\(index\)/);
});
