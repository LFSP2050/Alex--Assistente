import { NextRequest, NextResponse } from "next/server";
import { ENABLE_BANKING_REDIRECT_URI, enableBankingFetch, newBankingState } from "@/lib/enable-banking";
import { seal } from "@/lib/google-auth";

export const runtime = "nodejs";

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  return Boolean(origin) && origin === new URL(request.url).origin;
}

export async function GET(request: NextRequest) {
  try {
    const country = (new URL(request.url).searchParams.get("country") || "PT").toUpperCase();
    const data = await enableBankingFetch("/aspsps?country=" + encodeURIComponent(country));
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível obter os bancos." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  try {
    const body = await request.json();
    const name = typeof body?.aspsp_name === "string" ? body.aspsp_name.trim() : "";
    if (!name || name.length > 120) return NextResponse.json({ error: "Seleciona um banco válido." }, { status: 400 });

    const state = newBankingState();
    const data = await enableBankingFetch("/auth", {
      method: "POST",
      body: JSON.stringify({
        access: { valid_until: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString() },
        aspsp: { name, country: "PT" },
        state,
        redirect_url: ENABLE_BANKING_REDIRECT_URI,
        psu_type: "personal",
        language: "pt",
      }),
    });
    let authorizationUrl: URL | null = null;\n    try { authorizationUrl = new URL(data?.url); } catch { authorizationUrl = null; }\n    if (!authorizationUrl || authorizationUrl.protocol !== "https:" || authorizationUrl.hostname !== "auth.enablebanking.com" || authorizationUrl.username || authorizationUrl.password) {
      return NextResponse.json({ error: "O fornecedor não devolveu um endereço seguro de autorização." }, { status: 502 });
    }
    const response = NextResponse.json({ url: authorizationUrl.toString() });
    response.cookies.set("alex_enable_banking_oauth", seal({ state, createdAt: Date.now() }), {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
      path: "/api/banking/enable/callback", maxAge: 600,
    });
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível iniciar a ligação bancária." }, { status: 502 });
  }
}
