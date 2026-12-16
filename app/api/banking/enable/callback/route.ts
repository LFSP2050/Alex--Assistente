import { createHash } from "node:crypto";
import { put, get } from "@vercel/blob";
import { NextRequest, NextResponse } from "next/server";
import { enableBankingFetch } from "@/lib/enable-banking";
import { getGoogleSession, seal, unseal } from "@/lib/google-auth";

export const runtime = "nodejs";

const OAUTH_COOKIE = "alex_enable_banking_oauth";

type BankingOAuthState = {
  state: string;
  createdAt: number;
  ownerSub: string;
  ownerEmail: string;
};

function ownerSessionPath(sub: string) {
  const owner = createHash("sha256").update(sub).digest("hex");
  return `alex/private/enable-banking/${owner}.json`;
}

function stateClaimPath(state: string) {
  const digest = createHash("sha256").update(state).digest("hex");
  return `alex/private/enable-banking-state/${digest}.json`;
}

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
  if (
    !code || code.length > 4096 ||
    !state || state.length > 256 ||
    !saved ||
    state !== saved.state ||
    typeof saved.createdAt !== "number" ||
    saved.createdAt > Date.now() + 30_000 ||
    Date.now() - saved.createdAt > 10 * 60 * 1000 ||
    saved.ownerSub !== owner.sub ||
    saved.ownerEmail !== owner.email
  ) {
    return redirect("/?banking_error=invalid_or_expired_state");
  }

  try {
    const sessionPath = ownerSessionPath(owner.sub);
    const existing = await get(sessionPath, { access: "private", useCache: false });
    if (existing) return redirect("/?banking_error=bank_already_connected");

    // Create-only claim makes a callback state usable once, including across serverless instances.
    await put(stateClaimPath(state), JSON.stringify({
      sealed: seal({ ownerSub: owner.sub, claimedAt: new Date().toISOString() }),
    }), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });

    const session = await enableBankingFetch("/sessions", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    if (
      typeof session?.session_id !== "string" ||
      session.session_id.length < 1 ||
      session.session_id.length > 512 ||
      !Array.isArray(session?.accounts) ||
      session.accounts.length > 100
    ) {
      return redirect("/?banking_error=invalid_bank_session");
    }

    // The owner-scoped record is create-only: a second authorization cannot silently replace it.
    await put(sessionPath, JSON.stringify({
      sealed: seal({
        ownerSub: owner.sub,
        ownerEmail: owner.email,
        session_id: session.session_id,
        accounts: session.accounts,
        aspsp: session.aspsp,
        savedAt: new Date().toISOString(),
      }),
    }), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });

    return redirect("/?banking=connected");
  } catch {
    return redirect("/?banking_error=secure_connection_failed");
  }
}
