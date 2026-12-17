import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/api-security";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { listRecentJarvisRuns } from "@/lib/jarvis-run-blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "jarvis-run-history", 30, 60_000);
  if (limited) return limited;

  const googleSession = getGoogleSession(request);
  const todoistSession = getTodoistSession(request);
  const owner = googleSession?.sub || todoistSession?.owner_email || null;
  if (!owner) {
    return NextResponse.json({ error: "Liga uma conta Google ou Todoist para consultar o histórico do ALEX." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const requestedLimit = Number(request.nextUrl.searchParams.get("limit") || 20);
  const limit = Number.isInteger(requestedLimit) ? Math.min(50, Math.max(1, requestedLimit)) : 20;
  try {
    const runs = await listRecentJarvisRuns(owner, limit);
    return NextResponse.json({ runs }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "O histórico de execução está temporariamente indisponível." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
