import type { DevelopmentTaskState, DevelopmentTaskStore } from "./development-agent.ts";

type Statement = {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
};
type Database = { prepare(sql: string): Statement };
type StoredTask = { owner_hash: string; task_id: string; ciphertext: string; version: number; expires_at: string };

const encoder = new TextEncoder();
const MAX_STATE_BYTES = 256_000;
const DEFAULT_TTL_DAYS = 30;

/** Stable pseudonymous owner identity for Workflow payloads; never pass a Google subject to Workflow. */
export async function deriveDevelopmentOwnerKey(secret: string, ownerId: string): Promise<string> {
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32 ||
      typeof ownerId !== "string" || !ownerId.trim() || ownerId.length > 512) {
    throw new Error("Não foi possível derivar a identidade privada da tarefa.");
  }
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode("ALEX:development-workflow-owner:v1:" + ownerId.trim().toLowerCase()));
  return [...new Uint8Array(signature)].map(value => value.toString(16).padStart(2, "0")).join("");
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function ownerHash(ownerId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(ownerId.trim().toLowerCase()));
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}
async function encryptionKey(secret: string, owner: string): Promise<CryptoKey> {
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32) {
    throw new Error("AUTH_SECRET tem de ter pelo menos 32 bytes para cifrar tarefas.");
  }
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("ALEX-development-tasks-v1"), info: encoder.encode("owner-scoped-task-state:" + owner) },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}
function associatedData(owner: string, taskId: string): Uint8Array {
  return encoder.encode("ALEX:development-task:v1:" + owner + ":" + taskId);
}
async function seal(state: DevelopmentTaskState, owner: string, taskId: string, key: CryptoKey): Promise<string> {
  const plain = encoder.encode(JSON.stringify(state));
  if (plain.byteLength > MAX_STATE_BYTES) throw new Error("Estado da tarefa excede o limite permitido.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: toArrayBuffer(associatedData(owner, taskId)), tagLength: 128 }, key, toArrayBuffer(plain));
  return "v1." + toBase64(iv) + "." + toBase64(new Uint8Array(encrypted));
}
async function unseal(value: string, owner: string, taskId: string, key: CryptoKey): Promise<DevelopmentTaskState> {
  const parts = value.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("Formato da tarefa cifrada inválido.");
  const plain = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: toArrayBuffer(fromBase64(parts[1])), additionalData: toArrayBuffer(associatedData(owner, taskId)), tagLength: 128
  }, key, toArrayBuffer(fromBase64(parts[2])));
  const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)) as DevelopmentTaskState;
  if (!parsed || parsed.schemaVersion !== 1 || parsed.taskId !== taskId || typeof parsed.ownerId !== "string" || parsed.ownerId.length < 1 ||
      parsed.status === undefined || !Array.isArray(parsed.messages)) throw new Error("Estado da tarefa cifrada inválido.");
  return parsed;
}

/** D1 task store: owner-scoped keys, AES-256-GCM state encryption and atomic CAS. */
export function createD1DevelopmentTaskStore(db: Database, secret: string, options: { ttlDays?: number } = {}): DevelopmentTaskStore {
  if (!db || typeof db.prepare !== "function") throw new Error("ALEX_DB não está configurada.");
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32) throw new Error("AUTH_SECRET tem de ter pelo menos 32 bytes para cifrar tarefas.");
  const ttlDays = options.ttlDays ?? DEFAULT_TTL_DAYS;
  if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > 90) throw new Error("Prazo de retenção inválido.");
  async function identity(taskId: string, ownerId: string) {
    if (!/^[a-zA-Z0-9_-]{16,64}$/.test(taskId) || typeof ownerId !== "string" || !ownerId.trim() || ownerId.length > 512) {
      throw new Error("Identidade da tarefa inválida.");
    }
    const owner = await ownerHash(ownerId);
    return { taskId, owner, key: await encryptionKey(secret, owner) };
  }
  return {
    async load(taskId, ownerId) {
      const id = await identity(taskId, ownerId);
      const row = await db.prepare("SELECT owner_hash, task_id, ciphertext, version, expires_at FROM alex_development_tasks WHERE owner_hash = ?1 AND task_id = ?2 AND expires_at > ?3")
        .bind(id.owner, id.taskId, new Date().toISOString()).first<StoredTask>();
      if (!row) return null;
      if (row.owner_hash !== id.owner || row.task_id !== id.taskId || typeof row.ciphertext !== "string" ||
          !Number.isSafeInteger(row.version) || row.version < 1 || typeof row.expires_at !== "string") {
        throw new Error("Registo D1 da tarefa inválido.");
      }
      const state = await unseal(row.ciphertext, id.owner, id.taskId, id.key);
      if (state.ownerId.trim().toLowerCase() !== ownerId.trim().toLowerCase()) throw new Error("A tarefa não pertence ao utilizador autenticado.");
      return { state, version: row.version };
    },
    async create(state) {
      const id = await identity(state.taskId, state.ownerId);
      const ciphertext = await seal(state, id.owner, id.taskId, id.key);
      const expiresAt = new Date(Date.now() + ttlDays * 86_400_000).toISOString();
      const result = await db.prepare("INSERT OR IGNORE INTO alex_development_tasks (owner_hash, task_id, ciphertext, version, expires_at, updated_at) VALUES (?1, ?2, ?3, 1, ?4, ?5)")
        .bind(id.owner, id.taskId, ciphertext, expiresAt, new Date().toISOString()).run();
      return result.meta?.changes === 1;
    },
    async compareAndSwap(taskId, ownerId, version, state) {
      const id = await identity(taskId, ownerId);
      if (!Number.isSafeInteger(version) || version < 1 || state.taskId !== taskId ||
          state.ownerId.trim().toLowerCase() !== ownerId.trim().toLowerCase()) throw new Error("Versão ou identidade da tarefa inválida.");
      const ciphertext = await seal(state, id.owner, id.taskId, id.key);
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + ttlDays * 86_400_000).toISOString();
      const result = await db.prepare("UPDATE alex_development_tasks SET ciphertext = ?1, version = version + 1, expires_at = ?2, updated_at = ?3 WHERE owner_hash = ?4 AND task_id = ?5 AND version = ?6 AND expires_at > ?3")
        .bind(ciphertext, expiresAt, now, id.owner, id.taskId, version).run();
      return result.meta?.changes === 1;
    }
  };
}
