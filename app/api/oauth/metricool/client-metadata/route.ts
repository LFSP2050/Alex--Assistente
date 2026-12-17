import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function publicBaseUrl() {
  if (process.env.VERCEL_ENV === "production") return "https://alex-assistente.vercel.app";
  if (process.env.VERCEL_ENV === "preview") {
    // Keep CIMD client_id and redirect_uri on the same stable branch host
    // used by the browser; deployment-specific hosts do not share cookies.
    const host = (process.env.VERCEL_BRANCH_URL || "").trim().toLowerCase();
    if (!/^[a-z0-9.-]+\.vercel\.app$/.test(host)) throw new Error("Preview branch domain unavailable.");
    return "https://" + host;
  }
  throw new Error("A public HTTPS deployment is required.");
}

export async function GET() {
  try {
    const base = publicBaseUrl();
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
