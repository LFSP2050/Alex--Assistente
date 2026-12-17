import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/api-security";
import { getGoogleSession } from "@/lib/google-auth";
import { beginMetricoolOAuth } from "@/lib/metricool-mcp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "metricool-oauth-start", 5, 60_000);
  if (limited) return limited;
  if (!getGoogleSession(request)) return NextResponse.json({ error: "Liga primeiro a conta Google autorizada ao ALEX." }, { status: 401 });
  try {
    const response = NextResponse.redirect(new URL("/", request.url));
    const authorization = await beginMetricoolOAuth(request, response);
    response.headers.set("Location", authorization.toString());
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível iniciar a ligação Metricool." }, { status: 502 });
  }
}
