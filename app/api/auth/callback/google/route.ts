import { NextRequest, NextResponse } from "next/server";
import { clearOAuthCookie, getOAuthCookie, getAlexOwnerEmail, googleClientId, googleClientSecret, googleRedirectUri, savePersistentGoogleSession, setSessionCookie, unseal, type GoogleSession } from "@/lib/google-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthCookie = getOAuthCookie(request);
  const saved = oauthCookie ? unseal<{ state: string; verifier: string; createdAt: number }>(oauthCookie) : null;
  const fail = (message: string) => {
    const response = NextResponse.redirect(new URL("/?calendar_error=" + encodeURIComponent(message), request.url));
    clearOAuthCookie(response);
    return response;
  };

  if (url.searchParams.get("error")) return fail("A autorização Google foi cancelada.");
  if (!code || code.length > 4096 || !state || !saved || state !== saved.state ||
      !Number.isFinite(saved.createdAt) || Date.now() - saved.createdAt > 10 * 60 * 1000 ||
      saved.createdAt > Date.now() + 30_000) {
    return fail("Não foi possível validar a autorização Google. Inicia novamente a ligação.");
  }

  const clientId = googleClientId();
  const clientSecret = googleClientSecret();
  const ownerEmail = getAlexOwnerEmail();
  if (!ownerEmail) return fail("A identidade do proprietário do ALEX ainda não está configurada.");
  if (!clientId || !clientSecret) return fail("As credenciais Google não estão configuradas na Vercel.");

  let tokenResponse: Response;
  try {
    tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: clientId, client_secret: clientSecret,
        redirect_uri: googleRedirectUri(), grant_type: "authorization_code",
        code_verifier: saved.verifier,
      }),
      cache: "no-store",
    });
  } catch {
    return fail("Não foi possível contactar o Google para concluir a autorização.");
  }

  const tokens = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokens.access_token) return fail(tokens.error_description || "O Google não concluiu a autorização.");
  if (!tokens.refresh_token) return fail("O Google não devolveu autorização persistente. Revoga o acesso da aplicação e tenta ligar novamente.");

  let identityResponse: Response;
  try {
    identityResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + tokens.access_token },
      cache: "no-store",
    });
  } catch {
    return fail("Não foi possível confirmar a identidade da conta Google.");
  }
  const identity = await identityResponse.json().catch(() => ({}));
  const verifiedEmail = typeof identity.email === "string" ? identity.email.trim().toLowerCase() : "";
  if (!identityResponse.ok || identity.email_verified !== true || verifiedEmail !== ownerEmail) {
    return fail("Esta conta Google não está autorizada como proprietária do ALEX.");
  }

  const session: GoogleSession = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    owner_email: verifiedEmail,
  };
  try {
    await savePersistentGoogleSession(session);
  } catch {
    return fail("Não foi possível guardar a ligação segura para tarefas automáticas. Tenta novamente.");
  }

  const response = NextResponse.redirect(new URL("/?calendar=connected", request.url));
  setSessionCookie(response, session);
  clearOAuthCookie(response);
  return response;
}
