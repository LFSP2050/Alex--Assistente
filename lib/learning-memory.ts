import { createHash } from "node:crypto";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { unseal } from "@/lib/google-auth";

type LearningType = "correction" | "success" | "failure" | "preference";
type LearningPayload = { title: string; detail: string; source: string; confidence: "user_confirmed"; createdAt: string };
type LearningEnvelope = { type?: LearningType; sealed?: string };

const VALID_TYPES = new Set<LearningType>(["correction", "success", "failure", "preference"]);
const STOP_WORDS = new Set(["para", "como", "quando", "onde", "porque", "sobre", "quero", "podes", "pode", "ajuda", "alex", "esta", "isso", "mais", "muito", "uma", "umas", "uns", "que", "com", "sem", "por", "dos", "das", "the", "and", "for", "with"]);

function ownerHash(owner: string) {
  return createHash("sha256").update(owner).digest("hex");
}
function terms(value: string) {
  return new Set(value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .split(/[^a-z0-9]+/).filter(word => word.length >= 4 && !STOP_WORDS.has(word)));
}

/** Retrieves only explicitly user-confirmed memories relevant to the current turn. */
export async function retrieveLearningContext(owner: string | null, message: string, limit = 5): Promise<string> {
  const store = getD1PrivateStore();
  if (!store || !owner || !message.trim()) return "";
  try {
    const records = await store.listPrefix("learning:" + ownerHash(owner) + ":", 50, undefined, true);
    const queryTerms = terms(message);
    if (!queryTerms.size) return "";
    const candidates = records.flatMap(record => {
      let envelope: LearningEnvelope;
      try { envelope = JSON.parse(record.value) as LearningEnvelope; } catch { return []; }
      if (!envelope || !VALID_TYPES.has(envelope.type as LearningType) || typeof envelope.sealed !== "string") return [];
      const payload = unseal<LearningPayload>(envelope.sealed);
      if (!payload || payload.confidence !== "user_confirmed" || typeof payload.title !== "string" ||
          typeof payload.detail !== "string" || typeof payload.createdAt !== "string") return [];
      const memoryTerms = terms(payload.title + " " + payload.detail);
      const overlap = [...queryTerms].filter(term => memoryTerms.has(term)).length;
      return overlap ? [{ type: envelope.type as LearningType, title: payload.title, detail: payload.detail, createdAt: payload.createdAt, score: overlap }] : [];
    });
    candidates.sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt));
    return candidates.slice(0, Math.max(1, Math.min(5, limit)))
      .map(item => "- [" + item.type + "] " + item.title + ": " + item.detail)
      .join("\n");
  } catch {
    // Learning storage must never break ordinary chat; no memory is injected on failure.
    return "";
  }
}


/** Lists only owner-scoped, explicitly confirmed learning records for read-only display. */
export async function listLearningMemories(owner: string | null, limit = 50): Promise<Array<{ type: LearningType; title: string; detail: string; createdAt: string }>> {
  const store = getD1PrivateStore();
  if (!store || !owner) return [];
  try {
    const records = await store.listPrefix("learning:" + ownerHash(owner) + ":", Math.max(1, Math.min(50, limit)), undefined, true);
    return records.flatMap(record => {
      let envelope: LearningEnvelope;
      try { envelope = JSON.parse(record.value) as LearningEnvelope; } catch { return []; }
      if (!envelope || !VALID_TYPES.has(envelope.type as LearningType) || typeof envelope.sealed !== "string") return [];
      const payload = unseal<LearningPayload>(envelope.sealed);
      if (!payload || payload.confidence !== "user_confirmed" || typeof payload.title !== "string" ||
          typeof payload.detail !== "string" || typeof payload.createdAt !== "string") return [];
      return [{ type: envelope.type as LearningType, title: payload.title, detail: payload.detail, createdAt: payload.createdAt }];
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}
