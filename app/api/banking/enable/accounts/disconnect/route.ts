import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, unseal } from "@/lib/google-auth";
import { enableBankingFetch } from "@/lib/enable-banking";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  }

  if (!getGoogleSession(request)) return NextResponse.json({ error: "Sessão do proprietário do ALEX não autenticada." }, { status: 401 });

  const value = request.cookies.get("alex_enable_banking_session")?.value;
  const session = value ? unseal<{ sessionId?: string; validUntil?: number }>(value) : null;
  if (!session) {
    return NextResponse.json({ connected: false }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    if (typeof session.sessionId === "string" && session.sessionId.length <= 200) {
      await enableBankingFetch("/sessions/" + encodeURIComponent(session.sessionId), { method: "DELETE" });
    }
  } catch {
    return NextResponse.json({ error: "Não foi possível revogar a sessão no fornecedor bancário. A ligação continua guardada neste navegador." }, { status: 502 });
  }

  const response = NextResponse.json({
    connected: false,
    message: "Sessão bancária revogada no fornecedor e removida deste navegador.",
  }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set("alex_enable_banking_session", "", {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/api/banking/enable/accounts", maxAge: 0,
  });
  return response;
}
