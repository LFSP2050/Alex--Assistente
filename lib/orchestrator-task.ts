import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_MS = 15 * 60 * 1000;

function signingKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET não está configurado corretamente.");
  }
  return secret;
}

function signature(taskId: string, expiresAt: number) {
  return createHmac("sha256", signingKey())
    .update(`firecrawl:${taskId}:${expiresAt}`)
    .digest("hex");
}

/** Issues a short-lived, server-signed token for one Firecrawl task. */
export function issueFirecrawlTaskToken(taskId: string) {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  return {
    token: `${expiresAt}.${signature(taskId, expiresAt)}`,
    expiresAt,
  };
}

/** Verifies that a task token was signed by this server and has not expired. */
export function verifyFirecrawlTaskToken(taskId: string, token: unknown) {
  if (typeof token !== "string") return false;
  const [expiresText, suppliedSignature, extra] = token.split(".");
  if (!expiresText || !suppliedSignature || extra !== undefined) return false;

  const expiresAt = Number(expiresText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false;

  try {
    const expected = Buffer.from(signature(taskId, expiresAt), "hex");
    const supplied = Buffer.from(suppliedSignature, "hex");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  } catch {
    return false;
  }
}
