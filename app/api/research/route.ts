import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "Firecrawl ainda não está configurado no servidor." }, { status: 503 });

    const body = await request.json();
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 3 || query.length > 500) {
      return NextResponse.json({ error: "A pesquisa deve ter entre 3 e 500 caracteres." }, { status: 400 });
    }

    // One search of up to 10 web results costs 2 Firecrawl credits.
    // No page scraping is enabled here, so this action stays well below the 25-credit task ceiling.
    const upstream = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ query, limit: 10, sources: ["web"] }),
      cache: "no-store",
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return NextResponse.json({ error: data?.error || data?.message || "O Firecrawl não conseguiu concluir a pesquisa." }, { status: upstream.status });
    }

    const results = Array.isArray(data?.data?.web) ? data.data.web : Array.isArray(data?.data) ? data.data : [];
    return NextResponse.json({
      results: results.slice(0, 10).map((item: any) => ({
        title: typeof item.title === "string" ? item.title : "Resultado sem título",
        url: typeof item.url === "string" ? item.url : "",
        description: typeof item.description === "string" ? item.description : typeof item.snippet === "string" ? item.snippet : "",
      })).filter((item: any) => item.url),
      creditsEstimate: 2,
      resultCount: results.length,
    });
  } catch {
    return NextResponse.json({ error: "Erro interno ao pesquisar com Firecrawl." }, { status: 500 });
  }
}
