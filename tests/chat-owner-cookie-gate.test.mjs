import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("chat never treats a persistent owner session as browser authentication", async () => {
  const source = await readFile(new URL("../app/api/chat/route.ts", import.meta.url), "utf8");

  assert.match(source, /const googleCookie = getGoogleSession\(request\)/);
  assert.match(source, /const todoistCookie = getTodoistSession\(request\)/);
  assert.match(source, /const authenticatedOwner = Boolean\(googleSession \|\| todoistSession\)/);
  assert.doesNotMatch(source, /getPersistentGoogleSession|getTodoistSessionOrPersistent/);
  assert.doesNotMatch(source, /googleSession = googleSession \|\|/);
  assert.doesNotMatch(source, /todoistSession = todoistSession \|\|/);
});
