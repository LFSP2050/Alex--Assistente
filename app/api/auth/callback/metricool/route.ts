import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/api-security";
import { getGoogleSession } from "@/lib/google-auth";
import { clearMetricoolOAuthCookie, completeMetricoolOAuth, getMetricoolOAuthCookie } from "@/lib/metricool-mcp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "metricool-oauth-callback", 10, 60_000);
  if (limited) return limited;
  const response = NextResponse.redirect(new URL("/?metricool=error#redes-sociais", request.url));
  clearMetricoolOAuthCookie(response);
  const google = getGoogleSession(request);
  const start = getMetricoolOAuthCookie(request);
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const oauthError = request.nextUrl.searchParams.get("error");
  if (oauthError || !google || !start || !code || !state || state !== start.state) return response;
  try {
    await completeMetricoolOAuth(code, state, start, google.sub);
    const success = NextResponse.redirect(new URL("/?metricool=connected#redes-sociais", request.url));\n    clearMetricoolOAuthCookie(success);\n    return success;
  } catch {
    return response;
  }
}
