import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, unseal } from "@/lib/google-auth";
import { enableBankingFetch } from "@/lib/enable-banking";

export const runtime = "nodejs";

type BankingSession = {
  sessionId: string;
  accounts: Array<{ uid: string; name: string; currency: string }>;
  validUntil: number;
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ accountId: string }> },
) {
  if (!getGoogleSession(request)) return NextResponse.json({ error: "Sessão do proprietário do ALEX não autenticada." }, { status: 401 });
  const value = request.cookies.get("alex_enable_banking_session")?.value;
  const session = value ? unseal<BankingSession>(value) : null;
  if (!session || typeof session.sessionId !== "string" || !Array.isArray(session.accounts) || !Number.isFinite(session.validUntil) || session.validUntil <= Date.now()) {
    return NextResponse.json({ error: "A ligação bancária expirou. Liga novamente o banco." }, { status: 401 });
  }
  const { accountId } = await context.params;
  if (!session.accounts.some((account) => account.uid === accountId)) {
    return NextResponse.json({ error: "Conta não autorizada nesta sessão." }, { status: 403 });
  }

  try {
    const data = await enableBankingFetch("/accounts/" + encodeURIComponent(accountId) + "/balances");
    return NextResponse.json({ balances: data?.balances || [] }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível consultar os saldos desta conta." }, { status: 502 });
  }
}
