import { NextRequest, NextResponse } from "next/server";
import { unseal } from "@/lib/google-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  }

  const value = request.cookies.get("alex_enable_banking_session")?.value;
  const session = value ? unseal<{ sessionId?: string; validUntil?: number }>(value) : null;
  if (!session) {
    return NextResponse.json({ connected: false }, { headers: { "Cache-Control": "no-store" } });
  }

  const response = NextResponse.json({
    connected: false,
    message: "Ligação removida deste navegador. A autorização no fornecedor bancário pode continuar ativa até ser revogada junto do banco/fornecedor.",
  }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set("alex_enable_banking_session", "", {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/api/banking/enable/accounts", maxAge: 0,
  });
  return response;
}
