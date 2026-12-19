import assert from "node:assert/strict";
import test from "node:test";
import { saveGoogleRefreshWithCas } from "../lib/google-session-cas.ts";
import { readFile } from "node:fs/promises";

test("Cloudflare Google calendar requests fail closed when durable session is missing or revoked", async () => {
  const source = await readFile(new URL("../lib/google-auth.ts", import.meta.url), "utf8");
  const snapshot = source.indexOf("const storedBefore = d1 ? await getPersistentGoogleSessionSnapshot() : null");
  const guard = source.indexOf("if (d1 && !storedBefore)", snapshot);
  const fallback = source.indexOf("const source = storedBefore?.session ?? session", snapshot);
  assert.ok(snapshot >= 0 && guard > snapshot && fallback > guard);
  assert.match(source.slice(guard, fallback), /throw new Error/);
});


test("Google refresh CAS keeps the durable winner when two refreshes race", async () => {
  let version = 7;
  let durable = { access_token: "old", refresh_token: "refresh", expires_at: 1_000 };
  const cas = async (session, expectedVersion) => {
    if (version !== expectedVersion) return false;
    durable = session; version += 1; return true;
  };
  const winner = { ...durable, access_token: "winner", expires_at: 500_000 };
  const loser = { ...durable, access_token: "loser", expires_at: 600_000 };
  assert.equal(await cas(winner, 7), true);
  const effective = await saveGoogleRefreshWithCas({
    refreshed: loser, expectedVersion: 7, save: cas,
    readLatest: async () => durable, now: 100_000,
  });
  assert.equal(effective.access_token, "winner");
  assert.equal(durable.access_token, "winner");
  assert.equal(version, 8);
});

test("Google refresh CAS rejects missing or expired winners after a conflict", async () => {
  for (const latest of [null, { expires_at: 160_000 }]) {
    await assert.rejects(saveGoogleRefreshWithCas({
      refreshed: { expires_at: 900_000 }, expectedVersion: 2,
      save: async () => false, readLatest: async () => latest, now: 100_000,
    }), /renovação Google entrou em conflito/);
  }
});
