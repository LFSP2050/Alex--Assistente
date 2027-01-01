import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { getD1PrivateStore } from "./d1-runtime.ts";
import type { ConfirmableAction } from "./action-confirmation.ts";

type Proposal = {
  id: string; owner: string; action: ConfirmableAction; payload: Record<string, unknown>;
  token: string; summary: string; status: "pending" | "consumed"; createdAt: number; expiresAt: number;
};
function encryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET não está configurado corretamente.");
  return createHash("sha256").update(secret).digest();
}
function ownerHash(owner: string) { return createHash("sha256").update(owner).digest("hex"); }
function encrypt(proposal: Proposal) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(proposal), "utf8"), cipher.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), data: data.toString("base64url") });
}
function decrypt(value: string): Proposal {
  const envelope = JSON.parse(value) as { v?: number; iv?: string; tag?: string; data?: string };
  if (envelope.v !== 1 || !envelope.iv || !envelope.tag || !envelope.data) throw new Error("Proposta privada inválida.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(envelope.iv, "base64url"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
  const clear = Buffer.concat([decipher.update(Buffer.from(envelope.data, "base64url")), decipher.final()]);
  const item = JSON.parse(clear.toString("utf8")) as Proposal;
  if (!item || typeof item.id !== "string" || typeof item.owner !== "string" || typeof item.action !== "string" ||
      !item.payload || typeof item.payload !== "object" || typeof item.token !== "string" || typeof item.summary !== "string" ||
      !["pending", "consumed"].includes(item.status) || !Number.isSafeInteger(item.createdAt) || !Number.isSafeInteger(item.expiresAt)) {
    throw new Error("Proposta privada malformada.");
  }
  return item;
}
function keyFor(owner: string, id: string) { return "alex/private/action-proposals/" + ownerHash(owner) + "/" + id; }
function privateStore() {
  const d1 = getD1PrivateStore();
  if (!d1) throw new Error("O armazenamento privado D1 não está disponível.");
  return d1;
}
export async function createActionProposal(input: { owner: string; action: ConfirmableAction; payload: Record<string, unknown>; token: string; summary: string }) {
  const now = Date.now();
  const proposal: Proposal = { id: randomUUID(), ...input, status: "pending", createdAt: now, expiresAt: now + 5 * 60_000 };
  if (!input.owner || !input.token || !input.summary) throw new Error("Proposta incompleta.");
  if (!await privateStore().createOnly(keyFor(input.owner, proposal.id), encrypt(proposal))) throw new Error("Não foi possível guardar a proposta privada.");
  return { id: proposal.id, expiresAt: proposal.expiresAt };
}
export async function listPendingActionProposals(owner: string) {
  const prefix = "alex/private/action-proposals/" + ownerHash(owner) + "/";
  const records = await privateStore().listPrefix(prefix, 100, undefined, true);
  const now = Date.now();
  const found: Proposal[] = [];
  for (const record of records) {
    const item = decrypt(record.value);
    if (item.owner !== owner) continue;
    if (item.status !== "pending" || item.expiresAt <= now) {
      await privateStore().delete(record.key, record.version);
      continue;
    }
    found.push(item);
  }
  found.sort((a, b) => b.createdAt - a.createdAt);
  found.splice(20);
  return found.map(({ id, action, payload, token, summary, expiresAt }) => ({ id, action, payload, token, summary, expiresAt }));
}
export async function consumeStoredActionProposal(id: unknown, action: ConfirmableAction, payload: Record<string, unknown>, token: unknown, owner: string) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id) || typeof token !== "string" || !owner) return false;
  const key = keyFor(owner, id);
  const record = await privateStore().read(key);
  if (!record) return false;
  const proposal = decrypt(record.value);
  if (proposal.id !== id || proposal.owner !== owner || proposal.action !== action || proposal.status !== "pending" ||
      proposal.expiresAt <= Date.now() || proposal.token !== token || JSON.stringify(proposal.payload) !== JSON.stringify(payload)) return false;
  proposal.status = "consumed";
  return privateStore().compareAndSwap(key, record.version, encrypt(proposal));
}
