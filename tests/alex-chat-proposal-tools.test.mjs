import test from "node:test";
import assert from "node:assert/strict";
import { configureD1PrivateStore } from "../lib/d1-runtime.ts";
import { createAlexChatProposalTools } from "../lib/alex-chat-proposal-tools.ts";
import { listPendingActionProposals } from "../lib/action-proposals.ts";

process.env.AUTH_SECRET = "test-only-secret-with-at-least-thirty-two-characters";

function memoryD1() {
  const records = new Map();
  return {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() {
          const item = records.get(values[0]);
          return item ? { record_key: values[0], record_value: item.value, version: item.version, updated_at: item.updatedAt } : null;
        },
        async all() {
          const prefix = values[0];
          const results = [...records.entries()]
            .filter(([key]) => key.startsWith(prefix))
            .map(([record_key, item]) => ({ record_key, record_value: item.value, version: item.version, updated_at: item.updatedAt }));
          return { results };
        },
        async run() {
          if (sql.startsWith("INSERT OR IGNORE")) {
            if (records.has(values[0])) return { meta: { changes: 0 } };
            records.set(values[0], { value: values[1], version: 1, updatedAt: values[2] });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE alex_private_records")) {
            const item = records.get(values[2]);
            if (!item || item.version !== values[3]) return { meta: { changes: 0 } };
            records.set(values[2], { value: values[0], version: item.version + 1, updatedAt: values[1] });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM alex_private_records")) {
            const existed = records.delete(values[0]);
            return { meta: { changes: existed ? 1 : 0 } };
          }
          throw new Error("Unexpected D1 query: " + sql);
        }
      };
      return statement;
    }
  };
}

test("chat Todoist tool prepares an owner-bound proposal and never writes to Todoist", async () => {
  configureD1PrivateStore(memoryD1());
  const tools = createAlexChatProposalTools("owner@example.test");
  assert.equal(tools.length, 3);
  const createTool = tools.find(item => item.name === "todoist.prepare_create");
  assert.ok(createTool);

  const valid = createTool.validate({ content: "Comprar leite", dueString: "amanhã", priority: "p2" });
  assert.equal(valid.ok, true);
  const result = await createTool.execute(valid.value, { signal: AbortSignal.timeout(1000) });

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


test("chat Calendar tool prepares a Google-owner proposal without creating an event", async () => {
  configureD1PrivateStore(memoryD1());
  const tools = createAlexChatProposalTools("", "google-owner-123");
  assert.equal(tools.length, 3);
  const createTool = tools.find(item => item.name === "calendar.prepare_create");
  assert.ok(createTool);
  const valid = createTool.validate({
    summary: "Consulta",
    start: "2027-01-03T10:00:00+00:00",
    end: "2027-01-03T10:30:00+00:00"
  });
  assert.equal(valid.ok, true);
  const result = await createTool.execute(valid.value, { signal: AbortSignal.timeout(1000) });
  assert.equal(result.approvalRequired, true);
  assert.equal(result.action, "calendar.create");
  const pending = await listPendingActionProposals("google-owner-123");
  assert.equal(pending.length, 1);
  assert.equal(pending[0].action, "calendar.create");
  assert.deepEqual(pending[0].payload, {
    summary: "Consulta",
    start: "2027-01-03T10:00:00+00:00",
    end: "2027-01-03T10:30:00+00:00"
  });
  assert.equal(typeof pending[0].token, "string");
});

test("chat Calendar proposal rejects missing, malformed and reversed dates", async () => {
  const [tool] = createAlexChatProposalTools("", "google-owner-123");
  assert.equal(tool.validate({ summary: "Consulta", start: "amanhã", end: "depois" }).ok, false);
  assert.equal(tool.validate({ summary: "Consulta", start: "2027-01-03T11:00:00+00:00", end: "2027-01-03T10:00:00+00:00" }).ok, false);
  assert.equal(tool.validate({ summary: "Consulta", start: "2027-01-03T10:00:00+00:00", end: "2027-01-03T11:00:00+00:00", unexpected: true }).ok, false);
  assert.deepEqual(createAlexChatProposalTools("", ""), []);
});

test("chat route and JARVIS surface proposals through explicit confirmation UI", async () => {
  const { readFile } = await import("node:fs/promises");
  const route = await readFile(new URL("../app/api/chat/route.ts", import.meta.url), "utf8");
  const page = await readFile(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(route, /createAlexChatProposalTools/);
  assert.match(route, /pendingActions:/);
  assert.match(route, /pendingProposalIdsBefore/);
  assert.match(route, /calendarOwner/);
  assert.match(route, /id: typeof event\.id === "string"/);
  assert.match(route, /calendarId: typeof calendar\.id === "string"/);
  assert.match(route, /id: typeof task\.id === "string" \|\| typeof task\.id === "number"/);
  assert.match(page, /data\.pendingActions/);
  assert.match(page, /pendingTodoist:/);
  assert.match(page, /confirmTodoistTask\(index\)/);
  assert.match(page, /pendingCalendar:/);
  assert.match(page, /confirmCalendarEvent\(index\)/);
});


test("chat Todoist completion proposal is owner-bound and requires exact task identity", async () => {
  configureD1PrivateStore(memoryD1());
  const tools = createAlexChatProposalTools("owner@example.test");
  const tool = tools.find(item => item.name === "todoist.prepare_complete");
  assert.ok(tool);
  assert.equal(tool.validate({ taskId: "task-42", content: "Comprar leite" }).ok, true);
  assert.equal(tool.validate({ taskId: "", content: "Comprar leite" }).ok, false);
  assert.equal(tool.validate({ taskId: "task-42", content: "Comprar leite", extra: true }).ok, false);
  const result = await tool.execute({ taskId: "task-42", content: "Comprar leite" }, { signal: AbortSignal.timeout(1000) });
  assert.equal(result.action, "todoist.complete");
  const pending = await listPendingActionProposals("owner@example.test");
  assert.equal(pending[0].action, "todoist.complete");
  assert.deepEqual(pending[0].payload, { taskId: "task-42", content: "Comprar leite" });
});

test("chat Todoist update proposal validates ID, title and priority and remains pending", async () => {
  configureD1PrivateStore(memoryD1());
  const tools = createAlexChatProposalTools("owner@example.test");
  const tool = tools.find(item => item.name === "todoist.prepare_update");
  assert.ok(tool);
  assert.equal(tool.validate({ taskId: "task-42", content: "Comprar pão", priority: "p1" }).ok, true);
  assert.equal(tool.validate({ taskId: "task-42", content: "Comprar pão", priority: "p9" }).ok, false);
  assert.equal(tool.validate({ taskId: "task-42", content: "Comprar pão" }).ok, false);
  const result = await tool.execute({ taskId: "task-42", content: "Comprar pão", priority: "p1" }, { signal: AbortSignal.timeout(1000) });
  assert.equal(result.action, "todoist.update");
  const pending = await listPendingActionProposals("owner@example.test");
  assert.equal(pending[0].action, "todoist.update");
  assert.deepEqual(pending[0].payload, { taskId: "task-42", content: "Comprar pão", priority: "p1" });
});

test("Todoist chat proposals use the existing explicit confirmation and execution routes", async () => {
  const { readFile } = await import("node:fs/promises");
  const route = await readFile(new URL("../app/api/chat/route.ts", import.meta.url), "utf8");
  const execute = await readFile(new URL("../app/api/actions/execute/route.ts", import.meta.url), "utf8");
  const page = await readFile(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");
  assert.match(route, /createAlexChatProposalTools/);
  assert.match(route, /createAlexChatProposalTools/);
  assert.match(execute, /body\.action === "todoist\.complete"/);
  assert.match(execute, /body\.action === "todoist\.update"/);
  assert.match(page, /confirmTodoistTask\(index\)/);
  assert.match(page, /Confirmar conclusão no Todoist/);
  assert.match(page, /Confirmar alteração no Todoist/);
});


test("chat Calendar update proposal is owner-bound and requires an exact event ID", async () => {
  configureD1PrivateStore(memoryD1());
  const tools = createAlexChatProposalTools("", "google-owner-123");
  const tool = tools.find(item => item.name === "calendar.prepare_update");
  assert.ok(tool);
  assert.equal(tool.validate({ eventId: "event-42", summary: "Consulta alterada" }).ok, true);
  assert.equal(tool.validate({ eventId: "", summary: "Consulta alterada" }).ok, false);
  assert.equal(tool.validate({ eventId: "event-42" }).ok, false);
  assert.equal(tool.validate({ eventId: "event-42", start: "amanhã" }).ok, false);
  const input = { eventId: "event-42", summary: "Consulta alterada" };
  const result = await tool.execute(input, { signal: AbortSignal.timeout(1000) });
  assert.equal(result.action, "calendar.update");
  const pending = await listPendingActionProposals("google-owner-123");
  assert.equal(pending[0].action, "calendar.update");
  assert.deepEqual(pending[0].payload, { eventId: "event-42", calendarId: "primary", summary: "Consulta alterada" });
});

test("chat Calendar delete proposal is owner-bound and requires event ID and title", async () => {
  configureD1PrivateStore(memoryD1());
  const tools = createAlexChatProposalTools("", "google-owner-123");
  const tool = tools.find(item => item.name === "calendar.prepare_delete");
  assert.ok(tool);
  assert.equal(tool.validate({ eventId: "event-42", summary: "Consulta" }).ok, true);
  assert.equal(tool.validate({ eventId: "event-42" }).ok, false);
  assert.equal(tool.validate({ eventId: "event-42", summary: "Consulta", extra: true }).ok, false);
  const result = await tool.execute({ eventId: "event-42", summary: "Consulta" }, { signal: AbortSignal.timeout(1000) });
  assert.equal(result.action, "calendar.delete");
  const pending = await listPendingActionProposals("google-owner-123");
  assert.equal(pending[0].action, "calendar.delete");
  assert.deepEqual(pending[0].payload, { eventId: "event-42", calendarId: "primary" });
});
