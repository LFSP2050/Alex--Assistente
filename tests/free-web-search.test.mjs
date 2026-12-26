import test from "node:test";
import assert from "node:assert/strict";
import { searchPublicWeb } from "../lib/free-web-search.ts";

test("searches public web without paid credentials and extracts safe result metadata", async (t) => {
  const html = `
    <div class="result">
      <a class="result__a" href="https://example.com/article">Example &amp; Article</a>
      <a class="result__snippet">A public result with useful context.</a>
    </div>
    <div class="result">
      <a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fguide">Second result</a>
      <a class="result__snippet">Another snippet.</a>
    </div>`;
  let requested;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requested = { url: String(url), init };
    return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
  });
  const result = await searchPublicWeb("  exemplo   teste  ");
  assert.equal(new URL(requested.url).searchParams.get("q"), "exemplo teste");
  assert.equal(result.provider, "DuckDuckGo HTML");
  assert.equal(result.metered, false);
  assert.equal(result.resultCount, 2);
  assert.equal(result.results[0].title, "Example & Article");
  assert.equal(result.results[0].url, "https://example.com/article");
  assert.equal(result.results[1].url, "https://example.org/guide");
});

test("rejects malformed queries before making a network request", async (t) => {
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response(""); });
  await assert.rejects(searchPublicWeb("ab"), /entre 3 e 500/);
  await assert.rejects(searchPublicWeb("x".repeat(501)), /entre 3 e 500/);
  assert.equal(called, false);
});

test("filters unsafe and non-web result URLs", async (t) => {
  const html = `
    <a class="result__a" href="javascript:alert(1)">Unsafe protocol</a>
    <a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fuser%3Apass%40example.com">Credential URL</a>
    <a class="result__a" href="https://example.net/safe">Safe result</a>`;
  t.mock.method(globalThis, "fetch", async () => new Response(html, { status: 200 }));
  const result = await searchPublicWeb("consulta segura");
  assert.deepEqual(result.results.map(item => item.url), ["https://example.net/safe"]);
});

test("fails closed when the public search provider is unavailable", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("unavailable", { status: 503 }));
  await assert.rejects(searchPublicWeb("consulta de teste"), /HTTP 503/);
});
