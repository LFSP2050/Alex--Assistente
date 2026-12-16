import { put, get } from "@vercel/blob";
import { NextRequest, NextResponse } from "next/server";
import type { BankingOAuthState } from "@/lib/banking-security";
import {
  bankingOwnerSessionPath,
  bankingStateClaimPath,
  completeBankingCallback,
  isValidBankingOAuthState,
} from "@/lib/banking-security";
import { enableBankingFetch } from "@/lib/enable-banking";
import { getGoogleSession, seal, unseal } from "@/lib/google-auth";

export const runtime = "nodejs";

const OAUTH_COOKIE = "alex_enable_banking_oauth";

export async function GET(request: NextRequest) {
  const clearCookie = (response: NextResponse) => {
    response.cookies.set(OAUTH_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/banking/enable/callback",
      maxAge: 0,
    });
    return response;
  };
  const redirect = (query: string) =>
    clearCookie(NextResponse.redirect(new URL(query, request.nextUrl.origin)));

  const owner = getGoogleSession(request);
  if (!owner) return redirect("/?banking_error=owner_session_required");

  const cookie = request.cookies.get(OAUTH_COOKIE)?.value;
  const saved = cookie ? unseal<BankingOAuthState>(cookie) : null;
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");

  if (request.nextUrl.searchParams.has("error")) {
    return redirect("/?banking_error=authorization_cancelled");
  }
  if (!isValidBankingOAuthState(saved, code, state, owner)) {
    return redirect("/?banking_error=invalid_or_expired_state");
  }

  try {
    const outcome = await completeBankingCallback(owner, state!, code!, {
      hasOwnerSession: async (currentOwner) => {
        const existing = await get(bankingOwnerSessionPath(currentOwner.sub), {
          access: "private",
          useCache: false,
        });
        return Boolean(existing);
      },
      claimState: async (currentState, currentOwner) => {
        await put(
          bankingStateClaimPath(currentState),
          JSON.stringify({
            sealed: seal({
              ownerSub: currentOwner.sub,
              claimedAt: new Date().toISOString(),
            }),
          }),
          {
            access: "private",
            addRandomSuffix: false,
            allowOverwrite: false,
            contentType: "application/json",
          },
        );
      },
      exchangeCode: async (authorizationCode) =>
        enableBankingFetch("/sessions", {
          method: "POST",
          body: JSON.stringify({ code: authorizationCode }),
        }),
      saveOwnerSession: async (currentOwner, session) => {
        await put(
          bankingOwnerSessionPath(currentOwner.sub),
          JSON.stringify({
            sealed: seal({
              ownerSub: currentOwner.sub,
              ownerEmail: currentOwner.email,
              session_id: session.session_id,
              accounts: session.accounts,
              aspsp: session.aspsp,
              savedAt: new Date().toISOString(),
            }),
          }),
          {
            access: "private",
            addRandomSuffix: false,
            allowOverwrite: false,
            contentType: "application/json",
          },
        );
      },
    });

    if (outcome === "already_connected") {
      return redirect("/?banking_error=bank_already_connected");
    }
    if (outcome === "invalid_session") {
      return redirect("/?banking_error=invalid_bank_session");
    }
    return redirect("/?banking=connected");
  } catch {
    return redirect("/?banking_error=secure_connection_failed");
  }
}
