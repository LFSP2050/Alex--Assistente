import { createHash } from "node:crypto";
import { seal, unseal } from "@/lib/google-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { defaultBusinessSettings, validateBusinessSettings } from "./business-manager-core.ts";

export type BusinessProductDraft = {
  id: string;
  title: string;
  description: string;
  status: "draft" | "review";
  createdAt: string;
};

export type BusinessManagerState = {
  version: 2;
  settings: ReturnType<typeof defaultBusinessSettings>;
  idea: string;
  plan: string;
  planUpdatedAt: string | null;
  products: BusinessProductDraft[];
  updatedAt: string;
};

const KEY_PREFIX = "alex/business-manager/v1/";

function recordKey(owner: string) {
  const normalized = owner.trim().toLowerCase();
  if (!normalized || normalized.length > 320) throw new Error("Conta proprietária inválida.");
  const digest = createHash("sha256").update(normalized).digest("hex");
  return KEY_PREFIX + digest;
}

export function emptyBusinessState(): BusinessManagerState {
  return {
    version: 2,
    settings: defaultBusinessSettings(),
    idea: "Criar um guia digital prático para ajudar a organizar a casa em 30 minutos, com checklists e planos simples.",
    plan: "",
    planUpdatedAt: null,
    products: [],
    updatedAt: new Date().toISOString(),
  };
}

function isLegacyBusinessState(value: unknown): value is {
  version: 1; idea: string; plan: string; planUpdatedAt: string | null;
  products: BusinessProductDraft[]; updatedAt: string;
} {
  if (!value || typeof value !== "object") return false;
  const item = value as any;
  return item.version === 1 && typeof item.idea === "string" &&
    typeof item.plan === "string" &&
    (item.planUpdatedAt === null || typeof item.planUpdatedAt === "string") &&
    Array.isArray(item.products) && item.products.length <= 100 &&
    item.products.every((product: any) => product && typeof product.id === "string" &&
      typeof product.title === "string" && typeof product.description === "string" &&
      (product.status === "draft" || product.status === "review") &&
      typeof product.createdAt === "string") &&
    typeof item.updatedAt === "string";
}

function isBusinessState(value: unknown): value is BusinessManagerState {
  if (!value || typeof value !== "object") return false;
  const item = value as BusinessManagerState;
  try { validateBusinessSettings(item.settings); } catch { return false; }
  return item.version === 2 &&
    typeof item.idea === "string" &&
    typeof item.plan === "string" &&
    (item.planUpdatedAt === null || typeof item.planUpdatedAt === "string") &&
    Array.isArray(item.products) &&
    item.products.length <= 100 &&
    item.products.every(product => product && typeof product.id === "string" &&
      typeof product.title === "string" && typeof product.description === "string" &&
      (product.status === "draft" || product.status === "review") &&
      typeof product.createdAt === "string") &&
    typeof item.updatedAt === "string";
}

export async function readBusinessState(owner: string): Promise<BusinessManagerState> {
  const store = getD1PrivateStore();
  if (!store) throw new Error("A base de dados privada do ALEX não está disponível nesta instalação.");
  const record = await store.read(recordKey(owner));
  if (!record) return emptyBusinessState();
  let envelope: { sealed?: unknown };
  try { envelope = JSON.parse(record.value) as { sealed?: unknown }; }
  catch { throw new Error("O registo privado do negócio está inválido; não foi alterado."); }
  if (typeof envelope.sealed !== "string") throw new Error("O registo privado do negócio não está cifrado corretamente.");
  const stored = unseal<unknown>(envelope.sealed);
  if (isBusinessState(stored)) return stored;
  if (isLegacyBusinessState(stored)) {
    return {
      version: 2,
      settings: defaultBusinessSettings(),
      idea: stored.idea,
      plan: stored.plan,
      planUpdatedAt: stored.planUpdatedAt,
      products: stored.products,
      updatedAt: stored.updatedAt,
    };
  }
  throw new Error("Os dados guardados do negócio não passaram a validação.");
}

export async function saveBusinessState(owner: string, state: BusinessManagerState): Promise<BusinessManagerState> {
  const store = getD1PrivateStore();
  if (!store) throw new Error("A base de dados privada do ALEX não está disponível nesta instalação.");
  if (!isBusinessState(state)) throw new Error("Os dados do negócio não passaram a validação.");
  const next = { ...state, updatedAt: new Date().toISOString() };
  await store.write(recordKey(owner), JSON.stringify({ sealed: seal(next) }));
  const verified = await readBusinessState(owner);
  if (verified.updatedAt !== next.updatedAt || verified.idea !== next.idea || verified.plan !== next.plan ||
      verified.products.length !== next.products.length || verified.settings.autonomyMode !== "full" ||
      verified.settings.capitalMode !== "revenue") {
    throw new Error("A gravação do negócio não pôde ser verificada.");
  }
  return verified;
}

export { validateProductDraft } from "./business-manager-core.ts";
