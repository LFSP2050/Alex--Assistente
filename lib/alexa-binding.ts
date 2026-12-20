import type { D1PrivateStore } from "./d1-private-store.ts";

export type AlexaBinding = { userId: string; ownerEmail: string; skillId: string; pairedAt: string };
const RECORD_KEY = "alex/private/alexa-user-binding.json";

function isBinding(value: unknown): value is AlexaBinding {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.userId === "string" && item.userId.length >= 20 && item.userId.length <= 512 &&
    typeof item.ownerEmail === "string" && item.ownerEmail.length <= 320 &&
    typeof item.skillId === "string" && item.skillId.length <= 256 &&
    typeof item.pairedAt === "string" && Number.isFinite(Date.parse(item.pairedAt));
}

export async function readAlexaBinding(store: Pick<D1PrivateStore, "read">, unseal: <T>(value: string) => T | null): Promise<AlexaBinding | null> {
  const record = await store.read(RECORD_KEY);
  if (!record) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(record.value); } catch { throw new Error("Registo de associação Alexa inválido; não será substituído."); }
  const sealed = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).sealed : null;
  const binding = typeof sealed === "string" ? unseal<AlexaBinding>(sealed) : null;
  if (!isBinding(binding)) throw new Error("Registo de associação Alexa inválido; não será substituído.");
  return binding;
}

export async function createAlexaBinding(store: Pick<D1PrivateStore, "createOnly">, binding: AlexaBinding, seal: (value: AlexaBinding) => string): Promise<boolean> {
  if (!isBinding(binding)) throw new Error("Dados de associação Alexa inválidos.");
  return store.createOnly(RECORD_KEY, JSON.stringify({ sealed: seal(binding), updatedAt: new Date().toISOString() }));
}
