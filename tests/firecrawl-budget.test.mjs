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
  const result = await reserveFirecrawlSearchWithStore("google-sub-1", store.put.bind(store));
  assert.deepEqual(result, { reserved: true, reservedCredits: 2, taskLimit: 25 });
  assert.equal(store.values.size, 1);
  const reservation = JSON.parse([...store.values.values()][0]);
  assert.equal(reservation.reservedCredits, 2);
  assert.equal(reservation.taskCreditLimit, 25);
  assert.equal(reservation.ownerHash.length, 64);
});

test("different owners receive isolated reservation paths", async () => {
  const store = createOnlyStore();
  await reserveFirecrawlSearchWithStore("google-sub-1", store.put.bind(store));
  await reserveFirecrawlSearchWithStore("google-sub-2", store.put.bind(store));
  const paths = [...store.values.keys()];
  assert.equal(paths.length, 2);
  assert.notEqual(paths[0].split("/").at(-2), paths[1].split("/").at(-2));
});

test("reservation storage failure blocks the task", async () => {
  await assert.rejects(
    reserveFirecrawlSearchWithStore("google-sub-1", async () => {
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
      reserveFirecrawlSearchWithStore("google-sub-1", async () => {}),
      /Preview ou Produção/,
    );
  } finally {
    process.env.VERCEL_ENV = previous;
  }
});
