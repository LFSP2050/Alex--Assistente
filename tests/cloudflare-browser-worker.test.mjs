import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/alex-browser/worker.js";

test("Worker rejects methods other than POST", async () => {
  const response = await worker.fetch(new Request("https://worker.test/"), {});
  assert.equal(response.status, 405);
});

test("Worker rejects missing or invalid bearer token before opening a browser", async () => {
  const env = { ALEX_BROWSER_TOKEN: "test-secret" };
  const response = await worker.fetch(new Request("https://worker.test/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: "https://example.com" }),
  }), env);
  assert.equal(response.status, 401);
});

test("Worker rejects non-JSON requests after authentication", async () => {
  const env = { ALEX_BROWSER_TOKEN: "test-secret" };
  const response = await worker.fetch(new Request("https://worker.test/", {
    method: "POST",
    headers: { Authorization: "Bearer test-secret", "Content-Type": "text/plain" },
    body: "hello",
  }), env);
  assert.equal(response.status, 415);
});

test("Worker rejects unsafe URL forms before acquiring Browser Run", async () => {
  const env = {
    ALEX_BROWSER_TOKEN: "test-secret",
    MYBROWSER: {
      acquire() { throw new Error("Browser must not be acquired for an invalid URL"); },
    },
  };
  for (const url of [
    "http://example.com",
    "https://127.0.0.1",
    "https://localhost",
    "https://user:pass@example.com",
    "https://example.com:8443",
  ]) {
    const response = await worker.fetch(new Request("https://worker.test/", {
      method: "POST",
      headers: { Authorization: "Bearer test-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    }), env);
    assert.equal(response.status, 400, url);
  }
});
