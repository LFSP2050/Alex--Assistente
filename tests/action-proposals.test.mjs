import test from "node:test";
import assert from "node:assert/strict";
import { configureD1PrivateStore } from "../lib/d1-runtime.ts";
import { createActionProposal, listPendingActionProposals, consumeStoredActionProposal } from "../lib/action-proposals.ts";

process.env.AUTH_SECRET = "test-only-secret-with-at-least-thirty-two-characters";

function memoryD1() {
  const records = new Map();
  return { records, prepare(sql) {
    let values = [];
    const statement = {
      bind(...args) { values = args; return statement; },
      async first() {
        if (!sql.startsWith("SELECT")) throw new Error("Unexpected first query");
        const row = records.get(values[0]); return row ? { ...row } : null;
      },
      async all() {
        const [prefix, after, limit] = values.length === 3 ? values : [values[0], "", values[1]];
        return { results: [...records.values()].filter(row => row.record_key.startsWith(prefix) && (after ? row.record_key < after : true))
          .sort((a,b) => b.record_key.localeCompare(a.record_key)).slice(0, limit).map(row => ({ ...row })) };
      },
      async run() {
        if (sql.startsWith("INSERT OR IGNORE")) {
          if (records.has(values[0])) return { meta: { changes: 0 } };
          records.set(values[0], { record_key: values[0], record_value: values[1], version: 1, updated_at: values[2] });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith("UPDATE")) {
          const row = records.get(values[2]);
          if (!row || row.version !== values[3]) return { meta: { changes: 0 } };
          records.set(values[2], { ...row, record_value: values[0], version: row.version + 1, updated_at: values[1] });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith("DELETE")) {
          const row = records.get(values[0]);
          if (!row || row.version !== values[1]) return { meta: { changes: 0 } };
          records.delete(values[0]); return { meta: { changes: 1 } };
        }
        throw new Error("Unexpected query: " + sql);
      },
    };
    return statement;
  }};
}

function setup() {
  const db = memoryD1();
  configureD1PrivateStore(db);
  return db;
}

test("proposal payload and bearer token are encrypted at rest and recover only for its owner", async () => {
  const db = setup();
  const proposal = await createActionProposal({
    owner: "owner-1", action: "todoist.create", payload: { content: "private task" },
    token: "secret-bearer", summary: "Confirm private task",
  });
  const raw = [...db.records.values()][0].record_value;
  assert.equal(raw.includes("private task"), false);
  assert.equal(raw.includes("secret-bearer"), false);
  assert.equal((await listPendingActionProposals("owner-2")).length, 0);
  const recovered = await listPendingActionProposals("owner-1");
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].id, proposal.id);
  assert.equal(recovered[0].payload.content, "private task");
  assert.equal(recovered[0].token, "secret-bearer");
});

test("proposal is bound to owner, action, payload and token and can be consumed once", async () => {
  setup();
  const proposal = await createActionProposal({
    owner: "owner-1", action: "todoist.create", payload: { content: "buy milk" },
    token: "token-1", summary: "Confirm",
  });
  assert.equal(await consumeStoredActionProposal(proposal.id, "todoist.create", { content: "buy milk" }, "token-1", "owner-2"), false);
  assert.equal(await consumeStoredActionProposal(proposal.id, "todoist.complete", { content: "buy milk" }, "token-1", "owner-1"), false);
  assert.equal(await consumeStoredActionProposal(proposal.id, "todoist.create", { content: "different" }, "token-1", "owner-1"), false);
  assert.equal(await consumeStoredActionProposal(proposal.id, "todoist.create", { content: "buy milk" }, "wrong-token", "owner-1"), false);
  assert.equal(await consumeStoredActionProposal(proposal.id, "todoist.create", { content: "buy milk" }, "token-1", "owner-1"), true);
  assert.equal(await consumeStoredActionProposal(proposal.id, "todoist.create", { content: "buy milk" }, "token-1", "owner-1"), false);
  assert.equal((await listPendingActionProposals("owner-1")).length, 0);
});

test("concurrent confirmation attempts claim the proposal at most once", async () => {
  setup();
  const proposal = await createActionProposal({
    owner: "owner-1", action: "calendar.create", payload: { summary: "Appointment" },
    token: "token-2", summary: "Confirm event",
  });
  const results = await Promise.all([
    consumeStoredActionProposal(proposal.id, "calendar.create", { summary: "Appointment" }, "token-2", "owner-1"),
    consumeStoredActionProposal(proposal.id, "calendar.create", { summary: "Appointment" }, "token-2", "owner-1"),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
});

test("expired proposals are not recoverable and are purged", async () => {
  const db = setup();
  await createActionProposal({ owner: "owner-1", action: "todoist.create", payload: { content: "expired" }, token: "token-3", summary: "Expired" });
  const originalNow = Date.now;
  try {
    Date.now = () => originalNow() + 6 * 60_000;
    assert.equal((await listPendingActionProposals("owner-1")).length, 0);
  } finally { Date.now = originalNow; }
  assert.equal(db.records.size, 0);
});

test("pending Todoist proposal survives repeated reload recovery and executes only after approval", async () => {
  const db = setup();
  const proposal = await createActionProposal({
    owner: "owner-refresh", action: "todoist.create",
    payload: { content: "ALEX TESTE — aprovação após refresh", priority: 3 },
    token: "refresh-test-token", summary: "Criar tarefa de teste no Todoist",
  });

  // Simulate the pending-proposals endpoint being fetched again after a page reload.
  const firstReload = await listPendingActionProposals("owner-refresh");
  const secondReload = await listPendingActionProposals("owner-refresh");
  assert.equal(firstReload.length, 1);
  assert.equal(secondReload.length, 1);
  assert.equal(firstReload[0].id, proposal.id);
  assert.equal(secondReload[0].id, proposal.id);
  assert.equal(secondReload[0].payload.content, "ALEX TESTE — aprovação após refresh");

  // Recovery is read-only: the proposal stays pending until an explicit confirmation.
  const rawBeforeApproval = [...db.records.values()][0].record_value;
  assert.equal(rawBeforeApproval.includes("ALEX TESTE"), false);
  assert.equal(await consumeStoredActionProposal(
    proposal.id, "todoist.create",
    { content: "ALEX TESTE — aprovação após refresh", priority: 3 },
    "refresh-test-token", "owner-refresh"
  ), true);

  // A second click/retry cannot claim the same proposal again.
  assert.equal(await consumeStoredActionProposal(
    proposal.id, "todoist.create",
    { content: "ALEX TESTE — aprovação após refresh", priority: 3 },
    "refresh-test-token", "owner-refresh"
  ), false);
  assert.equal((await listPendingActionProposals("owner-refresh")).length, 0);
});
