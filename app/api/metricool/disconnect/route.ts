import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSession } from "@/lib/google-auth";
import { removeMetricoolMcpSession } from "@/lib/metricool-mcp";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "metricool-disconnect", 5, 60_000);
  if (limited) return limited;
  if (!getGoogleSession(request)) return NextResponse.json({ error: "Sessão ALEX não autorizada." }, { status: 401 });
  try {
    await removeMetricoolMcpSession();
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível desligar a ligação Metricool." }, { status: 503 });
  }
}
