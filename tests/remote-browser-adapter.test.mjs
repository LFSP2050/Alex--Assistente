import test from "node:test";
import assert from "node:assert/strict";
import { readWithRemoteBrowser } from "../lib/remote-browser-adapter.ts";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("remote adapter stays disabled when endpoint or token is missing", async () => {
  assert.equal(await readWithRemoteBrowser("https://example.com", {}), null);
  assert.equal(await readWithRemoteBrowser("https://example.com", { endpoint: "https://browser.example" }), null);
});

test("remote adapter requires an HTTPS endpoint without embedded credentials", async () => {
  await assert.rejects(
    readWithRemoteBrowser("https://example.com", { endpoint: "http://browser.example", token: "test" }),
    /HTTPS/,
  );
  await assert.rejects(
    readWithRemoteBrowser("https://example.com", { endpoint: "https://user:pass@browser.example", token: "test" }),
    /HTTPS/,
  );
});

test("remote adapter sends a bounded read request and filters cross-host links", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (input, init) => {
    request = { url: String(input), init };
    return jsonResponse({
      title: "Example",
      url: "https://example.com/final",
      status: 200,
      text: "Visible page text",
      truncated: false,
      links: [
        { text: "Local", url: "https://example.com/next" },
        { text: "External", url: "https://evil.example/steal" },
        { text: "Private", url: "http://127.0.0.1/admin" },
      ],
    });
  };
  try {
    const result = await readWithRemoteBrowser("https://example.com/start", {
      endpoint: "https://browser.example/read",
      token: "unit-test-token",
    });
    assert.equal(request.url, "https://browser.example/read");
    assert.equal(request.init.method, "POST");
    assert.equal(request.init.redirect, "error");
    assert.equal(request.init.headers.authorization, "Bearer unit-test-token");
    const body = JSON.parse(request.init.body);
    assert.equal(body.operation, "read");
    assert.equal(body.limits.textCharacters, 24000);
    assert.equal(body.limits.links, 40);
    assert.equal(result.provider, "remote-playwright");
    assert.deepEqual(result.links, [{ text: "Local", url: "https://example.com/next" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("remote adapter rejects a final URL outside the requested hostname", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => jsonResponse({
    title: "Unexpected",
    url: "https://evil.example/",
    status: 200,
    text: "not trusted",
    links: [],
  });
  try {
    await assert.rejects(
      readWithRemoteBrowser("https://example.com/", {
        endpoint: "https://browser.example/read",
        token: "unit-test-token",
      }),
      /fora do domínio autorizado/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("remote adapter rejects non-JSON responses and oversized response bodies", async () => {
  const originalFetch = globalThis.fetch;
  const config = { endpoint: "https://browser.example/read", token: "unit-test-token" };
  try {
    globalThis.fetch = async () => new Response("not json", {
      headers: { "content-type": "text/plain" },
    });
    await assert.rejects(readWithRemoteBrowser("https://example.com/", config), /resposta inválida/);

    globalThis.fetch = async () => new Response("x".repeat(160001), {
      headers: { "content-type": "application/json" },
    });
    await assert.rejects(readWithRemoteBrowser("https://example.com/", config), /excedeu o limite/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
