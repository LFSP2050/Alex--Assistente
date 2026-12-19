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
