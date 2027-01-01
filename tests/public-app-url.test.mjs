import assert from "node:assert/strict";
import test from "node:test";
import { resolvePublicAppBaseUrl } from "../lib/public-app-url.ts";

test("Cloudflare uses the configured HTTPS app origin", () => {
  assert.equal(resolvePublicAppBaseUrl({
    d1Enabled: true,
    alexAppUrl: "https://alex-assistente-app.example.workers.dev",
  }), "https://alex-assistente-app.example.workers.dev");
});

test("Cloudflare rejects missing, non-HTTPS, credentialed, and path-based origins", () => {
  for (const alexAppUrl of [
    undefined,
    "http://alex-assistente-app.example.workers.dev",
    "https://user:pass@example.workers.dev",
    "https://example.workers.dev/path",
    "https://example.workers.dev/?next=/",
  ]) {
    assert.throws(() => resolvePublicAppBaseUrl({ d1Enabled: true, alexAppUrl }));
  }
});

test("Vercel production retains the established public origin", () => {
  assert.equal(resolvePublicAppBaseUrl({ d1Enabled: false, vercelEnv: "production" }),
    "https://alex-assistente.vercel.app");
});

test("Vercel preview uses only a valid stable branch hostname", () => {
  assert.equal(resolvePublicAppBaseUrl({
    d1Enabled: false,
    vercelEnv: "preview",
    vercelBranchUrl: "alex-assistente-git-feature-pratasluis2001-6282.vercel.app",
  }), "https://alex-assistente-git-feature-pratasluis2001-6282.vercel.app");
  assert.throws(() => resolvePublicAppBaseUrl({
    d1Enabled: false, vercelEnv: "preview", vercelBranchUrl: "attacker.example",
  }));
});

test("unrecognized runtimes fail closed", () => {
  assert.throws(() => resolvePublicAppBaseUrl({ d1Enabled: false }));
});
