import test from "node:test";
import assert from "node:assert/strict";
import { configureD1PrivateStore } from "../lib/d1-runtime.ts";
import { assertEmergencyActive, readEmergencyState, setEmergencyState } from "../lib/emergency-state.ts";

function memoryD1() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() {
          const row = rows.get(values[0]);
          return row ? { ...row } : null;
        },
        async run() {
          if (sql.startsWith("INSERT OR IGNORE")) {
            if (rows.has(values[0])) return { meta: { changes: 0 } };
            rows.set(values[0], { record_key: values[0], record_value: values[1], version: 1, updated_at: values[2] });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE")) {
            const row = rows.get(values[2]);
            if (!row || row.version !== values[3]) return { meta: { changes: 0 } };
            rows.set(values[2], { ...row, record_value: values[0], version: row.version + 1, updated_at: values[1] });
            return { meta: { changes: 1 } };
          }
          throw new Error("Unexpected D1 statement: " + sql);
        }
      };
      return statement;
    }
  };
}

test("emergency transitions record attempts and verified outcomes", async () => {
  const db = memoryD1();
  configureD1PrivateStore(db);
  const initial = await readEmergencyState();
  assert.equal(initial.status, "active");
  assert.equal(initial.version, null);

  await setEmergencyState("suspended", "creator-subject", "test suspension", initial.version);
  const suspended = await readEmergencyState();
  assert.equal(suspended.status, "suspended");
  assert.equal(suspended.version, 1);
  await assert.rejects(assertEmergencyActive(), /emergency suspension is active/);

  const firstAudit = [...db.rows.entries()].filter(([key]) => key.startsWith("alex/system/emergency-audit/"))
    .map(([, row]) => JSON.parse(row.record_value));
  assert.deepEqual(firstAudit.map(event => event.action).sort(), ["suspend_attempted", "suspended"]);

  await setEmergencyState("active", "creator-subject", "test recovery", suspended.version);
  const active = await readEmergencyState();
  assert.equal(active.status, "active");
  assert.equal(active.version, 2);
  assert.equal((await assertEmergencyActive()).status, "active");

  const allAudit = [...db.rows.entries()].filter(([key]) => key.startsWith("alex/system/emergency-audit/"))
    .map(([, row]) => JSON.parse(row.record_value));
  assert.deepEqual(allAudit.map(event => event.action).sort(),
    ["reactivate_attempted", "reactivated", "suspend_attempted", "suspended"]);
});

test("rejected concurrent state changes are audited without overwriting state", async () => {
  const db = memoryD1();
  configureD1PrivateStore(db);
  await assert.rejects(setEmergencyState("suspended", "creator-subject", "stale attempt", 7),
    /changed concurrently/);
  const state = await readEmergencyState();
  assert.equal(state.status, "active");
  const events = [...db.rows.entries()].filter(([key]) => key.startsWith("alex/system/emergency-audit/"))
    .map(([, row]) => JSON.parse(row.record_value));
  assert.deepEqual(events.map(event => event.action).sort(), ["state_change_rejected", "suspend_attempted"]);
});
