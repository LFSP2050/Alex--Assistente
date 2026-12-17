import { NextRequest } from "next/server";

export type BoundedJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string };

/** Reads a JSON request with a hard byte ceiling, including chunked bodies. */
export async function readBoundedJson(request: NextRequest, maxBytes: number): Promise<BoundedJsonResult> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0) return { ok: false, status: 400, error: "Tamanho do pedido inválido." };
    if (length > maxBytes) return { ok: false, status: 413, error: "O pedido excede o tamanho permitido." };
  }
  if (!request.body) return { ok: false, status: 400, error: "Corpo do pedido em falta." };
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
        return { ok: false, status: 413, error: "O pedido excede o tamanho permitido." };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Não foi possível ler o corpo do pedido." };
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, data: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400, error: "O corpo do pedido não contém JSON válido." };
  }
}
