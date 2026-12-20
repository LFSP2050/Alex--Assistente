import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync(new URL("../app/api/commands/route.ts", import.meta.url), "utf8");
const todoist = readFileSync(new URL("../lib/todoist-auth.ts", import.meta.url), "utf8");

test("private dispatcher capabilities require a browser-bound owner session before data access", () => {
  assert.match(route, /getGoogleSessionOrPersistent\(request\)/);
  assert.match(route, /getTodoistBrowserSession\(request\)/);
  assert.match(route, /const privateCapabilities = new Set\(\["learning\.read", "business\.read", "metricool\.read", "calendar\.read", "todoist\.read"\]\)/);
  const gate = route.indexOf("if (privateCapabilities.has(plan.capability) && !authenticatedOwner)");
  const firstPrivateRead = route.indexOf('if (plan.capability === "learning.read")');
  assert.ok(gate >= 0 && firstPrivateRead > gate, "authentication gate must run before private-data handlers");
  assert.doesNotMatch(route, /getPersistentGoogleSession\(\)|getGoogleSession\(request\)|getTodoistSessionOrPersistent\(request\)/,
    "private handlers must not fall back to server-only credentials");
});

test("Todoist persistent credentials validate, but never replace, the browser session", () => {
  const helperStart = todoist.indexOf("export async function getTodoistBrowserSession");
  assert.ok(helperStart >= 0, "browser-bound Todoist session helper must exist");
  const helper = todoist.slice(helperStart, todoist.indexOf("\n}", helperStart) + 2);
  assert.match(helper, /const browserSession = getTodoistSession\(request\)/);
  assert.match(helper, /if \(!browserSession\) return null/);
  assert.match(helper, /if \(!isPersistentRuntime\(\)\) return browserSession/);
  assert.match(helper, /const persisted = await getPersistentTodoistSession\(\)/);
  assert.match(helper, /persisted\.owner_email\.trim\(\)\.toLowerCase\(\) !== browserSession\.owner_email\.trim\(\)\.toLowerCase\(\)/);
});
