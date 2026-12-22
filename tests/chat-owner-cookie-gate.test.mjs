import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("chat requires browser cookies and validates them against durable owner state", async () => {
  const source = await readFile(new URL("../app/api/chat/route.ts", import.meta.url), "utf8");

  assert.match(source, /const googleCookie = getGoogleSession\(request\)/);
  assert.match(source, /const todoistCookie = getTodoistSession\(request\)/);
  assert.match(source, /googleCookie\s*\?\s*await getGoogleSessionOrPersistent\(request\)/);
  assert.match(source, /if \(todoistCookie && getD1PrivateStore\(\)\)/);
  assert.match(source, /getPersistentTodoistSession\(\)/);
  assert.match(source, /const authenticatedOwner = Boolean\(googleSession \|\| todoistSession\)/);
  assert.doesNotMatch(source, /getPersistentGoogleSession|getTodoistSessionOrPersistent/);
  assert.doesNotMatch(source, /googleSession = googleSession \|\|/);
  assert.doesNotMatch(source, /todoistSession = todoistSession \|\|/);
});
