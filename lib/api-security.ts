import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getD1PrivateStore } from "@/lib/d1-runtime";
const buckets = new Map<string, { count: number; resetAt: number }>();
export function requireSameOrigin(request: NextRequest): NextResponse | null {
  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin) return NextResponse.json({ error: "Pedido de origem não autorizado." }, { status: 403 });
  return null;
}
/** Per-instance fallback for local/Vercel. Cloudflare uses the atomic D1 counter below. */
export function enforceRateLimit(request: NextRequest, key: string, limit: number, windowMs: number): NextResponse | null {
  const now = Date.now(), ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const bucketKey = key + ":" + ip;
  let bucket = buckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + windowMs };
  bucket.count += 1; buckets.set(bucketKey, bucket);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    while (buckets.size > 5000) { const oldest = buckets.keys().next().value; if (oldest === undefined) break; buckets.delete(oldest); }
  }
  if (bucket.count > limit) return NextResponse.json({ error: "Demasiados pedidos. Aguarda um pouco e tenta novamente." }, { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))) } });
  return null;
}
/** Atomic fixed-window limiter shared by all Cloudflare Worker isolates through D1. */
export async function enforceDistributedRateLimit(request: NextRequest, key: string, limit: number, windowMs: number): Promise<NextResponse | null> {
  const d1 = getD1PrivateStore();
  if (!d1) return enforceRateLimit(request, key, limit, windowMs);
  const now = Date.now();
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipHash = createHash("sha256").update(ip).digest("hex").slice(0, 32);
  const windowStart = Math.floor(now / windowMs);
  try {
    const count = await d1.consumeRateLimit("api:" + key + ":" + ipHash, windowStart);
    if (count > limit) return NextResponse.json({ error: "Demasiados pedidos. Aguarda um pouco e tenta novamente." }, { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil(((windowStart + 1) * windowMs - now) / 1000))), "Cache-Control": "no-store" } });
    return null;
  } catch {
    return NextResponse.json({ error: "A proteção distribuída está temporariamente indisponível. A ação não foi executada." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
/** Reads bounded JSON and rejects oversized request bodies before parsing. */
export async function readBoundedJson(request: NextRequest, maxBytes: number): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("O pedido excede o tamanho permitido.");
  if (!request.body) throw new Error("Corpo do pedido em falta.");
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel(); throw new Error("O pedido excede o tamanho permitido."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
