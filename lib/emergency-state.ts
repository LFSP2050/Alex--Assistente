import { createHash } from "node:crypto";
import { getD1PrivateStore } from "./d1-runtime.ts";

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
  // A missing control record must never silently reactivate the application.
  // Migration 0003 seeds the initial active record; any later disappearance is fail-closed.
  if (!record) {
    return { status: "suspended", updatedAt: null, reason: "missing_state", actorHash: null, corrupt: true, version: null };
  }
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

export async function assertEmergencyActive() {
  const state = await readEmergencyState();
  if (state.status !== "active") throw new Error("ALEX emergency suspension is active; refusing further work.");
  return state;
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
    action: status === "suspended" ? "suspend_attempted" : "reactivate_attempted",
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
  const outcomeAt = new Date().toISOString();
  const outcomeKey = AUDIT_PREFIX + outcomeAt.replace(/[^0-9]/g, "") + "-" + crypto.randomUUID();
  const outcomeCreated = await store.createOnly(outcomeKey, JSON.stringify({
    action: changed ? (status === "suspended" ? "suspended" : "reactivated") : "state_change_rejected",
    at: outcomeAt,
    actorHash: hash,
    reason: reason.slice(0, 240),
  }));
  if (!outcomeCreated) throw new Error("Emergency outcome audit event could not be recorded.");
  if (!changed) throw new Error("Emergency state changed concurrently; refusing to overwrite it.");
  const verified = await store.read(STATE_KEY);
  if (!verified || verified.value !== nextValue) throw new Error("Emergency state write could not be verified.");
  return { status, updatedAt: now };
}
