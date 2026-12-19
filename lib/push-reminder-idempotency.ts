import { createHash } from "node:crypto";
import { getD1PrivateStore } from "./d1-runtime.ts";

type PutOptions = {
  access: "private";
  addRandomSuffix: false;
  allowOverwrite: false;
  contentType: "application/json";
};

type PutReservation = (
  pathname: string,
  body: string,
  options: PutOptions,
) => Promise<unknown>;

type CreateOnlyStore = {
  createOnly(pathname: string, value: string): Promise<boolean>;
};

export function isPushReminderRuntimeEnabled(hasD1Store: boolean, vercelEnv: string | undefined) {
  return hasD1Store || vercelEnv === "production";
}

function isAlreadyReserved(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  return value.status === 409 || value.statusCode === 409 || value.code === "blob_conflict";
}

/**
 * Atomically claims one reminder before attempting delivery.
 * Cloudflare uses D1 create-only writes; Vercel retains private Blob claims.
 * A claim is intentionally permanent: this guarantees at-most-once attempts,
 * at the cost of not retrying a delivery that fails after the claim.
 */
export async function reservePushReminderWithStore(
  reminderKey: string,
  putReservation: PutReservation,
  d1Store: CreateOnlyStore | null = getD1PrivateStore(),
): Promise<boolean> {
  if (typeof reminderKey !== "string" || reminderKey.length < 1 || reminderKey.length > 2_000) {
    throw new Error("Chave de lembrete inválida.");
  }

  const digest = createHash("sha256").update(reminderKey).digest("hex");
  const value = JSON.stringify({ keyHash: digest, claimedAt: new Date().toISOString() });

  if (d1Store) {
    return d1Store.createOnly(
      `alex/private/push-reminder-reservations/cloudflare/${digest}.json`,
      value,
    );
  }

  const environment = process.env.VERCEL_ENV === "production" ? "production" : "preview";
  const pathname = `alex/private/push-reminder-reservations/${environment}/${digest}.json`;

  try {
    await putReservation(pathname, value, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });
    return true;
  } catch (error) {
    if (isAlreadyReserved(error)) return false;
    throw error;
  }
}
