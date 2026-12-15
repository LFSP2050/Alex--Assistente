import { NextResponse } from "next/server";

export const runtime = "nodejs";

const FIRECRAWL_SEARCH_CREDITS = 2;
const TASK_CREDIT_LIMIT = 25;

/**
 * First real executor for ALEX.
 * Only permits one read-only Firecrawl search per request/task.
 * Calendar and Todoist mutations are deliberately not executable here.
 */
export async function POST(request: Request) {
  try {
    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "Firecrawl ainda não está configurado no servidor." }, { status: 503 });
    }

    const body = await request.json();
    if (body?.agentId !== "firecrawl") {
      return NextResponse.json({
        error: "Este executor só permite Firecrawl em modo de leitura. Os restantes agentes ainda não estão habilitados.",
      }, { status: 403 });
    }

    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 3 || query.length > 500) {
      return NextResponse.json({ error: "A pesquisa deve ter entre 3 e 500 caracteres." }, { status: 400 });
    }

    // One search is estimated at 2 credits, below the 25-credit task ceiling.
    // The endpoint deliberately allows exactly one search per task request.
    if (FIRECRAWL_SEARCH_CREDITS > TASK_CREDIT_LIMIT) {
      return NextResponse.json({ error: "O limite de créditos da tarefa foi excedido. É necessária autorização." }, { status: 402 });
    }

    const upstream = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ query, limit: 10, sources: ["web"] }),
      cache: "no-store",
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return NextResponse.json({
        error: data?.error || data?.message || "Firecrawl não conseguiu concluir a pesquisa.",
      }, { status: upstream.status });
    }

    const rawResults = Array.isArray(data?.data?.web)
      ? data.data.web
      : Array.isArray(data?.data) ? data.data : [];

    const results = rawResults.slice(0, 10).map((item: any) => ({
      title: typeof item.title === "string" ? item.title : "Resultado sem título",
      url: typeof item.url === "string" ? item.url : "",
      description: typeof item.description === "string"
        ? item.description
        : typeof item.snippet === "string" ? item.snippet : "",
    })).filter((item: any) => item.url);

    return NextResponse.json({
      agent: "firecrawl",
      mode: "read_only",
      query,
      results,
      credits: {
        estimated: FIRECRAWL_SEARCH_CREDITS,
        taskLimit: TASK_CREDIT_LIMIT,
        remainingWithinLimit: TASK_CREDIT_LIMIT - FIRECRAWL_SEARCH_CREDITS,
      },
      execution: "completed",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Erro interno ao executar a pesquisa. Nenhuma alteração externa foi feita." }, { status: 500 });
  }
}
