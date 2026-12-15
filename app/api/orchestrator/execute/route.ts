import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { put } from "@vercel/blob";
import { requireAlexRequest } from "@/lib/alex-auth";
import { verifyFirecrawlTaskToken } from "@/lib/orchestrator-task";

export const runtime = "nodejs";

const FIRECRAWL_SEARCH_CREDITS = 2;
const TASK_CREDIT_LIMIT = 25;

/**
 * Firecrawl executor: one read-only search per server-issued task ID.
 * This makes the per-task maximum 2 estimated credits, safely below 25.
 * A private, create-only Blob marker prevents reusing the same task ID.
 */
export async function POST(request: NextRequest) {
  const authError = requireAlexRequest(request);
  if (authError) return authError;

  try {
    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "Firecrawl ainda não está configurado no servidor." }, { status: 503 });
    }

    const body = await request.json();
    if (body?.agentId !== "firecrawl") {
      return NextResponse.json({ error: "Este executor só permite Firecrawl em modo de leitura." }, { status: 403 });
    }

    const taskId = typeof body.taskId === "string" ? body.taskId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(taskId)) {
      return NextResponse.json({ error: "ID de tarefa inválido. Cria primeiro um plano no ALEX." }, { status: 400 });
    }

    if (!verifyFirecrawlTaskToken(taskId, body.taskToken)) {
      return NextResponse.json({ error: "Token de tarefa inválido ou expirado. Prepara um novo plano no ALEX." }, { status: 403 });
    }

    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 3 || query.length > 500) {
      return NextResponse.json({ error: "A pesquisa deve ter entre 3 e 500 caracteres." }, { status: 400 });
    }

    const taskKey = createHash("sha256").update(taskId).digest("hex");
    const markerPath = `alex/private/orchestrator/firecrawl/${taskKey}.json`;

    // Reserve before calling Firecrawl. The marker is never overwritten:
    // retries and parallel calls for this task are rejected.
    try {
      await put(markerPath, JSON.stringify({
        agent: "firecrawl",
        estimatedCredits: FIRECRAWL_SEARCH_CREDITS,
        taskLimit: TASK_CREDIT_LIMIT,
        reservedAt: new Date().toISOString(),
      }), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "application/json",
      });
    } catch {
      return NextResponse.json({
        error: "Esta tarefa já consumiu a sua pesquisa Firecrawl ou não foi possível reservar o limite. Cria uma nova tarefa para continuar.",
      }, { status: 409 });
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
        error: data?.error || data?.message || "Firecrawl não conseguiu concluir a pesquisa. O crédito reservado não será reutilizado automaticamente.",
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
