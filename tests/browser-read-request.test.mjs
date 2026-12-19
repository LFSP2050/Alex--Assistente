import test from "node:test";
import assert from "node:assert/strict";
import { createBrowserReadRequest } from "../lib/browser-read-request.ts";

test("forwards the owner cookie and same-origin Origin to Browser Run", async () => {
  const source = new Request("https://alex.example/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "origin": "https://alex.example",
      "cookie": "alex_google_session=private-session",
      "content-length": "9000",
      "content-encoding": "gzip",
    },
    body: JSON.stringify({ messages: [{ role: "user", content: "Read https://example.com" }] }),
  });

  const forwarded = createBrowserReadRequest(source, "https://example.com");
  assert.equal(forwarded.method, "POST");
  assert.equal(new URL(forwarded.url).pathname, "/api/browser/read");
  assert.equal(forwarded.headers.get("origin"), "https://alex.example");
  assert.equal(forwarded.headers.get("cookie"), "alex_google_session=private-session");
  assert.equal(forwarded.headers.get("content-type"), "application/json");
  assert.equal(forwarded.headers.has("content-length"), false);
  assert.equal(forwarded.headers.has("content-encoding"), false);
  assert.deepEqual(await forwarded.json(), { url: "https://example.com" });
});

test("does not invent an Origin or forward unrelated request headers", () => {
  const source = new Request("https://alex.example/api/chat", {
    method: "POST",
    headers: { "x-forwarded-for": "192.0.2.10", "authorization": "Bearer unrelated" },
    body: "{}",
  });
  const forwarded = createBrowserReadRequest(source, "https://example.org");
  assert.equal(forwarded.headers.get("origin"), null);
  assert.equal(forwarded.headers.get("cookie"), null);
  assert.equal(forwarded.headers.get("authorization"), null);
  assert.equal(forwarded.headers.get("x-forwarded-for"), null);
});
