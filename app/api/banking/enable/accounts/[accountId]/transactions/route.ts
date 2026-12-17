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

  const dateFrom = request.nextUrl.searchParams.get("date_from");
  const dateTo = request.nextUrl.searchParams.get("date_to");
  const continuationKey = request.nextUrl.searchParams.get("continuation_key");
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if ((dateFrom && !datePattern.test(dateFrom)) || (dateTo && !datePattern.test(dateTo))) {
    return NextResponse.json({ error: "Intervalo de datas inválido." }, { status: 400 });
  }
  if (continuationKey && (continuationKey.length > 4096 || /[\r\n]/.test(continuationKey))) {
    return NextResponse.json({ error: "Chave de paginação inválida." }, { status: 400 });
  }

  const query = new URLSearchParams();
  if (continuationKey) query.set("continuation_key", continuationKey);
  else {
    if (dateFrom) query.set("date_from", dateFrom);
    if (dateTo) query.set("date_to", dateTo);
  }
  try {
    const suffix = query.size ? "?" + query.toString() : "";
    const data = await enableBankingFetch("/accounts/" + encodeURIComponent(accountId) + "/transactions" + suffix);
    return NextResponse.json({ transactions: data?.transactions || [], continuationKey: data?.continuation_key || null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível consultar os movimentos desta conta." }, { status: 502 });
  }
}
