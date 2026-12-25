import { getD1PrivateStore } from "./d1-runtime.ts";
import type { D1PrivateStore, PrivateRecord } from "./d1-private-store.ts";
import type { GoalEngineEvent } from "./autonomous-goal-engine.ts";

const encoder = new TextEncoder();
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PREFIX = "alex:goal-engine-events:";

export type StoredGoalEngineEvent = {
  runId: string;
  occurredAt: string;
  event: GoalEngineEvent;
};

function toHex(bytes: Uint8Array): string {
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
async function ownerHash(ownerId: string): Promise<string> {
  if (typeof ownerId !== "string" || !ownerId.trim() || ownerId.length > 512) throw new Error("Identidade do proprietário inválida.");
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(ownerId.trim().toLowerCase()))));
}
async function deriveKey(secret: string, hash: string, usages: KeyUsage[]): Promise<CryptoKey> {
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32) throw new Error("AUTH_SECRET tem de ter pelo menos 32 bytes.");
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("ALEX:goal-engine-events:v1"), info: encoder.encode(hash) },
    material, { name: "AES-GCM", length: 256 }, false, usages,
  );
}
function safeEvent(event: GoalEngineEvent): GoalEngineEvent {
  if (!event || typeof event !== "object") throw new Error("Evento do motor inválido.");
  if (event.type === "goal.finished") {
    if (!["completed", "partial", "failed", "needs_approval"].includes(event.status) ||
        !Number.isInteger(event.completedSteps) || event.completedSteps < 0 ||
        !Number.isInteger(event.totalSteps) || event.totalSteps < 1 || event.totalSteps > 8 ||
        event.completedSteps > event.totalSteps) throw new Error("Estado final do motor inválido.");
    return { type: event.type, status: event.status, completedSteps: event.completedSteps, totalSteps: event.totalSteps };
  }
  if (typeof event.stepId !== "string" || !/^[a-z][a-z0-9_-]{0,47}$/.test(event.stepId)) {
    throw new Error("Evento do motor inválido.");
  }
  switch (event.type) {
    case "step.started":
      if (!Number.isInteger(event.attempt) || event.attempt < 1 || event.attempt > 3) throw new Error("Tentativa do motor inválida.");
      return { type: event.type, stepId: event.stepId, attempt: event.attempt };
    case "step.retrying":
      if (!Number.isInteger(event.attempt) || event.attempt < 1 || event.attempt > 3 || typeof event.reason !== "string") throw new Error("Evento de repetição inválido.");
      return { type: event.type, stepId: event.stepId, attempt: event.attempt, reason: event.reason.slice(0, 300) };
    case "step.verified":
      if (typeof event.evidence !== "string") throw new Error("Evidência do motor inválida.");
      return { type: event.type, stepId: event.stepId, evidence: event.evidence.slice(0, 300) };
    case "step.failed":
      if (typeof event.reason !== "string") throw new Error("Motivo de falha inválido.");
      return { type: event.type, stepId: event.stepId, reason: event.reason.slice(0, 300) };
    case "approval.required":
      if (typeof event.capability !== "string" || !/^[a-z][a-z0-9_.-]{1,63}$/.test(event.capability)) throw new Error("Capacidade de aprovação inválida.");
      return { type: event.type, stepId: event.stepId, capability: event.capability };
    default:
      throw new Error("Tipo de evento do motor desconhecido.");
  }
}

export function createGoalEngineEventStore(store: Pick<D1PrivateStore, "createOnly" | "listPrefix">, secret: string) {
  if (!store || typeof store.createOnly !== "function" || typeof store.listPrefix !== "function") throw new Error("Armazenamento D1 indisponível.");
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32) throw new Error("AUTH_SECRET tem de ter pelo menos 32 bytes.");

  return {
    async append(ownerId: string, runId: string, event: GoalEngineEvent): Promise<void> {
      if (!RUN_ID.test(runId)) throw new Error("Identificador de execução inválido.");
      const hash = await ownerHash(ownerId);
      const key = await deriveKey(secret, hash, ["encrypt"]);
      const safe = safeEvent(event);
      const occurredAt = new Date().toISOString();
      const plaintext = encoder.encode(JSON.stringify({ schemaVersion: 1, ownerHash: hash, runId, occurredAt, event: safe }));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const additionalData = encoder.encode("ALEX:goal-engine-event:v1:" + hash + ":" + runId);
      const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: toArrayBuffer(additionalData), tagLength: 128 },
        key,
        toArrayBuffer(plaintext),
      );
      const recordKey = PREFIX + hash + ":" + runId + ":" + String(Date.now()).padStart(13, "0") + ":" + crypto.randomUUID();
      const saved = await store.createOnly(recordKey, "v1." + toBase64(iv) + "." + toBase64(new Uint8Array(encrypted)));
      if (!saved) throw new Error("Não foi possível confirmar a gravação do checkpoint do motor.");
    },

    async list(ownerId: string, runId: string, limit = 100): Promise<StoredGoalEngineEvent[]> {
      if (!RUN_ID.test(runId)) throw new Error("Identificador de execução inválido.");
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Limite de histórico inválido.");
      const hash = await ownerHash(ownerId);
      const key = await deriveKey(secret, hash, ["decrypt"]);
      const prefix = PREFIX + hash + ":" + runId + ":";
      const records: PrivateRecord[] = await store.listPrefix(prefix, limit, undefined, true);
      const events: StoredGoalEngineEvent[] = [];
      for (const record of records) {
        const parts = record.value.split(".");
        if (parts.length !== 3 || parts[0] !== "v1") throw new Error("Formato de checkpoint cifrado inválido.");
        const iv = fromBase64(parts[1]);
        if (iv.byteLength !== 12) throw new Error("IV do checkpoint inválido.");
        const additionalData = encoder.encode("ALEX:goal-engine-event:v1:" + hash + ":" + runId);
        const plaintext = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: toArrayBuffer(additionalData), tagLength: 128 },
          key,
          toArrayBuffer(fromBase64(parts[2])),
        );
        const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
        if (!parsed || parsed.schemaVersion !== 1 || parsed.ownerHash !== hash || parsed.runId !== runId ||
            typeof parsed.occurredAt !== "string" || !Number.isFinite(Date.parse(parsed.occurredAt))) {
          throw new Error("Checkpoint do motor não corresponde à execução autenticada.");
        }
        events.push({ runId, occurredAt: parsed.occurredAt, event: safeEvent(parsed.event) });
      }
      return events.sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
    },
  };
}

export async function persistGoalEngineEvent(ownerId: string, runId: string, event: GoalEngineEvent): Promise<void> {
  const store = getD1PrivateStore();
  if (!store) throw new Error("A persistência cifrada do motor requer o D1 do Cloudflare.");
  await createGoalEngineEventStore(store, process.env.AUTH_SECRET || "").append(ownerId, runId, event);
}
export async function listGoalEngineEvents(ownerId: string, runId: string, limit = 100): Promise<StoredGoalEngineEvent[]> {
  const store = getD1PrivateStore();
  if (!store) throw new Error("O histórico do motor requer o D1 do Cloudflare.");
  return createGoalEngineEventStore(store, process.env.AUTH_SECRET || "").list(ownerId, runId, limit);
}
