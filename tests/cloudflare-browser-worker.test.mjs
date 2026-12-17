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

test("Worker requires the exact application/json media type", async () => {
  const env = { ALEX_BROWSER_TOKEN: "test-secret" };
  for (const contentType of ["text/plain", "application/jsonp", "application/xml"]) {
    const response = await worker.fetch(new Request("https://worker.test/", {
      method: "POST",
      headers: { Authorization: "Bearer test-secret", "Content-Type": contentType },
      body: "{}",
    }), env);
    assert.equal(response.status, 415, contentType);
  }
  const valid = await worker.fetch(new Request("https://worker.test/", {
    method: "POST",
    headers: { Authorization: "Bearer test-secret", "Content-Type": "application/json; charset=utf-8" },
    body: "{}",
  }), env);
  assert.equal(valid.status, 400);
});

test("Worker enforces the request body limit", async () => {
  const env = { ALEX_BROWSER_TOKEN: "test-secret" };
  const response = await worker.fetch(new Request("https://worker.test/", {
    method: "POST",
    headers: { Authorization: "Bearer test-secret", "Content-Type": "application/json" },
    body: JSON.stringify({ url: "https://example.com", padding: "x".repeat(3000) }),
  }), env);
  assert.equal(response.status, 413);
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
    // WHATWG URL canonicalizes non-standard IPv4 forms to dotted decimal.
    "https://2130706433",
    "https://0x7f000001",
    "https://0177.0.0.1",
    "https://127.1",
    "https://[::1]",
    "https://[::ffff:7f00:1]",
  ]) {
    const response = await worker.fetch(new Request("https://worker.test/", {
      method: "POST",
      headers: { Authorization: "Bearer test-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    }), env);
    assert.equal(response.status, 400, url);
  }
});
