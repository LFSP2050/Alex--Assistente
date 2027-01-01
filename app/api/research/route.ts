import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { searchPublicWeb } from "@/lib/free-web-search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public-web search with no paid API key or metered provider. */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX para pesquisar." }, { status: 401 });
  const limited = enforceRateLimit(request, "research", 5, 60_000);
  if (limited) return limited;
  try {
    const body = await readBoundedJson(request, 8_192) as { query?: unknown };
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (query.length < 3 || query.length > 500) {
      return NextResponse.json({ error: "A pesquisa deve ter entre 3 e 500 caracteres." }, { status: 400 });
    }
    const result = await searchPublicWeb(query);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message.includes("excedeu o limite") ? 413 : message.includes("entre 3 e 500") ? 400 : 502;
    return NextResponse.json({ error: message || "Não foi possível concluir a pesquisa pública." }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
