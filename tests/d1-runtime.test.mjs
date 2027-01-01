import test from "node:test";
import assert from "node:assert/strict";
import { configureD1PrivateStore, getD1PrivateStore } from "../lib/d1-runtime.ts";

test("Cloudflare runtime requires and exposes the configured D1 binding", async () => {
  assert.throws(() => configureD1PrivateStore(undefined), /ALEX_DB binding is missing/);
  const values = new Map();
  const db = {
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...items) { args = items; return statement; },
        async first() { return values.get(args[0]) || null; },
        async all() { return { results: [] }; },
        async run() {
          if (sql.startsWith("INSERT OR IGNORE")) {
            if (values.has(args[0])) return { meta: { changes: 0 } };
            values.set(args[0], { record_key: args[0], record_value: args[1], version: 1, updated_at: args[2] });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE")) {
            const row = values.get(args[2]);
            if (!row || row.version !== args[3]) return { meta: { changes: 0 } };
            values.set(args[2], { ...row, record_value: args[0], version: row.version + 1, updated_at: args[1] });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE")) {
            const row = values.get(args[0]);
            if (!row || (args.length > 1 && row.version !== args[1])) return { meta: { changes: 0 } };
            values.delete(args[0]);
            return { meta: { changes: 1 } };
          }
          throw new Error("Unexpected query.");
        },
      };
      return statement;
    },
  };
  configureD1PrivateStore(db);
  const store = getD1PrivateStore();
  assert.ok(store);
  assert.equal((globalThis)[Symbol.for("alex.d1-private-store")], store,
    "D1 binding must be visible through the shared runtime registry used by independently bundled route modules");
  assert.equal(await store.createOnly("runtime/check", "ready"), true);
  const first = await store.read("runtime/check");
  assert.equal(first?.value, "ready");
  assert.equal(await store.compareAndSwap("runtime/check", first?.version ?? null, "updated"), true);
  assert.equal((await store.read("runtime/check"))?.version, 2);
  assert.equal(await store.compareAndSwap("runtime/check", 1, "stale"), false);
  assert.equal(await store.delete("runtime/check", 1), false);
  assert.equal(await store.delete("runtime/check", 2), true);
  assert.equal(await store.delete("runtime/missing"), false);
  assert.deepEqual(await store.listPrefix("runtime/"), []);
});
