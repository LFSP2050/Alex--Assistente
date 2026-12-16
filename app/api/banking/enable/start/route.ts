import { NextRequest, NextResponse } from "next/server";
import { enableBankingFetch } from "@/lib/enable-banking";
import { getGoogleSession } from "@/lib/google-auth";
import { enforceRateLimit } from "@/lib/api-security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!getGoogleSession(request)) return NextResponse.json({ error: "Liga primeiro a tua conta ao ALEX." }, { status: 401 });
  const limited = enforceRateLimit(request, "banking-aspsps", 10, 60_000); if (limited) return limited;
  try {
    const country = (request.nextUrl.searchParams.get("country") || "PT").toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) return NextResponse.json({ error: "Código de país inválido." }, { status: 400 });
    const data = await enableBankingFetch("/aspsps?country=" + encodeURIComponent(country));
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível obter a lista de bancos." }, { status: 503 });
  }
}

/**
 * Consent creation stays disabled until the callback, state verification,
 * consent persistence and account ownership flow are implemented and tested.
 * This prevents starting a bank authorization that the application cannot
 * securely complete or revoke.
 */
export async function POST() {
  return NextResponse.json(
    { error: "A ligação bancária está temporariamente desativada enquanto o fluxo de retorno seguro não estiver concluído." },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
}
