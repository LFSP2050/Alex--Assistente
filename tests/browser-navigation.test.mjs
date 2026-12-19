import test from "node:test";
import assert from "node:assert/strict";
import { isPublicHttpUrl } from "../lib/public-url.ts";

test("accepts public HTTP and HTTPS destinations", () => {
  assert.equal(isPublicHttpUrl("https://example.com/path")?.hostname, "example.com");
  assert.equal(isPublicHttpUrl("http://example.org")?.protocol, "http:");
});

test("rejects non-web protocols and credential-bearing URLs", () => {
  assert.equal(isPublicHttpUrl("file:///etc/passwd"), null);
  assert.equal(isPublicHttpUrl("javascript:alert(1)"), null);
  assert.equal(isPublicHttpUrl("https://user:pass@example.com"), null);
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
    "http://[::ffff:7f00:1]",
    "http://100.64.0.1",
    "http://198.18.0.1",
    "http://0.0.0.0",
  ]) assert.equal(isPublicHttpUrl(host), null, host);
});
