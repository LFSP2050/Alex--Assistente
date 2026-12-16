import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { createHash } from "node:crypto";
import { ENABLE_BANKING_REDIRECT_URI, enableBankingFetch, newBankingState } from "@/lib/enable-banking";
import { getGoogleSession, seal } from "@/lib/google-auth";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";

export const runtime = "nodejs";

const OAUTH_COOKIE = "alex_enable_banking_oauth";

function ownerSessionPath(sub: string) {
  const owner = createHash("sha256").update(sub).digest("hex");
  return `alex/private/enable-banking/${owner}.json`;
}

function setOAuthCookie(response: NextResponse, value: string) {
  response.cookies.set(OAUTH_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/banking/enable/callback",
    maxAge: 600,
  });
}

export async function GET(request: NextRequest) {
  if (!getGoogleSession(request)) {
    return NextResponse.json({ error: "Liga primeiro a tua conta Google ao ALEX." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const limited = enforceRateLimit(request, "banking-aspsps", 10, 60_000);
  if (limited) return limited;
  try {
    const country = (request.nextUrl.searchParams.get("country") || "PT").toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) return NextResponse.json({ error: "Código de país inválido." }, { status: 400 });
    const data = await enableBankingFetch("/aspsps?country=" + encodeURIComponent(country));
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível obter a lista de bancos." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "banking-consent-start", 3, 60_000);
  if (limited) return limited;
  const owner = getGoogleSession(request);
  if (!owner) return NextResponse.json({ error: "Liga primeiro a tua conta Google ao ALEX." }, { status: 401, headers: { "Cache-Control": "no-store" } });

  try {
    const body = await readBoundedJson(request, 4096) as { aspsp_name?: unknown };
    const name = typeof body?.aspsp_name === "string" ? body.aspsp_name.trim() : "";
    if (!name || name.length > 120) return NextResponse.json({ error: "Seleciona um banco válido." }, { status: 400 });

    const existing = await get(ownerSessionPath(owner.sub), { access: "private", useCache: false });
    if (existing) {
      return NextResponse.json({ error: "Já existe uma ligação bancária guardada. A reconexão ficará disponível quando existir um processo seguro de desligar e revogar." }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }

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
    let authorizationUrl: URL;
    try {
      authorizationUrl = new URL(data?.url);
    } catch {
      return NextResponse.json({ error: "O fornecedor não devolveu um endereço de autorização válido." }, { status: 502 });
    }
    if (authorizationUrl.protocol !== "https:" || authorizationUrl.username || authorizationUrl.password) {
      return NextResponse.json({ error: "O fornecedor não devolveu um endereço HTTPS seguro." }, { status: 502 });
    }

    const response = NextResponse.json({ url: authorizationUrl.toString() }, { headers: { "Cache-Control": "no-store" } });
    setOAuthCookie(response, seal({
      state,
      createdAt: Date.now(),
      ownerSub: owner.sub,
      ownerEmail: owner.email,
    }));
    return response;
  } catch {
    return NextResponse.json({ error: "Não foi possível iniciar a autorização bancária." }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
