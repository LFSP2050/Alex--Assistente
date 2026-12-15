import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * Legacy route intentionally disabled.
 * All Firecrawl calls must pass through the authenticated orchestrator,
 * which issues a task ID and reserves a one-use private credit marker.
 */
export async function POST() {
  return NextResponse.json({
    error: "Esta rota antiga foi desativada. Utiliza o painel Firecrawl do ALEX, que passa pelo motor de orquestração protegido.",
    replacement: "/api/orchestrator/plan",
  }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
