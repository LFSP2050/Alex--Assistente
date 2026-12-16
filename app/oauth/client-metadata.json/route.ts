import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    client_id: "https://alex-assistente.vercel.app/oauth/client-metadata.json",
    client_name: "ALEX — Assistente Pessoal",
    client_uri: "https://alex-assistente.vercel.app",
    redirect_uris: [
      "https://alex-assistente.vercel.app/api/auth/callback/todoist",
      "https://alex-assistente-git-feat-todoist-preview-oauth-pratasluis2001-6282.vercel.app/api/auth/callback/todoist"
    ],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: "data:read_write"
  }, { headers: { "Cache-Control": "public, max-age=300" } });
}
