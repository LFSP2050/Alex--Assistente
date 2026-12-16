import { NextRequest, NextResponse } from "next/server";

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Rejects browser mutations that do not originate from this exact application origin. */
export function requireSameOrigin(request: NextRequest): NextResponse | null {
  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Pedido de origem não autorizado." }, { status: 403 });
  }
  return null;
}

/**
 * Best-effort per-instance rate limit. This is a defence-in-depth measure,
 * not a substitute for a shared edge/WAF rate limiter in serverless deployments.
 */
export function enforceRateLimit(request: NextRequest, key: string, limit: number, windowMs: number): NextResponse | null {
  const now = Date.now();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const bucketKey = key + ":" + ip;
  let bucket = buckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + windowMs };
  bucket.count += 1;
  buckets.set(bucketKey, bucket);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    while (buckets.size > 5000) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }
  if (bucket.count > limit) {
    return NextResponse.json({ error: "Demasiados pedidos. Aguarda um pouco e tenta novamente." }, {
      status: 429,
      headers: { "Retry-After": String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))) },
    });
  }
  return null;
}

/** Reads bounded JSON and rejects oversized request bodies before parsing. */
export async function readBoundedJson(request: NextRequest, maxBytes: number): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("O pedido excede o tamanho permitido.");
  if (!request.body) throw new Error("Corpo do pedido em falta.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("O pedido excede o tamanho permitido.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
