import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { reserveFirecrawlSearch } from "@/lib/firecrawl-budget";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const session = getGoogleSession(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro a tua conta ao ALEX." }, { status: 401 });
  const limited = enforceRateLimit(request, "research", 5, 60_000); if (limited) return limited;
  try {
    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "Firecrawl ainda não está configurado no servidor." }, { status: 503 });
    const body = await readBoundedJson(request, 8_192) as { query?: unknown };
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (query.length < 3 || query.length > 500) return NextResponse.json({ error: "A pesquisa deve ter entre 3 e 500 caracteres." }, { status: 400 });
    let reservation;
    try {
      const idempotencyKey = request.headers.get("Idempotency-Key") || "";
      reservation = await reserveFirecrawlSearch(session.sub, idempotencyKey);
    } catch {
      return NextResponse.json({ error: "Não foi possível reservar esta tarefa Firecrawl. Pode já ter sido submetida; para evitar cobrança duplicada, não foi repetida." }, { status: 503 });
    }
    const upstream = await fetch("https://api.firecrawl.dev/v2/search", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ query, limit: 10, sources: ["web"] }), cache: "no-store" });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return NextResponse.json({ error: data?.error || data?.message || "O Firecrawl não conseguiu concluir a pesquisa." }, { status: upstream.status });
    const results = Array.isArray(data?.data?.web) ? data.data.web : Array.isArray(data?.data) ? data.data : [];
    return NextResponse.json({ results: results.slice(0, 10).map((item: any) => ({ title: typeof item.title === "string" ? item.title : "Resultado sem título", url: typeof item.url === "string" ? item.url : "", description: typeof item.description === "string" ? item.description : typeof item.snippet === "string" ? item.snippet : "" })).filter((item: any) => item.url), creditsEstimate: reservation.reservedCredits, taskCreditLimit: reservation.taskLimit, resultCount: results.length }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return NextResponse.json({ error: message.includes("tamanho permitido") ? message : "Pedido inválido ou erro interno ao pesquisar." }, { status: message.includes("tamanho permitido") ? 413 : 400 });
  }
}
