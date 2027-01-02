import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app/jarvis/page.tsx", import.meta.url), "utf8");

test("JARVIS routes ordinary conversation through the durable assistant workflow", () => {
  const branch = source.indexOf("if (developmentIntent) {");
  const assistantBranch = source.indexOf('const mode = "assistant";', branch);
  assert.notEqual(branch, -1, "development dispatch branch must exist");
  assert.notEqual(assistantBranch, -1, "ordinary conversation must select assistant mode");
  const workflow = source.indexOf('fetch("/api/development-agent/workflow"', assistantBranch);
  assert.notEqual(workflow, -1, "ordinary conversation must use the durable workflow endpoint");
  const payload = source.slice(workflow, source.indexOf("const data: DevResult", workflow));
  assert.match(payload, /prompt:\s*conversationPrompt/);
  assert.match(payload, /mode,/);
  assert.match(payload, /previousTaskId/);
  assert.doesNotMatch(source.slice(assistantBranch), /fetch\("\/api\/chat"/);
});

test("JARVIS keeps repository work on the durable development workflow", () => {
  const branch = source.indexOf("if (developmentIntent) {");
  const workflow = source.indexOf('fetch("/api/development-agent/workflow"', branch);
  const assistant = source.indexOf('const mode = "assistant";', workflow);
  assert.notEqual(workflow, -1, "development requests must use the durable workflow");
  assert.notEqual(assistant, -1, "assistant requests must have a separate durable mode");
  assert.ok(workflow < assistant, "development and assistant modes must remain distinct");
  const developmentPayload = source.slice(workflow, assistant);
  assert.match(developmentPayload, /mode:\s*"development"/);
  assert.doesNotMatch(developmentPayload, /mode:\s*"assistant"/);
});
