import { NextRequest, NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { ENABLE_BANKING_REDIRECT_URI, enableBankingFetch } from "@/lib/enable-banking";
import { seal, unseal } from "@/lib/google-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const cookie = request.cookies.get("alex_enable_banking_oauth")?.value;
  const saved = cookie ? unseal<{ state: string; createdAt: number }>(cookie) : null;
  const clear = (response: NextResponse) => {
    response.cookies.set("alex_enable_banking_oauth", "", {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
      path: "/api/banking/enable/callback", maxAge: 0,
    });
    return response;
  };
  const fail = (message: string) => clear(NextResponse.redirect(new URL("/?banking_error=" + encodeURIComponent(message), request.url)));
  if (url.searchParams.get("error")) return fail("A autorização bancária foi cancelada ou recusada.");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || !saved || state !== saved.state || Date.now() - saved.createdAt > 10 * 60 * 1000) {
    return fail("Não foi possível validar o retorno do banco. Inicia novamente a ligação.");
  }
  try {
    const session = await enableBankingFetch("/sessions", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    if (typeof session?.session_id !== "string" || !Array.isArray(session?.accounts)) {
      return fail("O banco não devolveu uma sessão válida.");
    }
    await put("alex/private/enable-banking-session.json", JSON.stringify({
      sealed: seal({ session_id: session.session_id, accounts: session.accounts, aspsp: session.aspsp, savedAt: new Date().toISOString() }),
    }), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json" });
    return clear(NextResponse.redirect(new URL("/?banking=connected", request.url)));
  } catch {
    return fail("A autorização foi recebida, mas não foi possível guardar a ligação bancária em segurança.");
  }
}
