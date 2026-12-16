import test from "node:test";
import assert from "node:assert/strict";
import { mutatePushSubscriptionsWithStore } from "../lib/push-subscription-store.ts";

function makeStore() {
  let records = [];
  let version = 0;
  let etag = null;
  return {
    async read() {
      return { records: [...records], etag };
    },
    async write(next, expected) {
      if (expected !== etag) {
        const error = new Error("conditional write conflict");
        error.statusCode = expected === null ? 409 : 412;
        throw error;
      }
      records = [...next];
      version += 1;
      etag = "v" + version;
    },
    get records() { return records; },
  };
}

test("subscription updates preserve concurrent additions after an ETag conflict", async () => {
  const store = makeStore();
  let firstRead = true;
  const readWithConcurrentWriter = async () => {
    const snapshot = await store.read();
    if (firstRead) {
      firstRead = false;
      await store.write([{ id: "device-b" }], snapshot.etag);
    }
    return snapshot;
  };
  const result = await mutatePushSubscriptionsWithStore(
    readWithConcurrentWriter,
    store.write,
    (records) => [...records.filter((item) => item.id !== "device-a"), { id: "device-a" }],
  );
  assert.deepEqual(result.map((item) => item.id).sort(), ["device-a", "device-b"]);
  assert.deepEqual(store.records.map((item) => item.id).sort(), ["device-a", "device-b"]);
});

test("a create-only collision is retried against the newly created object", async () => {
  const store = makeStore();
  let firstRead = true;
  const readWithConcurrentCreate = async () => {
    const snapshot = await store.read();
    if (firstRead) {
      firstRead = false;
      await store.write([{ id: "device-b" }], null);
    }
    return snapshot;
  };
  const result = await mutatePushSubscriptionsWithStore(
    readWithConcurrentCreate,
    store.write,
    (records) => [...records, { id: "device-a" }],
  );
  assert.deepEqual(result.map((item) => item.id).sort(), ["device-a", "device-b"]);
});

test("non-conflict storage failures fail immediately", async () => {
  let reads = 0;
  await assert.rejects(
    mutatePushSubscriptionsWithStore(
      async () => { reads += 1; return { records: [], etag: null }; },
      async () => { throw new Error("blob unavailable"); },
      (records) => records,
    ),
    /blob unavailable/,
  );
  assert.equal(reads, 1);
});

test("repeated conflicts stop after the configured attempt count", async () => {
  let reads = 0;
  await assert.rejects(
    mutatePushSubscriptionsWithStore(
      async () => { reads += 1; return { records: [], etag: "stale" }; },
      async () => { const error = new Error("conflict"); error.statusCode = 412; throw error; },
      (records) => records,
      3,
    ),
    /conflict/,
  );
  assert.equal(reads, 3);
});
