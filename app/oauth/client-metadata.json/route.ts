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
    return NextResponse.json({
      client_id: new URL("/oauth/client-metadata.json", base).toString(),
      client_name: "ALEX — Assistente Pessoal",
      client_uri: base,
      redirect_uris: [new URL("/api/auth/callback/todoist", base).toString()],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "data:read_write"
    }, { headers: { "Cache-Control": "public, max-age=300" } });
  } catch {
    return NextResponse.json({ error: "OAuth client metadata is unavailable." }, { status: 503 });
  }
}
