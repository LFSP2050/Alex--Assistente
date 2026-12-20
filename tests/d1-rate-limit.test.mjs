import test from "node:test";
import assert from "node:assert/strict";
import { createD1PrivateStore } from "../lib/d1-private-store.ts";

function rateLimitD1() {
  const rows = new Map();
  return {
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return statement; },
        async first() {
          assert.match(sql, /INSERT INTO alex_rate_limits/);
          const [key, windowStart] = args;
          const previous = rows.get(key);
          const request_count = previous?.window_start === windowStart ? previous.request_count + 1 : 1;
          rows.set(key, { window_start: windowStart, request_count });
          return { request_count };
        },
      };
      return statement;
    },
  };
}

test("D1 distributed rate-limit counter is atomic across concurrent consumers", async () => {
  const store = createD1PrivateStore(rateLimitD1());
  const counts = await Promise.all(Array.from({ length: 32 }, () => store.consumeRateLimit("api:write:client", 100)));
  assert.deepEqual([...counts].sort((a, b) => a - b), Array.from({ length: 32 }, (_, i) => i + 1));
});

test("D1 distributed rate-limit counter resets on a new fixed window", async () => {
  const store = createD1PrivateStore(rateLimitD1());
  assert.equal(await store.consumeRateLimit("api:write:client", 100), 1);
  assert.equal(await store.consumeRateLimit("api:write:client", 100), 2);
  assert.equal(await store.consumeRateLimit("api:write:client", 101), 1);
});


// Exercise the exact UPSERT statement against SQLite, not only a Map-based mock.
// Node 22 exposes node:sqlite behind --experimental-sqlite in the CI runtime.
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

function sqliteD1(db) {
  return {
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return statement; },
        async first() { return db.prepare(sql.replace(/\\?\\d+/g, "?")).get(...args) ?? null; },
        async run() {
          const result = db.prepare(sql.replace(/\\?\\d+/g, "?")).run(...args);
          return { meta: { changes: Number(result.changes) } };
        },
      };
      return statement;
    },
  };
}

test("D1 rate-limit UPSERT executes atomically in SQLite and resets by window", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const migration = await readFile(new URL("../migrations/0002_create_alex_rate_limits.sql", import.meta.url), "utf8");
    db.exec(migration);
    const store = createD1PrivateStore(sqliteD1(db));
    const counts = await Promise.all(Array.from({ length: 64 }, () => store.consumeRateLimit("api:write:sqlite", 500)));
    assert.deepEqual([...counts].sort((a, b) => a - b), Array.from({ length: 64 }, (_, i) => i + 1));
    assert.equal(await store.consumeRateLimit("api:write:sqlite", 501), 1);
    assert.equal(db.prepare("SELECT request_count FROM alex_rate_limits WHERE bucket_key = ?").get("api:write:sqlite").request_count, 1);
  } finally {
    db.close();
  }
});
