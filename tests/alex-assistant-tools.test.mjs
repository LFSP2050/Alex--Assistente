import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../lib/alex-assistant-tools.ts", import.meta.url), "utf8");

test("general durable assistant registers the intended read and protected tools", () => {
  for (const name of [
    "research.search", "calendar.read", "todoist.read", "metricool.read",
    "business.read", "learning.read", "agents.list", "calendar.create", "todoist.create", "todoist.complete"
  ]) assert.match(source, new RegExp('name: "' + name.replace(".", "\\.") + '"'));
  assert.match(source, /name: "calendar\.create",[\s\S]{0,300}access: "write_confirm"/);
  assert.match(source, /name: "todoist\.create",[\s\S]{0,300}access: "write_confirm"/);
  assert.match(source, /name: "todoist\.complete",[\s\S]{0,300}access: "write_confirm"/);
});

test("calendar and Todoist write handlers are owner-bound and call existing authenticated APIs", () => {
  assert.match(source, /"calendar\.create": async \(input, context\) => \{[\s\S]*?googleOwner\(context\)/);
  assert.match(source, /"todoist\.create": async \(input, context\) => \{[\s\S]*?googleOwner\(context\)/);
  assert.match(source, /googleCalendarRequest\(session,[\s\S]*?method: "POST"/);
  assert.match(source, /todoistRequest\(session,[\s\S]*?method: "POST"/);
  assert.match(source, /"todoist\.complete": async \(input, context\) => \{[\s\S]*?googleOwner\(context\)[\s\S]*?encodeURIComponent\(taskId\)[\s\S]*?method: "POST"/);
});

test("private read tools verify the task owner before accessing connected accounts", () => {
  assert.match(source, /async function googleOwner[\s\S]*?deriveDevelopmentOwnerKey\(args\.secret, session\.sub\)/);
  assert.match(source, /session\.owner_email\.trim\(\)\.toLowerCase\(\) !== google\.email\.trim\(\)\.toLowerCase\(\)/);
  assert.match(source, /getMetricoolMcpSession\(google\.sub\)/);
});

test("Todoist completion accepts only an exact task ID and title payload", () => {
  assert.ok(source.includes('name: "todoist.complete"'));
  assert.ok(source.includes('additionalProperties: false'));
  assert.ok(source.includes('required: ["taskId", "content"]'));
  assert.ok(source.includes('Object.keys(input).sort().join(",") !== "content,taskId"'));
});

test("durable assistant exposes a strictly read-only public browser with no authenticated or paid fallback", () => {
  assert.ok(source.includes('name: "browser.read", domain: "research"'));
  assert.ok(source.includes('access: "read"'));
  assert.ok(source.includes('readPublicPage(undefined, String(input.url)'));
  assert.ok(source.includes("Direct fetch only: no paid Browser Run fallback"));
  assert.ok(source.includes("followText"));
  assert.ok(source.includes('from "./browser-navigation.ts"'));
  assert.doesNotMatch(source, /browser\.(?:click|submit|upload|download|login)/);
});
