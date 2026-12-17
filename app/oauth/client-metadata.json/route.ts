import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  const appUrl = (process.env.ALEX_APP_URL || "https://alex-assistente.vercel.app").trim().replace(/\\/+$/, "");
  const clientId = process.env.TODOIST_CLIENT_ID?.trim() || `${appUrl}/oauth/client-metadata.json`;
  const redirectUri = process.env.TODOIST_REDIRECT_URI?.trim() || `${appUrl}/api/auth/callback/todoist`;
  return NextResponse.json({
    client_id: clientId,
    client_name: "ALEX — Assistente Pessoal",
    client_uri: appUrl,
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: "data:read_write"
  }, { headers: { "Cache-Control": "public, max-age=300" } });
}
