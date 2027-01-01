import { NextResponse } from "next/server";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { resolvePublicAppBaseUrl } from "@/lib/public-app-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const base = resolvePublicAppBaseUrl({
      d1Enabled: Boolean(getD1PrivateStore()),
      alexAppUrl: process.env.ALEX_APP_URL,
      vercelEnv: process.env.VERCEL_ENV,
      vercelBranchUrl: process.env.VERCEL_BRANCH_URL,
    });
    const clientId = new URL("/api/oauth/metricool/client-metadata", base).toString();
    return NextResponse.json({
      client_id: clientId,
      client_name: "ALEX — Assistente pessoal",
      client_uri: base,
      redirect_uris: [new URL("/api/auth/callback/metricool", base).toString()],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }, {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=60",
        "Content-Type": "application/json",
      },
    });
  } catch {
    return NextResponse.json({ error: "OAuth client metadata is unavailable." }, { status: 503 });
  }
}
