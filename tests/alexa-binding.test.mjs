import test from "node:test";
import assert from "node:assert/strict";
import { createAlexaBinding, readAlexaBinding } from "../lib/alexa-binding.ts";

function memoryStore() {
  const records = new Map();
  return {
    records,
    async read(key) { const value = records.get(key); return value ? { key, value, version: 1, updatedAt: new Date().toISOString() } : null; },
    async createOnly(key, value) { if (records.has(key)) return false; records.set(key, value); return true; },
  };
}
const binding = { userId: "amzn1.ask.account.user-12345678901234567890", ownerEmail: "owner@example.com", skillId: "amzn1.ask.skill.167e0f00-960b-4964-8e62-f8eb0fc48b19", pairedAt: "2026-12-20T12:00:00.000Z" };
const seal = value => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
const unseal = value => {
  try { return JSON.parse(Buffer.from(value, "base64url").toString("utf8")); }
  catch { return null; }
};

test("stores the Alexa binding encrypted and reads it back", async () => {
  const store = memoryStore();
  assert.equal(await createAlexaBinding(store, binding, seal), true);
  assert.equal([...store.records.values()][0].includes(binding.userId), false);
  assert.deepEqual(await readAlexaBinding(store, unseal), binding);
});
test("refuses to overwrite an existing Alexa binding", async () => {
  const store = memoryStore();
  assert.equal(await createAlexaBinding(store, binding, seal), true);
  assert.equal(await createAlexaBinding(store, { ...binding, userId: "amzn1.ask.account.other-user-12345678901234567890" }, seal), false);
  assert.deepEqual(await readAlexaBinding(store, unseal), binding);
});
test("fails closed on malformed or undecryptable binding records", async () => {
  const store = memoryStore();
  store.records.set("alex/private/alexa-user-binding.json", "{bad-json");
  await assert.rejects(() => readAlexaBinding(store, unseal), /inválido/);
  store.records.set("alex/private/alexa-user-binding.json", JSON.stringify({ sealed: "not-sealed" }));
  await assert.rejects(() => readAlexaBinding(store, unseal), /inválido/);
});
test("rejects malformed pairing identities before storage", async () => {
  const store = memoryStore();
  await assert.rejects(() => createAlexaBinding(store, { ...binding, userId: "short" }, seal), /inválidos/);
  assert.equal(store.records.size, 0);
});
