import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_MS = 15 * 60 * 1000;

function signingKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET não está configurado corretamente.");
  }
  return secret;
}

function signature(agentId: string, taskId: string, expiresAt: number) {
  return createHmac("sha256", signingKey())
    .update(`${agentId}:${taskId}:${expiresAt}`)
    .digest("hex");
}

export function issueAgentTaskToken(agentId: string, taskId: string) {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  return { token: `${expiresAt}.${signature(agentId, taskId, expiresAt)}`, expiresAt };
}

export function verifyAgentTaskToken(agentId: string, taskId: string, token: unknown) {
  if (typeof token !== "string") return false;
  const [expiresText, suppliedSignature, extra] = token.split(".");
  if (!expiresText || !suppliedSignature || extra !== undefined) return false;
  const expiresAt = Number(expiresText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false;
  try {
    const expected = Buffer.from(signature(agentId, taskId, expiresAt), "hex");
    const supplied = Buffer.from(suppliedSignature, "hex");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  } catch { return false; }
}

/** Issues a short-lived, server-signed token for one Firecrawl task. */
export function issueFirecrawlTaskToken(taskId: string) {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  return issueAgentTaskToken("firecrawl", taskId);
}

/** Verifies that a task token was signed by this server and has not expired. */
export function verifyFirecrawlTaskToken(taskId: string, token: unknown) {
  return verifyAgentTaskToken("firecrawl", taskId, token);
}
