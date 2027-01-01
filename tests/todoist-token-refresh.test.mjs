import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { persistTodoistRefresh } from "../lib/todoist-token-refresh.ts";

const session = {
  access_token: "access-old",
  refresh_token: "refresh-old",
  expires_at: 1,
  scope: "data:read_write",
  owner_email: "owner@example.com",
};

test("persists the newly rotated refresh token", async () => {
  const writes = [];
  const next = await persistTodoistRefresh(
    session,
    { access_token: "access-new", refresh_token: "refresh-new", expires_in: 3600 },
    async (value) => { writes.push(value); },
    10_000,
  );

  assert.equal(next.refresh_token, "refresh-new");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].refresh_token, "refresh-new");
  assert.equal(next.expires_at, 3_610_000);
});

test("does not overwrite persistent credentials when a grace-window retry omits refresh_token", async () => {
  const writes = [];
  const next = await persistTodoistRefresh(
    session,
    { access_token: "access-shared", expires_in: 3600 },
    async (value) => { writes.push(value); },
    20_000,
  );

  assert.equal(next.access_token, "access-shared");
  assert.equal(next.refresh_token, "refresh-old");
  assert.equal(writes.length, 0);
});

test("preserves scope and owner when the refresh response omits them", async () => {
  const next = await persistTodoistRefresh(
    session,
    { access_token: "access-new", refresh_token: "refresh-new" },
    async () => {},
    30_000,
  );

  assert.equal(next.scope, "data:read_write");
  assert.equal(next.owner_email, "owner@example.com");
  assert.equal(next.expires_at, 3_630_000);
});

test("browser task routes refresh their cookie only when a new refresh token is available", async () => {
  const source = await readFile(new URL("../app/api/todoist/tasks/route.ts", import.meta.url), "utf8");
  assert.match(source, /getTodoistSessionOrPersistent, setTodoistSessionCookie, todoistRequest/);
  assert.equal((source.match(/result\.session\.refresh_token !== session\.refresh_token/g) || []).length, 2);
  assert.equal((source.match(/setTodoistSessionCookie\(response, result\.session\)/g) || []).length, 2);
});

test("parallel refresh responses cannot overwrite the rotated persistent token", async () => {
  let persisted = session;
  const persist = async (value) => { persisted = value; };

  const [first, retry] = await Promise.all([
    persistTodoistRefresh(
      session,
      { access_token: "access-rotated", refresh_token: "refresh-rotated", expires_in: 3600 },
      persist,
      40_000,
    ),
    persistTodoistRefresh(
      session,
      { access_token: "access-rotated", expires_in: 3600 },
      persist,
      40_001,
    ),
  ]);

  assert.equal(first.refresh_token, "refresh-rotated");
  assert.equal(retry.refresh_token, "refresh-old");
  assert.equal(persisted.refresh_token, "refresh-rotated");
  assert.equal(persisted.access_token, "access-rotated");
});


test("Todoist persistence uses ETag compare-and-swap and never deletes the revocation state", async () => {
  const source = await readFile(new URL("../lib/todoist-auth.ts", import.meta.url), "utf8");
  assert.match(source, /useCache: false/);
  assert.match(source, /ifMatch: etag/);
  assert.match(source, /BlobPreconditionFailedError/);
  assert.match(source, /status: "revoked"/);
  assert.match(source, /generation: \(current\?\.state\.generation \|\| 0\) \+ 1/);
  assert.doesNotMatch(source, /await del\(BLOB\)/);
});

test("production Todoist requests reject stale browser cookies after durable revocation", async () => {
  const source = await readFile(new URL("../lib/todoist-auth.ts", import.meta.url), "utf8");
  assert.match(source, /snapshot\.state\.status !== "connected"/);
  assert.match(source, /A ligação Todoist está desligada/);
  assert.match(source, /saveRefreshedTodoistSession\(value as TodoistSession, snapshot\)/);
  assert.match(source, /current\.etag !== expected\.etag/);
});


test("Todoist OAuth callbacks are bound to the generation observed when authorization started", async () => {
  const auth = await readFile(new URL("../lib/todoist-auth.ts", import.meta.url), "utf8");
  const start = await readFile(new URL("../app/api/auth/todoist/route.ts", import.meta.url), "utf8");
  const callback = await readFile(new URL("../app/api/auth/callback/todoist/route.ts", import.meta.url), "utf8");
  assert.match(auth, /expectedGeneration !== undefined && generation !== expectedGeneration/);
  assert.match(auth, /getPersistentTodoistGeneration/);
  assert.match(start, /generation = await getPersistentTodoistGeneration\(\)/);
  assert.match(start, /ownerEmail: owner\.email, generation/);
  assert.match(callback, /generation: number/);
  assert.match(callback, /savePersistentTodoistSession\(session, saved\.generation\)/);
});

test("production session validation always prefers the canonical persistent token", async () => {
  const auth = await readFile(new URL("../lib/todoist-auth.ts", import.meta.url), "utf8");
  assert.match(auth, /const persistent = isPersistentRuntime\(\);\s*const snapshot = persistent \? await readPersistentState\(\) : undefined/);
  assert.match(auth, /current = persisted/);
  assert.match(auth, /if \(current\.expires_at > Date\.now\(\) \+ 60_000\) return current/);
});


test("Todoist task reads and connection status fall back to the durable owner session", async () => {
  const tasks = await readFile(new URL("../app/api/todoist/tasks/route.ts", import.meta.url), "utf8");
  const status = await readFile(new URL("../app/api/todoist/status/route.ts", import.meta.url), "utf8");
  assert.match(tasks, /await getTodoistSessionOrPersistent\(request\)/);
  assert.equal((tasks.match(/await getTodoistSessionOrPersistent\(request\)/g) || []).length, 2);
  assert.match(status, /await getTodoistSessionOrPersistent\(request\)/);
});
