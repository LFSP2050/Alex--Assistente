import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { googleClientId, googleRedirectUri, seal, setOAuthCookie } from "@/lib/google-auth";
import { enforceRateLimit } from "@/lib/api-security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "google-oauth-start", 5, 60_000); if (limited) return limited;
  const clientId = googleClientId();
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET || !process.env.AUTH_SECRET || !process.env.ALEX_ALLOWED_GOOGLE_EMAIL) {
    return NextResponse.json({ error: "As credenciais Google do ALEX não estão configuradas." }, { status: 500 });
  }
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email https://www.googleapis.com/auth/calendar",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  const response = NextResponse.redirect(auth);
  setOAuthCookie(response, seal({ state, verifier }));
  return response;
}
