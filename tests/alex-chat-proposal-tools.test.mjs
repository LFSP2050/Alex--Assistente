import test from "node:test";
import assert from "node:assert/strict";
import { configureD1PrivateStore } from "../lib/d1-runtime.ts";
import { createAlexChatProposalTools } from "../lib/alex-chat-proposal-tools.ts";
import { listPendingActionProposals } from "../lib/action-proposals.ts";

process.env.AUTH_SECRET = "test-only-secret-with-at-least-thirty-two-characters";

function memoryD1() {
  const records = new Map();
  return {
    prepare(query) {
      let values = [];
      const statement = {
        bind(...input) { values = input; return statement; },
        async first() {
          if (!query.includes("FROM alex_private_records") || !query.includes("record_key = ?1")) {
            throw new Error("Unsupported D1 first() query in test: " + query);
          }
          const item = records.get(values[0]);
          return item ? {
            record_key: item.key,
            record_value: item.value,
            version: item.version,
            updated_at: item.updatedAt
          } : null;
        },
        async all() {
          if (!query.includes("FROM alex_private_records") || !query.includes("substr(record_key, 1, length(?1)) = ?1")) {
            throw new Error("Unsupported D1 all() query in test: " + query);
          }
          const prefix = values[0];
          const afterKey = values.length === 3 ? values[1] : null;
          const limit = values.length === 3 ? values[2] : values[1];
          const descending = query.includes("ORDER BY record_key DESC");
          const rows = [...records.values()]
            .filter(item => item.key.startsWith(prefix) && (!afterKey || (descending ? item.key < afterKey : item.key > afterKey)))
            .sort((a, b) => descending ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key))
            .slice(0, limit)
            .map(item => ({
              record_key: item.key,
              record_value: item.value,
              version: item.version,
              updated_at: item.updatedAt
            }));
          return { results: rows };
        },
        async run() {
          if (query.startsWith("INSERT OR IGNORE INTO alex_private_records")) {
            const [key, value, updatedAt] = values;
            if (records.has(key)) return { meta: { changes: 0 } };
            records.set(key, { key, value, version: 1, updatedAt });
            return { meta: { changes: 1 } };
          }
          if (query.startsWith("UPDATE alex_private_records SET")) {
            const [value, updatedAt, key, version] = values;
            const item = records.get(key);
            if (!item || item.version !== version) return { meta: { changes: 0 } };
            records.set(key, { key, value, version: version + 1, updatedAt });
            return { meta: { changes: 1 } };
          }
          if (query.startsWith("DELETE FROM alex_private_records")) {
            const [key, version] = values;
            const item = records.get(key);
            if (!item || (version !== undefined && item.version !== version)) return { meta: { changes: 0 } };
            records.delete(key);
            return { meta: { changes: 1 } };
          }
          throw new Error("Unsupported D1 run() query in test: " + query);
        }
      };
      return statement;
    }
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
