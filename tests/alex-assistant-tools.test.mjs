import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../lib/alex-assistant-tools.ts", import.meta.url), "utf8");

test("general durable assistant registers the intended read and protected tools", () => {
  for (const name of [
    "research.search", "browser.read", "calendar.read", "todoist.read", "metricool.read",
    "business.read", "learning.read", "agents.list", "calendar.create", "todoist.create", "todoist.complete", "todoist.update", "calendar.update", "calendar.delete"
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

test("durable assistant keeps browser runtime out of the main chat bundle while retaining free public search", () => {
  assert.ok(source.includes('name: "research.search", domain: "research"'));
  assert.ok(source.includes("searchPublicWeb(String(input.query)"));
  assert.ok(source.includes('name: "browser.read", domain: "research"'));
  assert.doesNotMatch(source, /browser\.(?:click|submit|upload|download|login)/);
  assert.ok(source.includes('import { readPublicPage } from "./browser-navigation.ts"'));
  assert.ok(source.includes("readPublicPage(undefined, String(input.url)"));
});
test("durable protected updates preserve Todoist priority values and expose every operation in the assistant prompt", () => {
  assert.ok(source.includes('"todoist.update": async (input, context) => {') && source.includes("priority: Number(input.priority)"));
  assert.doesNotMatch(source, /const priorities: Record<number, number>/);
  const workflow = readFileSync(new URL("../lib/development-agent-workflow.ts", import.meta.url), "utf8");
  for (const name of ["calendar.create", "calendar.update", "calendar.delete", "todoist.create", "todoist.complete", "todoist.update"]) {
    assert.ok(workflow.includes(name), "assistant prompt must document " + name);
  }
});

test("durable calendar reads expose exact event IDs and Todoist updates can change one field", () => {
  assert.match(source, /calendarId: "primary"/);
  assert.match(source, /id: typeof event\.id === "string" \? event\.id : null/);
  assert.match(source, /input\.content === undefined && input\.priority === undefined/);
  assert.match(source, /typeof input\.content === "string" \? \{ content: input\.content \} : \{\}/);
  assert.match(source, /Number\.isInteger\(input\.priority\) \? \{ priority: Number\(input\.priority\) \} : \{\}/);
});

test("durable assistant can inspect the exact Metricool MCP tool catalog without executing writes", () => {
  assert.ok(source.includes('name: "metricool.capabilities.read"'));
  assert.ok(source.includes('access: "read"'));
  assert.ok(source.includes('listMetricoolTools(google.sub)'));
  const metricool = readFileSync(new URL("../lib/metricool-mcp.ts", import.meta.url), "utf8");
  assert.ok(metricool.includes('rpc(MCP_URL, session.accessToken, "tools/list"'));
  assert.ok(metricool.includes("export async function listMetricoolTools"));
  assert.ok(metricool.includes("tools.slice(0, 40)"));
  assert.doesNotMatch(source, /name: "metricool\.(?:publish|schedule|delete|update)"/);
});


test("assistant prompt documents public browser reading and its read-only limits", () => {
  const workflow = readFileSync(new URL("../lib/development-agent-workflow.ts", import.meta.url), "utf8");
  assert.match(workflow, /browser\.read lê páginas HTTP.HTTPS públicas/);
  assert.match(workflow, /sem sessão autenticada, cliques em botões, formulários, uploads ou downloads/);
});
