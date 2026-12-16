import test from "node:test";
import assert from "node:assert/strict";
import { reserveFirecrawlSearchWithStore } from "../lib/firecrawl-budget.ts";

process.env.VERCEL_ENV = "preview";

function createOnlyStore() {
  const values = new Map();
  return {
    values,
    async put(path, value) {
      if (values.has(path)) throw new Error("already exists");
      values.set(path, value);
    },
  };
}

test("each Firecrawl task reserves only two credits, below the 25-credit ceiling", async () => {
  const store = createOnlyStore();
  const result = await reserveFirecrawlSearchWithStore("google-sub-1", "task-key-00000001", store.put.bind(store));
  assert.deepEqual(result, { reserved: true, reservedCredits: 2, taskLimit: 25 });
  assert.equal(store.values.size, 1);
  const reservation = JSON.parse([...store.values.values()][0]);
  assert.equal(reservation.reservedCredits, 2);
  assert.equal(reservation.taskCreditLimit, 25);
  assert.equal(reservation.ownerHash.length, 64);
});

test("replaying the same owner and idempotency key is rejected by create-only storage", async () => {
  const store = createOnlyStore();
  await reserveFirecrawlSearchWithStore("google-sub-1", "task-key-00000002", store.put.bind(store));
  await assert.rejects(
    reserveFirecrawlSearchWithStore("google-sub-1", "task-key-00000002", store.put.bind(store)),
    /already exists/,
  );
  assert.equal(store.values.size, 1);
});

test("different task keys and owners receive isolated reservation paths", async () => {
  const store = createOnlyStore();
  await reserveFirecrawlSearchWithStore("google-sub-1", "task-key-00000003", store.put.bind(store));
  await reserveFirecrawlSearchWithStore("google-sub-1", "task-key-00000004", store.put.bind(store));
  await reserveFirecrawlSearchWithStore("google-sub-2", "task-key-00000003", store.put.bind(store));
  const paths = [...store.values.keys()];
  assert.equal(paths.length, 3);
  assert.equal(new Set(paths).size, 3);
});

test("invalid idempotency keys are rejected", async () => {
  await assert.rejects(
    reserveFirecrawlSearchWithStore("google-sub-1", "short", async () => {}),
    /Chave de idempotência/,
  );
});

test("reservation storage failure blocks the task", async () => {
  await assert.rejects(
    reserveFirecrawlSearchWithStore("google-sub-1", "task-key-00000005", async () => {
      throw new Error("blob unavailable");
    }),
    /blob unavailable/,
  );
});

test("local execution fails closed because it has no isolated durable reservation store", async () => {
  const previous = process.env.VERCEL_ENV;
  try {
    delete process.env.VERCEL_ENV;
    await assert.rejects(
      reserveFirecrawlSearchWithStore("google-sub-1", "task-key-00000006", async () => {}),
      /Preview ou Produção/,
    );
  } finally {
    process.env.VERCEL_ENV = previous;
  }
});
