import test from "node:test";
import assert from "node:assert/strict";
import { isPublicIp, validatePublicUrl, extractReadableText } from "../lib/public-browser.ts";

test("allows globally routable IPv4 and IPv6 addresses", () => {
  assert.equal(isPublicIp("1.1.1.1"), true);
  assert.equal(isPublicIp("8.8.8.8"), true);
  assert.equal(isPublicIp("2606:4700:4700::1111"), true);
});

test("blocks private, loopback, link-local, reserved and documentation IPv4 ranges", () => {
  for (const address of ["0.0.0.0", "10.0.0.1", "100.64.0.1", "127.0.0.1", "169.254.1.1", "172.16.0.1", "192.0.2.1", "192.88.99.1", "192.168.1.1", "198.18.0.1", "203.0.113.1", "224.0.0.1", "255.255.255.255"]) {
    assert.equal(isPublicIp(address), false, address);
  }
});

test("blocks non-global IPv6 ranges and IPv4-mapped addresses", () => {
  for (const address of ["::", "::1", "fc00::1", "fd00::1", "fe80::1", "2001:db8::1", "2001:20::1", "2002::1", "3fff::1", "::ffff:192.168.1.1"]) {
    assert.equal(isPublicIp(address), false, address);
  }
});

test("accepts only HTTPS public hostnames without credentials or alternate ports", () => {
  assert.equal(validatePublicUrl("https://example.com/a").hostname, "example.com");
  for (const url of ["http://example.com", "https://127.0.0.1", "https://localhost", "https://user:pass@example.com", "https://example.com:8443", "file:///etc/passwd", "https://printer.local"]) {
    assert.throws(() => validatePublicUrl(url), undefined, url);
  }
});

test("extracts readable text and removes active or irrelevant elements", () => {
  const text = extractReadableText("<html><title>Test</title><script>secret()</script><nav>Menu</nav><article><h1>Hello</h1><p>A &amp; B</p></article></html>");
  assert.match(text, /Hello/);
  assert.match(text, /A & B/);
  assert.doesNotMatch(text, /secret|Menu/);
});
