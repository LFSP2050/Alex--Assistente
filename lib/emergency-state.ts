import { createHash } from "node:crypto";
import { getD1PrivateStore } from "@/lib/d1-runtime";

const STATE_KEY = "alex/system/emergency-state";
const AUDIT_PREFIX = "alex/system/emergency-audit/";

export type EmergencyState = {
  status: "active" | "suspended";
  updatedAt: string | null;
  reason: string | null;
  actorHash: string | null;
  corrupt?: boolean;
  version: number | null;
};

function actorHash(subject: string) {
  return createHash("sha256").update(subject).digest("hex").slice(0, 24);
}

export async function readEmergencyState(): Promise<EmergencyState> {
  const store = getD1PrivateStore();
  if (!store) throw new Error("Emergency state storage is unavailable.");
  const record = await store.read(STATE_KEY);
  if (!record) return { status: "active", updatedAt: null, reason: null, actorHash: null, version: null };
  try {
    const value = JSON.parse(record.value) as Partial<EmergencyState>;
    if ((value.status !== "active" && value.status !== "suspended") ||
        typeof value.updatedAt !== "string" ||
        (value.reason !== null && typeof value.reason !== "string") ||
        (value.actorHash !== null && typeof value.actorHash !== "string")) {
      return { status: "suspended", updatedAt: record.updatedAt, reason: "invalid_state", actorHash: null, corrupt: true, version: record.version };
    }
    return {
      status: value.status,
      updatedAt: value.updatedAt,
      reason: value.reason ?? null,
      actorHash: value.actorHash ?? null,
      version: record.version,
    };
  } catch {
    return { status: "suspended", updatedAt: record.updatedAt, reason: "invalid_state", actorHash: null, corrupt: true, version: record.version };
  }
}

export async function setEmergencyState(
  status: "active" | "suspended",
  subject: string,
  reason: string,
  expectedVersion: number | null,
) {
  const store = getD1PrivateStore();
  if (!store) throw new Error("Emergency state storage is unavailable.");
  const now = new Date().toISOString();
  const hash = actorHash(subject);
  const auditKey = AUDIT_PREFIX + now.replace(/[^0-9]/g, "") + "-" + crypto.randomUUID();
  const auditCreated = await store.createOnly(auditKey, JSON.stringify({
    action: status === "suspended" ? "suspend_requested" : "reactivate_requested",
    at: now,
    actorHash: hash,
    reason: reason.slice(0, 240),
  }));
  if (!auditCreated) throw new Error("Emergency audit event could not be reserved.");

  const nextValue = JSON.stringify({
    status,
    updatedAt: now,
    reason: reason.slice(0, 240),
    actorHash: hash,
  });
  const changed = await store.compareAndSwap(STATE_KEY, expectedVersion, nextValue);
  if (!changed) throw new Error("Emergency state changed concurrently; refusing to overwrite it.");
  const verified = await store.read(STATE_KEY);
  if (!verified || verified.value !== nextValue) throw new Error("Emergency state write could not be verified.");
  return { status, updatedAt: now };
}
