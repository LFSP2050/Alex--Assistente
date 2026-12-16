import test from "node:test";
import assert from "node:assert/strict";
import { decodePersistentSession } from "../lib/persistent-session.ts";

const valid = value => Boolean(value && typeof value === "object" && value.owner === "owner@example.com" && typeof value.token === "string");

test("decodes a valid sealed session", () => {
  const session = { owner: "owner@example.com", token: "secret" };
  assert.deepEqual(decodePersistentSession(JSON.stringify({ sealed: "cipher" }), value => value === "cipher" ? session : null, valid), session);
});

test("rejects malformed JSON", () => {
  assert.throws(() => decodePersistentSession("{", () => null, valid), /JSON válido/);
});

test("rejects missing sealed payload", () => {
  assert.throws(() => decodePersistentSession(JSON.stringify({}), () => null, valid), /valor cifrado válido/);
});

test("rejects failed decryption or invalid owner binding", () => {
  assert.throws(() => decodePersistentSession(JSON.stringify({ sealed: "cipher" }), () => null, valid), /inválida/);
  assert.throws(() => decodePersistentSession(JSON.stringify({ sealed: "cipher" }), () => ({ owner: "other@example.com", token: "secret" }), valid), /inválida/);
});
