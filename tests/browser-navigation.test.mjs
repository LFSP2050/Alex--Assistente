import test from "node:test";
import assert from "node:assert/strict";
import { isPublicHttpUrl } from "../lib/public-url.ts";
import { readPublicPage } from "../lib/browser-navigation.ts";
import { mock } from "node:test";

test("accepts public HTTP and HTTPS destinations", () => {
  assert.equal(isPublicHttpUrl("https://example.com/path")?.hostname, "example.com");
  assert.equal(isPublicHttpUrl("http://example.org")?.protocol, "http:");
});

test("rejects non-web protocols and credential-bearing URLs", () => {
  assert.equal(isPublicHttpUrl("file:///etc/passwd"), null);
  assert.equal(isPublicHttpUrl("javascript:alert(1)"), null);
  assert.equal(isPublicHttpUrl("https://user:pass@example.com"), null);
});

test("rejects all literal IPv4 and IPv6 destinations", () => {
  for (const host of ["http://127.0.0.1", "http://8.8.8.8", "http://[2001:4860:4860::8888]", "http://[::ffff:127.0.0.1]"]) {
    assert.equal(isPublicHttpUrl(host), null, host);
  }
});

test("rejects localhost, metadata and private IPv4 destinations", () => {
  for (const host of [
    "http://localhost",
    "http://printer.local",
    "http://127.0.0.1",
    "http://10.1.2.3",
    "http://172.16.0.1",
    "http://192.168.1.1",
    "http://169.254.169.254",
    "http://metadata.google.internal",
    "http://[::1]",
    "http://[fc00::1]",
    "http://[fe80::1]",
  ]) assert.equal(isPublicHttpUrl(host), null, host);
});

test("reads public HTML with direct fetch and extracts safe links without browser fallback", async (t) => {
  const restore = mock.method(globalThis, "fetch", async (url) => new Response(
    '<html><head><title>Public page</title></head><body><main><h1>Welcome</h1><a href="/next">Continue</a><a href="http://127.0.0.1/admin">Private</a></main></body></html>',
    { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
  ));
  t.after(() => restore.mock.restore());
  const result = await readPublicPage(undefined, "https://example.com/");
  assert.equal(result.title, "Public page");
  assert.match(result.text, /Welcome/);
  assert.equal(result.provider, "direct-fetch");
  assert.equal(result.mode, "read_only");
  assert.deepEqual(result.links.map(link => link.text), ["Continue"]);
});

test("follows only the exact label of one extracted public link", async (t) => {
  let calls = 0;
  const restore = mock.method(globalThis, "fetch", async () => {
    calls += 1;
    const html = calls === 1
      ? '<html><head><title>Start</title></head><body><a href="/next">Continue</a></body></html>'
      : '<html><head><title>Next</title></head><body><main>Destination</main></body></html>';
    return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
  });
  t.after(() => restore.mock.restore());
  const result = await readPublicPage(undefined, "https://example.com/", "Continue");
  assert.equal(calls, 2);
  assert.equal(result.title, "Next");
  assert.equal(result.followedLink, "Continue");
  assert.equal(result.steps.length, 2);
});

test("does not follow a link when the requested label is ambiguous or missing", async (t) => {
  const restore = mock.method(globalThis, "fetch", async () => new Response(
    '<html><body><a href="/one">Open</a><a href="/two">Open</a></body></html>',
    { status: 200, headers: { "content-type": "text/html" } }
  ));
  t.after(() => restore.mock.restore());
  await assert.rejects(() => readPublicPage(undefined, "https://example.com/", "Open"), /várias ligações/);
  await assert.rejects(() => readPublicPage(undefined, "https://example.com/", "Missing"), /Não encontrei esse link/);
});

test("blocks redirects to non-public destinations before fetching them", async (t) => {
  let calls = 0;
  const restore = mock.method(globalThis, "fetch", async () => {
    calls += 1;
    return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } });
  });
  t.after(() => restore.mock.restore());
  await assert.rejects(() => readPublicPage(undefined, "https://example.com/"), /não é público/);
  assert.equal(calls, 1);
});
