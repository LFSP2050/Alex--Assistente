import { NextRequest, NextResponse } from "next/server";
import { ENABLE_BANKING_REDIRECT_URI, enableBankingFetch } from "@/lib/enable-banking";
import { unseal, seal } from "@/lib/google-auth";
import { cookies } from "next/headers";

export const runtime = "nodejs";

type PendingAuthorization = { state: string; createdAt: number };
type BankingSession = {
  sessionId: string;
  accounts: Array<{ uid: string; name: string; currency: string }>;
  validUntil: number;
};

const PENDING_COOKIE = "alex_enable_banking_oauth";
const SESSION_COOKIE = "alex_enable_banking_session";
const CALLBACK_PATH = "/api/banking/enable/callback";
const SESSION_PATH = "/api/banking/enable/accounts";

function clearPending(response: NextResponse) {
  response.cookies.set(PENDING_COOKIE, "", {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: CALLBACK_PATH, maxAge: 0,
  });
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const cookieStore = await cookies();
  const pendingValue = cookieStore.get(PENDING_COOKIE)?.value;
  const pending = pendingValue ? unseal<PendingAuthorization>(pendingValue) : null;

  const fail = (message: string) => {
    const response = NextResponse.redirect(new URL("/?banking_error=" + encodeURIComponent(message), ENABLE_BANKING_REDIRECT_URI));
    clearPending(response);
    return response;
  };

  if (url.searchParams.get("error")) return fail("A autorização bancária foi cancelada.");
  if (!code || code.length > 4096 || !state || !pending || state !== pending.state ||
      !Number.isFinite(pending.createdAt) || Date.now() - pending.createdAt > 10 * 60 * 1000 ||
      pending.createdAt > Date.now() + 30_000) {
    return fail("Não foi possível validar a autorização bancária. Inicia novamente a ligação.");
  }

  try {
    const data = await enableBankingFetch("/sessions", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    if (typeof data?.session_id !== "string" || data.session_id.length > 200 || !Array.isArray(data.accounts)) {
      return fail("O banco não devolveu uma sessão válida.");
    }

    const accounts = data.accounts
      .filter((account: any) => typeof account?.uid === "string" && account.uid.length <= 200)
      .map((account: any) => ({
        uid: account.uid,
        name: typeof account.name === "string" ? account.name.slice(0, 100) : "Conta bancária",
        currency: typeof account.currency === "string" ? account.currency.slice(0, 3) : "",
      }));

    if (!accounts.length) return fail("A autorização foi concluída, mas não foram devolvidas contas acessíveis.");

    const accessUntil = Date.parse(data?.access?.valid_until || "");
    const validUntil = Number.isFinite(accessUntil) ? accessUntil : Date.now() + 90 * 24 * 60 * 60 * 1000;
    if (!Number.isFinite(validUntil) || validUntil <= Date.now()) return fail("A autorização bancária já expirou.");
    const session: BankingSession = { sessionId: data.session_id, accounts, validUntil };
    const response = NextResponse.redirect(new URL("/?banking=connected", ENABLE_BANKING_REDIRECT_URI));
    response.cookies.set(SESSION_COOKIE, seal(session), {
      httpOnly: true, secure: process.env.NODE_ENV === "production",
      sameSite: "lax", path: SESSION_PATH,
      maxAge: Math.max(0, Math.min(90 * 24 * 60 * 60, Math.floor((validUntil - Date.now()) / 1000))),
    });
    clearPending(response);
    const browserSession = cookieStore.get("alex_browser_session");
    if (browserSession) {
      response.cookies.set("alex_browser_session", browserSession.value, {
        httpOnly: true, secure: process.env.NODE_ENV === "production",
        sameSite: "lax", path: "/", maxAge: 90 * 24 * 60 * 60,
      });
    }
    return response;
  } catch {
    return fail("Não foi possível concluir a ligação bancária. Tenta novamente.");
  }
}
