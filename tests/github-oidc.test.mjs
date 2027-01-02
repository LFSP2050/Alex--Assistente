import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyGitHubActionsOidc } from "../lib/github-oidc.ts";

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const b64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const expected = {
  audience: "alex-evolution-runner",
  repository: "LFSP2050/Alex--Assistente",
  ref: "refs/heads/cloudflare/metricool-port",
  workflowRef: "LFSP2050/Alex--Assistente/.github/workflows/alex-evolution-runner.yml@refs/heads/cloudflare/metricool-port",
  nowSeconds: 1_800_000_000,
};
async function signedToken(overrides = {}) {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256" }, true, ["sign","verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const header = b64({ alg: "RS256", typ: "JWT", kid: "test-key" });
  const claims = b64({
    iss: "https://token.actions.githubusercontent.com", aud: expected.audience,
    exp: expected.nowSeconds + 120, iat: expected.nowSeconds - 10,
    repository: expected.repository, ref: expected.ref, workflow_ref: expected.workflowRef,
    event_name: "schedule", sub: "repo:" + expected.repository + ":ref:" + expected.ref, jti: "test-jti-123456",
    ...overrides,
  });
  const input = header + "." + claims;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(input));
  return {
    token: input + "." + Buffer.from(signature).toString("base64url"),
    fetcher: async url => {
      assert.equal(url, "https://token.actions.githubusercontent.com/.well-known/jwks");
      return new Response(JSON.stringify({ keys: [{ ...jwk, kid: "test-key", use: "sig", alg: "RS256" }] }), { status: 200 });
    },
    pair,
  };
}
test("accepts a correctly signed, narrowly scoped GitHub Actions identity", async () => {
  const fixture = await signedToken();
  const claims = await verifyGitHubActionsOidc(fixture.token, { ...expected, fetcher: fixture.fetcher });
  assert.equal(claims.repository, expected.repository);
});
test("rejects wrong repository, ref, workflow, audience, issuer and event", async () => {
  for (const override of [
    { repository: "attacker/other" }, { ref: "refs/heads/main" },
    { workflow_ref: "attacker.yml" }, { aud: "other-audience" },
    { iss: "https://attacker.invalid" }, { event_name: "pull_request" },
  ]) {
    const fixture = await signedToken(override);
    await assert.rejects(() => verifyGitHubActionsOidc(fixture.token, { ...expected, fetcher: fixture.fetcher }));
  }
});
test("rejects expired, stale and premature tokens", async () => {
  for (const override of [
    { exp: expected.nowSeconds - 1 },
    { iat: expected.nowSeconds - 301 },
    { iat: expected.nowSeconds + 60 },
  ]) {
    const fixture = await signedToken(override);
    await assert.rejects(() => verifyGitHubActionsOidc(fixture.token, { ...expected, fetcher: fixture.fetcher }));
  }
});
test("rejects malformed tokens and invalid signatures", async () => {
  await assert.rejects(() => verifyGitHubActionsOidc("not.a.jwt", expected));
  const fixture = await signedToken();
  const tampered = fixture.token.slice(0, -2) + "aa";
  await assert.rejects(() => verifyGitHubActionsOidc(tampered, { ...expected, fetcher: fixture.fetcher }));
});
