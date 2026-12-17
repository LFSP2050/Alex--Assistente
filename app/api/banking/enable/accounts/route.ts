import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, unseal } from "@/lib/google-auth";

export const runtime = "nodejs";

type BankingSession = {
  sessionId: string;
  accounts: Array<{ uid: string; name: string; currency: string }>;
  validUntil: number;
};

export async function GET(request: NextRequest) {
  if (!getGoogleSession(request)) return NextResponse.json({ error: "Sessão do proprietário do ALEX não autenticada." }, { status: 401 });
  const value = request.cookies.get("alex_enable_banking_session")?.value;
  const session = value ? unseal<BankingSession>(value) : null;
  if (!session || typeof session.sessionId !== "string" || !Array.isArray(session.accounts) || !Number.isFinite(session.validUntil) || session.validUntil <= Date.now()) {
    const response = NextResponse.json({ error: "Liga primeiro a conta bancária ao ALEX." }, { status: 401 });
    response.cookies.set("alex_enable_banking_session", "", {
      httpOnly: true, secure: process.env.NODE_ENV === "production",
      sameSite: "lax", path: "/api/banking/enable/accounts", maxAge: 0,
    });
    return response;
  }

  return NextResponse.json({
    accounts: session.accounts.map(({ uid, name, currency }) => ({ id: uid, name, currency })),
    validUntil: new Date(session.validUntil).toISOString(),
  }, { headers: { "Cache-Control": "no-store" } });
}
