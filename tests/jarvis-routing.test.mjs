import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");

test("JARVIS sends ordinary assistant requests to /api/chat", () => {
  const branch = source.indexOf("if (developmentIntent) {");
  const assistantBranch = source.indexOf('const response = await fetch("/api/chat"', branch);
  assert.notEqual(branch, -1, "development dispatch branch must exist");
  assert.notEqual(assistantBranch, -1, "assistant dispatch must call /api/chat");
  assert.ok(assistantBranch > branch, "assistant dispatch must be the non-development branch");
  const payload = source.slice(assistantBranch, source.indexOf("const data = await response.json();", assistantBranch));
  assert.match(payload, /messages:\s*next\.map\(message => \(\{ role: message\.role, content: message\.content \}\)\)/);
});

test("JARVIS keeps repository work on the durable development workflow", () => {
  const branch = source.indexOf("if (developmentIntent) {");
  const workflow = source.indexOf('fetch("/api/development-agent/workflow"', branch);
  const assistant = source.indexOf('fetch("/api/chat"', branch);
  assert.notEqual(workflow, -1, "development requests must use the durable workflow");
  assert.notEqual(assistant, -1, "assistant requests must use the chat endpoint");
  assert.ok(workflow < assistant, "development and assistant endpoints must remain in separate branches");
  const developmentPayload = source.slice(workflow, assistant);
  assert.match(developmentPayload, /mode:\s*"development"/);
  assert.doesNotMatch(developmentPayload, /mode:\s*"assistant"/);
});
