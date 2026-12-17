import test from "node:test";
import assert from "node:assert/strict";
import { readBoundedJson } from "../lib/bounded-json.mjs";

test("accepts valid JSON under the byte limit", async () => {
  const request = new Request("https://alex.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "ok" }) });
  const result = await readBoundedJson(request, 100);
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, { message: "ok" });
});

test("rejects declared oversized bodies before reading", async () => {
  const request = new Request("https://alex.test/api", { method: "POST", headers: { "content-length": "101" }, body: "{}" });
  const result = await readBoundedJson(request, 100);
  assert.equal(result.ok, false);
  assert.equal(result.status, 413);
});

test("rejects chunked bodies that exceed the byte limit", async () => {
  const body = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"payload":"too long"}')); controller.close(); } });
  const request = new Request("https://alex.test/api", { method: "POST", body, duplex: "half" });
  const result = await readBoundedJson(request, 5);
  assert.equal(result.ok, false);
  assert.equal(result.status, 413);
});

test("rejects malformed JSON", async () => {
  const request = new Request("https://alex.test/api", { method: "POST", body: "{" });
  const result = await readBoundedJson(request, 100);
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
});
