import test from "node:test";
import assert from "node:assert/strict";
import { createD1PrivateStore } from "../lib/d1-private-store.ts";

function memoryD1() {
  const records = new Map();
  return {
    records,
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() {
          if (!sql.startsWith("SELECT")) throw new Error("Unexpected first query");
          const row = records.get(values[0]);
          return row ? { ...row } : null;
        },
        async all() {
          const [prefix, after, limit] = values.length === 3 ? values : [values[0], "", values[1]];
          const rows = [...records.values()].filter(row => row.record_key.startsWith(prefix) && row.record_key > after)
            .sort((a,b) => a.record_key.localeCompare(b.record_key)).slice(0, limit);
          return { results: rows.map(row => ({ ...row })) };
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
          if (sql.startsWith("INSERT INTO")) {
            const row = records.get(values[0]);
            records.set(values[0], { record_key: values[0], record_value: values[1], version: (row?.version || 0) + 1, updated_at: values[2] });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE")) {
            const row = records.get(values[0]);
            if (!row || (values.length > 1 && row.version !== values[1])) return { meta: { changes: 0 } };
            records.delete(values[0]); return { meta: { changes: 1 } };
          }
          throw new Error("Unexpected run query: " + sql);
        },
      };
      return statement;
    },
  };
}

test("create-only records are atomic and reject replay", async () => {
  const store = createD1PrivateStore(memoryD1());
  const outcomes = await Promise.all([
    store.createOnly("nonce/one", "used"),
    store.createOnly("nonce/one", "used"),
  ]);
  assert.equal(outcomes.filter(Boolean).length, 1);
  assert.equal((await store.read("nonce/one"))?.version, 1);
});

test("compare-and-swap accepts one writer and rejects stale versions", async () => {
  const store = createD1PrivateStore(memoryD1());
  assert.equal(await store.compareAndSwap("session/google", null, "v1"), true);
  const snapshot = await store.read("session/google");
  assert.equal(snapshot?.version, 1);
  const results = await Promise.all([
    store.compareAndSwap("session/google", 1, "v2"),
    store.compareAndSwap("session/google", 1, "v3"),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await store.read("session/google"))?.version, 2);
});

test("unconditional write increments version and conditional delete protects newer state", async () => {
  const store = createD1PrivateStore(memoryD1());
  const first = await store.write("session/todoist", "one");
  const second = await store.write("session/todoist", "two");
  assert.equal(second.version, first.version + 1);
  assert.equal(await store.delete("session/todoist", first.version), false);
  assert.equal(await store.delete("session/todoist", second.version), true);
  assert.equal(await store.read("session/todoist"), null);
});

test("prefix listing is ordered, bounded and supports pagination", async () => {
  const store = createD1PrivateStore(memoryD1());
  for (const key of ["runs/a/2", "runs/a/1", "runs/b/1", "other/1"]) await store.write(key, key);
  const first = await store.listPrefix("runs/a/", 1);
  const second = await store.listPrefix("runs/a/", 10, first[0].key);
  assert.deepEqual(first.map(x => x.key), ["runs/a/1"]);
  assert.deepEqual(second.map(x => x.key), ["runs/a/2"]);
});

test("invalid inputs and malformed row versions fail closed", async () => {
  const store = createD1PrivateStore(memoryD1());
  await assert.rejects(store.read(""));
  await assert.rejects(store.read("bad" + String.fromCharCode(0) + "key"));
  await assert.rejects(store.listPrefix("bad" + String.fromCharCode(0)));
  await assert.rejects(store.write("key", "x".repeat(1_000_001)));
  await assert.rejects(store.listPrefix("x", 1001));
});

test("prefix listing paginates beyond the maximum page size without skipping records", async () => {
  const store = createD1PrivateStore(memoryD1());
  for (let i = 0; i < 1005; i++) {
    await store.write("queue/owner/" + String(i).padStart(4, "0"), String(i));
  }
  const first = await store.listPrefix("queue/owner/", 1000);
  const second = await store.listPrefix("queue/owner/", 1000, first.at(-1).key);
  assert.equal(first.length, 1000);
  assert.equal(second.length, 5);
  assert.equal(first[0].value, "0");
  assert.equal(second.at(-1).value, "1004");
});
