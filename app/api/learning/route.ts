import { randomBytes, createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, seal, unseal } from "@/lib/google-auth";
import { getTodoistSessionOrPersistent } from "@/lib/todoist-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LearningType = "correction" | "success" | "failure" | "preference";
type LearningPayload = { title: string; detail: string; source: string; confidence: "user_confirmed"; createdAt: string };
const TYPES = new Set<LearningType>(["correction", "success", "failure", "preference"]);
const MAX_TEXT = 1200;

async function ownerId(request: NextRequest) {
  const google = await getGoogleSessionOrPersistent(request);
  if (!google) return null;
  const todoist = await getTodoistSessionOrPersistent(request);
  if (todoist && todoist.owner_email.trim().toLowerCase() !== google.email.trim().toLowerCase()) return null;
  const owner = google.sub;
  return owner ? createHash("sha256").update(owner).digest("hex") : null;
}
function unsafeContent(value: string) {
  return /(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|palavra[- ]?passe)\s*[:=])/i.test(value);
}
function responseError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Owner-scoped, encrypted learning journal. Only explicit user feedback is stored. */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "learning-write", 10, 60_000);
  if (limited) return limited;
  const owner = await ownerId(request);
  if (!owner) return responseError("Liga uma conta Google ou Todoist para guardar aprendizagem.", 401);
  const store = getD1PrivateStore();
  if (!store) return responseError("A memória de aprendizagem persistente só está disponível no Worker Cloudflare.", 503);

  try {
    const body = await readBoundedJson(request, 5_000) as Record<string, unknown>;
    const type = body?.type as LearningType;
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const detail = typeof body?.detail === "string" ? body.detail.trim() : "";
    const source = typeof body?.source === "string" ? body.source.trim() : "user_feedback";
    if (!TYPES.has(type) || !title || title.length > 180 || !detail || detail.length > MAX_TEXT || source.length > 80) {
      return responseError("Feedback inválido. Indica tipo, título e descrição (máximo 1.200 caracteres).", 400);
    }
    if (unsafeContent(title) || unsafeContent(detail)) return responseError("Não guardo palavras-passe, tokens ou chaves. Remove credenciais do texto e tenta novamente.", 400);

    const createdAt = new Date().toISOString();
    const eventId = randomBytes(18).toString("base64url");
    const payload: LearningPayload = { title, detail, source, confidence: "user_confirmed", createdAt };
    const key = "learning:" + owner + ":" + createdAt + ":" + eventId;
    await store.createOnly(key, JSON.stringify({ type, sealed: seal(payload) }));
    const verified = await store.read(key);
    if (!verified) return responseError("Não foi possível verificar a gravação da aprendizagem.", 503);
    return NextResponse.json({ saved: true, eventId, type, createdAt, confidence: "user_confirmed" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return responseError("Não foi possível guardar a aprendizagem em segurança.", 503);
  }
}

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "learning-read", 30, 60_000);
  if (limited) return limited;
  const owner = await ownerId(request);
  if (!owner) return responseError("Liga uma conta Google ou Todoist para consultar a memória de aprendizagem.", 401);
  const store = getD1PrivateStore();
  if (!store) return responseError("A memória de aprendizagem persistente só está disponível no Worker Cloudflare.", 503);
  try {
    const records = await store.listPrefix("learning:" + owner + ":", 50, undefined, true);
    const events = records.map((record) => {
      let envelope: { type?: LearningType; sealed?: string };
      try { envelope = JSON.parse(record.value); } catch { return null; }
      if (!envelope || !TYPES.has(envelope.type as LearningType) || typeof envelope.sealed !== "string") return null;
      const payload = unseal<LearningPayload>(envelope.sealed);
      if (!payload || payload.confidence !== "user_confirmed") return null;
      return { type: envelope.type, ...payload };
    }).filter(Boolean).sort((a, b) => (b?.createdAt || "").localeCompare(a?.createdAt || ""));
    return NextResponse.json({ events, count: events.length }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return responseError("Não foi possível consultar a memória de aprendizagem.", 503);
  }
}
