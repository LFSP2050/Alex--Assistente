import { NextRequest, NextResponse } from "next/server.js";
import {
  completeBankingCallback,
  isValidBankingOAuthState,
  safeBankingAuthorizationUrl,
  type BankingOAuthState,
  type BankingOwner,
  type BankingProviderSession,
} from "./banking-security.ts";

const OAUTH_COOKIE = "alex_enable_banking_oauth";
const COOKIE_PATH = "/api/banking/enable/callback";

type StartAuthorizationInput = {
  state: string;
  aspspName: string;
  redirectUri: string;
  validUntil: string;
};

export type BankingHttpDependencies = {
  redirectUri: string;
  getOwner: (request: NextRequest) => BankingOwner | null;
  seal: (value: unknown) => string;
  unseal: <T>(value: string) => T | null;
  newState: () => string;
  getOwnerSession: (owner: BankingOwner) => Promise<boolean>;
  listAspsps: (country: string) => Promise<unknown>;
  startAuthorization: (input: StartAuthorizationInput) => Promise<unknown>;
  claimState: (state: string, owner: BankingOwner) => Promise<void>;
  exchangeCode: (code: string) => Promise<unknown>;
  saveOwnerSession: (owner: BankingOwner, session: BankingProviderSession) => Promise<void>;
  requireSameOrigin: (request: NextRequest) => NextResponse | null;
  enforceRateLimit: (request: NextRequest, key: string, limit: number, windowMs: number) => NextResponse | null;
  readBoundedJson: (request: NextRequest, maxBytes: number) => Promise<unknown>;
};

export function createBankingHttpHandlers(deps: BankingHttpDependencies) {
  const clearCookie = (response: NextResponse) => {
    response.cookies.set(OAUTH_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: COOKIE_PATH,
      maxAge: 0,
    });
    return response;
  };

  const redirect = (request: NextRequest, query: string) =>
    clearCookie(NextResponse.redirect(new URL(query, request.nextUrl.origin)));

  const jsonError = (message: string, status: number) =>
    NextResponse.json({ error: message }, {
      status,
      headers: { "Cache-Control": "no-store" },
    });

  async function listAspsps(request: NextRequest) {
    if (!deps.getOwner(request)) {
      return jsonError("Liga primeiro a tua conta Google ao ALEX.", 401);
    }
    const limited = deps.enforceRateLimit(request, "banking-aspsps", 10, 60_000);
    if (limited) return limited;
    try {
      const country = (request.nextUrl.searchParams.get("country") || "PT").toUpperCase();
      if (!/^[A-Z]{2}$/.test(country)) return jsonError("Código de país inválido.", 400);
      const data = await deps.listAspsps(country);
      return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return jsonError("Não foi possível obter a lista de bancos.", 503);
    }
  }

  async function startConsent(request: NextRequest) {
    const originError = deps.requireSameOrigin(request);
    if (originError) return originError;

    const limited = deps.enforceRateLimit(request, "banking-consent-start", 3, 60_000);
    if (limited) return limited;

    const owner = deps.getOwner(request);
    if (!owner) return jsonError("Liga primeiro a tua conta Google ao ALEX.", 401);

    let body: { aspsp_name?: unknown };
    try {
      body = await deps.readBoundedJson(request, 4096) as { aspsp_name?: unknown };
    } catch {
      return jsonError("Corpo do pedido inválido ou demasiado grande.", 400);
    }

    const name = typeof body?.aspsp_name === "string" ? body.aspsp_name.trim() : "";
    if (!name || name.length > 120) return jsonError("Seleciona um banco válido.", 400);

    try {
      if (await deps.getOwnerSession(owner)) {
        return jsonError("Já existe uma ligação bancária guardada. A reconexão ficará disponível quando existir um processo seguro de desligar e revogar.", 409);
      }

      const state = deps.newState();
      const data = await deps.startAuthorization({
        state,
        aspspName: name,
        redirectUri: deps.redirectUri,
        validUntil: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
      });
      const authorizationUrl = safeBankingAuthorizationUrl(
        (data as { url?: unknown } | null)?.url,
      );
      if (!authorizationUrl) {
        return jsonError("O fornecedor não devolveu um endereço HTTPS seguro.", 502);
      }

      const response = NextResponse.json(
        { url: authorizationUrl },
        { headers: { "Cache-Control": "no-store" } },
      );
      response.cookies.set(OAUTH_COOKIE, deps.seal({
        state,
        createdAt: Date.now(),
        ownerSub: owner.sub,
        ownerEmail: owner.email,
      }), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: COOKIE_PATH,
        maxAge: 600,
      });
      return response;
    } catch {
      return jsonError("Não foi possível iniciar a autorização bancária.", 502);
    }
  }

  async function completeConsent(request: NextRequest) {
    const owner = deps.getOwner(request);
    if (!owner) return redirect(request, "/?banking_error=owner_session_required");

    const cookie = request.cookies.get(OAUTH_COOKIE)?.value;
    const saved = cookie ? deps.unseal<BankingOAuthState>(cookie) : null;
    const code = request.nextUrl.searchParams.get("code");
    const state = request.nextUrl.searchParams.get("state");

    if (request.nextUrl.searchParams.has("error")) {
      return redirect(request, "/?banking_error=authorization_cancelled");
    }
    if (!isValidBankingOAuthState(saved, code, state, owner)) {
      return redirect(request, "/?banking_error=invalid_or_expired_state");
    }

    try {
      const outcome = await completeBankingCallback(owner, state!, code!, {
        hasOwnerSession: deps.getOwnerSession,
        claimState: deps.claimState,
        exchangeCode: deps.exchangeCode,
        saveOwnerSession: deps.saveOwnerSession,
      });

      if (outcome === "already_connected") {
        return redirect(request, "/?banking_error=bank_already_connected");
      }
      if (outcome === "invalid_session") {
        return redirect(request, "/?banking_error=invalid_bank_session");
      }
      return redirect(request, "/?banking=connected");
    } catch {
      return redirect(request, "/?banking_error=secure_connection_failed");
    }
  }

  return {
    listAspsps,
    startConsent,
    completeConsent,
  };
}
