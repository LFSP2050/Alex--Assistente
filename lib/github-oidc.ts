/**
 * Verifies GitHub Actions OIDC identity for the isolated ALEX evolution runner.
 * This module authenticates a workflow; it does not authorize a job or expose D1.
 */
export type GitHubOidcClaims = {
  iss?: unknown; aud?: unknown; exp?: unknown; nbf?: unknown; iat?: unknown;
  repository?: unknown; ref?: unknown; workflow_ref?: unknown; event_name?: unknown;
  sub?: unknown; jti?: unknown;
};

const ISSUER = "https://token.actions.githubusercontent.com";
const JWKS_URL = ISSUER + "/.well-known/jwks";
const MAX_TOKEN_AGE_SECONDS = 300;
type GitHubJwk = JsonWebKey & { kid?: string; use?: string; alg?: string };

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Malformed JWT encoding.");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
function decodeJson(segment: string): Record<string, unknown> {
  const value: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(segment)));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Malformed JWT JSON.");
  return value as Record<string, unknown>;
}
function audienceMatches(value: unknown, expected: string): boolean {
  return typeof value === "string" ? value === expected :
    Array.isArray(value) && value.every(item => typeof item === "string") && value.includes(expected);
}

export type GitHubOidcExpectation = {
  audience: string;
  repository: string;
  ref: string;
  workflowRef: string;
  allowedEvents?: readonly string[];
  nowSeconds?: number;
  fetcher?: typeof fetch;
};

export async function verifyGitHubActionsOidc(token: string, expected: GitHubOidcExpectation): Promise<GitHubOidcClaims> {
  if (typeof token !== "string" || token.length < 100 || token.length > 16_384) throw new Error("OIDC token size is invalid.");
  if (!expected || !expected.audience || !expected.repository || !expected.ref || !expected.workflowRef) {
    throw new Error("OIDC verification expectations are incomplete.");
  }
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed OIDC token.");
  const header = decodeJson(parts[0]);
  const claims = decodeJson(parts[1]) as GitHubOidcClaims;
  if (header.alg !== "RS256" || typeof header.kid !== "string" || header.typ !== "JWT") {
    throw new Error("Unsupported OIDC signing algorithm.");
  }
  const now = expected.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (claims.iss !== ISSUER || !audienceMatches(claims.aud, expected.audience)) throw new Error("OIDC issuer or audience mismatch.");
  if (typeof claims.exp !== "number" || !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
      typeof claims.iat !== "number" || !Number.isSafeInteger(claims.iat) || claims.iat > now + 30 ||
      now - claims.iat > MAX_TOKEN_AGE_SECONDS || claims.exp - claims.iat > 600 ||
      (claims.nbf !== undefined && (typeof claims.nbf !== "number" || !Number.isSafeInteger(claims.nbf) || claims.nbf > now))) {
    throw new Error("OIDC token is expired, premature or too old.");
  }
  if (claims.repository !== expected.repository || claims.ref !== expected.ref ||
      claims.workflow_ref !== expected.workflowRef || typeof claims.sub !== "string" ||
      claims.sub !== "repo:" + expected.repository + ":ref:" + expected.ref ||
      typeof claims.jti !== "string" || claims.jti.length < 8) {
    throw new Error("OIDC workflow identity mismatch.");
  }
  const allowedEvents = expected.allowedEvents ?? ["schedule", "workflow_dispatch"];
  if (typeof claims.event_name !== "string" || !allowedEvents.includes(claims.event_name)) {
    throw new Error("OIDC event is not permitted.");
  }

  const fetcher = expected.fetcher ?? fetch;
  const response = await fetcher(JWKS_URL, { method: "GET", redirect: "error", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("GitHub OIDC signing keys are unavailable.");
  const jwks = await response.json() as { keys?: GitHubJwk[] };
  if (!Array.isArray(jwks.keys) || jwks.keys.length > 20) throw new Error("GitHub OIDC signing key set is invalid.");
  const jwk = jwks.keys.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig" && key.alg === "RS256");
  if (!jwk) throw new Error("GitHub OIDC signing key was not found.");
  const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const signatureValid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5", publicKey, toArrayBuffer(decodeBase64Url(parts[2])),
    toArrayBuffer(new TextEncoder().encode(parts[0] + "." + parts[1])),
  );
  if (!signatureValid) throw new Error("OIDC signature is invalid.");
  return claims;
}
