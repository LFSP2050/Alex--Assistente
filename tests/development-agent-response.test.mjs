import test from "node:test";
import assert from "node:assert/strict";
import { readDevelopmentAgentResponse } from "../lib/development-agent-response.ts";

test("reads a successful JSON response", async () => {
  const response = new Response(JSON.stringify({ status: "completed", step: 2 }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
  assert.deepEqual(await readDevelopmentAgentResponse(response), { status: "completed", step: 2 });
});

test("preserves a JSON server error and its HTTP status", async () => {
  const response = new Response(JSON.stringify({ error: "Sessão Google expirada." }), {
    status: 401,
    headers: { "content-type": "application/json" }
  });
  await assert.rejects(readDevelopmentAgentResponse(response), /Sessão Google expirada/);
});

test("reports plain-text upstream errors instead of masking them as JSON parse failures", async () => {
  const response = new Response("Request for model was rejected", {
    status: 502,
    headers: { "content-type": "text/plain" }
  });
  await assert.rejects(
    readDevelopmentAgentResponse(response),
    /HTTP 502; Content-Type: text\/plain.*Request for model was rejected/
  );
});

test("redacts credentials from diagnostic response previews", async () => {
  const response = new Response('Request failed: access_token=very-secret-value', {
    status: 502,
    headers: { "content-type": "text/plain" }
  });
  await assert.rejects(
    readDevelopmentAgentResponse(response),
    error => {
      assert.match(error.message, /\[REDACTED\]/);
      assert.doesNotMatch(error.message, /very-secret-value/);
      return true;
    }
  );
});

test("reports empty or non-object JSON responses safely", async () => {
  const empty = new Response("", { status: 502, headers: { "content-type": "application/json" } });
  await assert.rejects(readDevelopmentAgentResponse(empty), /Resposta JSON inválida.*HTTP 502/);
  const array = new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  await assert.rejects(readDevelopmentAgentResponse(array), /Resposta JSON inválida.*HTTP 200/);
});

test("preserves an ambiguous Workflow start so the client can reconcile by task ID", async () => {
  const response = new Response(JSON.stringify({
    taskId: "0123456789abcdef0123456789abcdef",
    status: "starting",
    durable: false,
    reconciliationRequired: true,
    error: "O arranque ainda não pôde ser confirmado."
  }), {
    status: 503,
    headers: { "content-type": "application/json" }
  });
  const result = await readDevelopmentAgentResponse(response);
  assert.equal(result.status, "starting");
  assert.equal(result.reconciliationRequired, true);
  assert.equal(result.taskId, "0123456789abcdef0123456789abcdef");
});
