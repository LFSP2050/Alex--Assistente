import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("Cloudflare Google calendar requests fail closed when durable session is missing or revoked", async () => {
  const source = await readFile(new URL("../lib/google-auth.ts", import.meta.url), "utf8");
  const snapshot = source.indexOf("const storedBefore = d1 ? await getPersistentGoogleSessionSnapshot() : null");
  const guard = source.indexOf("if (d1 && !storedBefore)", snapshot);
  const fallback = source.indexOf("const source = storedBefore?.session ?? session", snapshot);
  assert.ok(snapshot >= 0 && guard > snapshot && fallback > guard);
  assert.match(source.slice(guard, fallback), /throw new Error/);
});

test("Google refresh persistence uses D1 compare-and-swap and rereads the winning session on conflict", async () => {
  const source = await readFile(new URL("../lib/google-auth.ts", import.meta.url), "utf8");
  assert.match(source, /savePersistentGoogleSession\(valid, storedBefore\.version\)/);
  assert.match(source, /if \(!saved\)\s*\{\s*const latest = await getPersistentGoogleSession\(\)/);
  assert.match(source, /if \(!latest \|\| latest\.expires_at <= Date\.now\(\) \+ 60_000\)/);
  assert.match(source, /effective = latest/);
});
