import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { put } from "@vercel/blob";
import { getD1PrivateStore } from "./d1-runtime.ts";

export type ConfirmableAction =
  | "calendar.create"
  | "calendar.update"
  | "calendar.delete"
  | "task.create"
  | "task.complete"
  | "todoist.create"
  | "todoist.complete"
  | "todoist.update"
  | "metricool.post.create"
  | "home.service";

type ConfirmationClaims = {
  v: 1;
  action: ConfirmableAction;
  owner: string;
  payloadHash: string;
  nonce: string;
  expiresAt: number;
};

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET não está configurado corretamente.");
  return value;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return "{" + Object.keys(record).sort().map(key => JSON.stringify(key) + ":" + stable(record[key])).join(",") + "}";
  }
  return JSON.stringify(value) ?? "null";
}

function digest(value: unknown) {
  return createHash("sha256").update(stable(value)).digest("base64url");
}

function sign(value: string) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

export function issueActionConfirmation(action: ConfirmableAction, payload: unknown, owner: string) {
  if (!owner) throw new Error("Não foi possível identificar o proprietário da sessão.");
  const claims: ConfirmationClaims = {
    v: 1,
    action,
    owner,
    payloadHash: digest(payload),
    nonce: randomBytes(24).toString("base64url"),
    expiresAt: Date.now() + 5 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return encoded + "." + sign(encoded);
}

/**
 * Validates a short-lived, owner-bound, payload-bound confirmation and consumes
 * its nonce using a create-only private Blob write. If storage is unavailable,
 * the operation fails closed. A token can authorize at most one write attempt.
 */
export async function consumeActionConfirmationWithStore(
  token: unknown,
  action: ConfirmableAction,
  payload: unknown,
  owner: string,
  createOnly: (path: string, value: string) => Promise<void>,
): Promise<boolean> {
  if (typeof token !== "string" || token.length > 4096 || !owner) return false;
  const [encoded, suppliedSignature, extra] = token.split(".");
  if (!encoded || !suppliedSignature || extra) return false;
  const expected = sign(encoded);
  const a = Buffer.from(suppliedSignature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;

  let claims: ConfirmationClaims;
  try {
    claims = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ConfirmationClaims;
  } catch {
    return false;
  }
  if (
    !claims ||
    typeof claims !== "object" ||
    Array.isArray(claims) ||
    claims.v !== 1 ||
    claims.action !== action ||
    typeof claims.owner !== "string" ||
    claims.owner.length === 0 ||
    claims.owner !== owner ||
    typeof claims.payloadHash !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(claims.payloadHash) ||
    claims.payloadHash !== digest(payload) ||
    typeof claims.nonce !== "string" ||
    !/^[A-Za-z0-9_-]{32}$/.test(claims.nonce) ||
    !Number.isSafeInteger(claims.expiresAt) ||
    claims.expiresAt <= Date.now() ||
    claims.expiresAt > Date.now() + 5 * 60 * 1000
  ) return false;

  const path = "alex/private/action-confirmations/used/" + claims.nonce + ".json";
  await createOnly(path, JSON.stringify({ usedAt: new Date().toISOString(), action }));
  return true;
}

export async function consumeActionConfirmation(
  token: unknown,
  action: ConfirmableAction,
  payload: unknown,
  owner: string,
): Promise<boolean> {
  const d1 = getD1PrivateStore();
  if (d1) {
    return consumeActionConfirmationWithStore(token, action, payload, owner, async (path, value) => {
      const created = await d1.createOnly(path, value);
      if (!created) throw new Error("Action confirmation has already been consumed.");
    });
  }

  return consumeActionConfirmationWithStore(token, action, payload, owner, async (path, value) => {
    await put(path, value, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });
  });
}
