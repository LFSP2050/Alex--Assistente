import { NextRequest, NextResponse } from "next/server";
import { allowedOwnerEmail, clearOAuthCookie, getOAuthCookie, googleClientId, googleClientSecret, googleRedirectUri, isAllowedOwnerEmail, savePersistentGoogleSession, setSessionCookie, unseal, type GoogleSession } from "@/lib/google-auth";
import { enforceRateLimit } from "@/lib/api-security";

export const runtime = "nodejs";

// OAuth callback is shared by the Cloudflare Worker and supported Vercel environments.

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "google-oauth-callback", 10, 60_000); if (limited) return limited;
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthCookie = getOAuthCookie(request);
  const saved = oauthCookie ? unseal<{ state: string; verifier: string }>(oauthCookie) : null;
  const fail = (message: string) => {
    const response = NextResponse.redirect(new URL("/?calendar_error=" + encodeURIComponent(message), request.url));
    clearOAuthCookie(response);
    return response;
  };
  if (url.searchParams.get("error")) return fail("A autorização Google foi cancelada.");
  if (!code || !state || !saved || state !== saved.state) return fail("Não foi possível validar a autorização Google. Tenta novamente.");
  const clientId = googleClientId();
  const clientSecret = googleClientSecret();
  if (!clientId || !clientSecret) return fail("As credenciais Google não estão configuradas nesta instalação do ALEX.");
  if (!allowedOwnerEmail()) return fail("A conta autorizada do ALEX não está configurada.");
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: clientId, client_secret: clientSecret,
      redirect_uri: googleRedirectUri(), grant_type: "authorization_code",
      code_verifier: saved.verifier,
    }),
    cache: "no-store",
  });
  const tokens = await tokenResponse.json();
  if (!tokenResponse.ok || !tokens.access_token) return fail(tokens.error_description || "O Google não concluiu a autorização.");
  if (!tokens.refresh_token) return fail("O Google não devolveu autorização persistente. Revoga o acesso da aplicação e tenta ligar novamente.");
  const identityResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: "Bearer " + tokens.access_token }, cache: "no-store",
  });
  const identity = await identityResponse.json().catch(() => ({}));
  if (!identityResponse.ok || identity.email_verified !== true || !isAllowedOwnerEmail(identity.email) || typeof identity.sub !== "string") {
    return fail("Esta conta Google não está autorizada a utilizar o ALEX.");
  }
  const session: GoogleSession = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    email: identity.email,
    sub: identity.sub,
  };
  try {
    const persisted = await savePersistentGoogleSession(session);
    if (!persisted) return fail("A ligação Google não foi guardada para utilização automática. Verifica o armazenamento privado e tenta novamente.");
  } catch {
    return fail("Não foi possível guardar a ligação segura para tarefas automáticas. Tenta novamente.");
  }
  const response = NextResponse.redirect(new URL("/?calendar=connected", request.url));
  setSessionCookie(response, session);
  clearOAuthCookie(response);
  return response;
}
