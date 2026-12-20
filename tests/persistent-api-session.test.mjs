// [deploy-isolated-metricool] Retest and publish the Business Manager browser-session fix.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("Google API session resolver treats Cloudflare D1 as authoritative", async () => {
  const auth = await read("../lib/google-auth.ts");
  const start = auth.indexOf("export async function getGoogleSessionOrPersistent");
  const end = auth.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  const helper = auth.slice(start, end);
  assert.match(helper, /const browser = getGoogleSession\(request\)/);
  assert.match(helper, /if \(!browser\) return null/);
  assert.match(helper, /durable\.sub !== browser\.sub/);
  assert.match(helper, /return durable/);
});

test("Google Calendar, ALEX task and Metricool routes resolve durable sessions", async () => {
  const paths = [
    "../app/api/calendar/route.ts",
    "../app/api/calendar/[eventId]/route.ts",
    "../app/api/tasks/route.ts",
    "../app/api/tasks/[taskId]/route.ts",
    "../app/api/metricool/posts/route.ts",
    "../app/api/metricool/status/route.ts",
    "../app/api/learning/route.ts",
  ];
  for (const path of paths) {
    const source = await read(path);
    assert.match(source, /getGoogleSessionOrPersistent/, path);
    assert.doesNotMatch(source, /(?<!OrPersistent)\bgetGoogleSession\(request\)/, path);
    assert.match(source, /await getGoogleSessionOrPersistent\(request\)/, path);
  }
});

test("Business Manager requires a browser-bound owner session", async () => {
  const route = await read("../app/api/business/route.ts");
  assert.match(route, /getGoogleSessionOrPersistent/);
  assert.match(route, /getTodoistBrowserSession/);
  assert.match(route, /await getTodoistBrowserSession\(request\)/);
  assert.doesNotMatch(route, /getTodoistSessionOrPersistent/);
});

test("Todoist task completion uses the durable session and does not rely on a stale cookie", async () => {
  const route = await read("../app/api/todoist/tasks/complete/route.ts");
  assert.match(route, /getTodoistSessionOrPersistent/);
  assert.match(route, /await getTodoistSessionOrPersistent\(request\)/);
  assert.doesNotMatch(route, /\bgetTodoistSession\(request\)/);
});

test("Todoist owner-scoped features and reschedule alerts use durable sessions", async () => {
  for (const path of [
    "../app/api/learning/route.ts",
    "../app/api/todoist/reschedule-alerts/route.ts",
  ]) {
    const source = await read(path);
    assert.match(source, /getTodoistSessionOrPersistent/, path);
    assert.match(source, /await getTodoistSessionOrPersistent\(request\)/, path);
    assert.doesNotMatch(source, /\bgetTodoistSession\(request\)/, path);
  }
});

test("Todoist task route has no redundant nested await", async () => {
  const route = await read("../app/api/todoist/tasks/route.ts");
  assert.doesNotMatch(route, /\bgetTodoistSession\(request\)/);
});

test("action confirmation preparation resolves canonical Google and durable Todoist sessions", async () => {
  const route = await read("../app/api/actions/prepare/route.ts");
  assert.match(route, /getGoogleSessionOrPersistent/);
  assert.match(route, /await getGoogleSessionOrPersistent\(request\)/);
  assert.match(route, /getTodoistSessionOrPersistent/);
  assert.match(route, /await getTodoistSessionOrPersistent\(request\)/);
  assert.doesNotMatch(route, /\bgetGoogleSession\(request\)/);
  assert.doesNotMatch(route, /\bgetTodoistSession\(request\)/);
});
