import { put, get } from "@vercel/blob";
import { NextRequest, NextResponse } from "next/server";
import {
  bankingOwnerSessionPath,
  bankingStateClaimPath,
} from "@/lib/banking-security";
import { createBankingHttpHandlers } from "@/lib/banking-http";
import { enableBankingFetch } from "@/lib/enable-banking";
import { getGoogleSession, seal, unseal } from "@/lib/google-auth";

export const runtime = "nodejs";

const handlers = createBankingHttpHandlers({
  redirectUri: "",
  getOwner: getGoogleSession,
  seal,
  unseal,
  newState: () => {
    throw new Error("Consent-start dependency unavailable in this route.");
  },
  getOwnerSession: async (owner) => {
    const existing = await get(bankingOwnerSessionPath(owner.sub), {
      access: "private",
      useCache: false,
    });
    return Boolean(existing);
  },
  listAspsps: async () => {
    throw new Error("Consent-start dependency unavailable in this route.");
  },
  startAuthorization: async () => {
    throw new Error("Consent-start dependency unavailable in this route.");
  },
  claimState: async (state, owner) => {
    await put(
      bankingStateClaimPath(state),
      JSON.stringify({
        sealed: seal({
          ownerSub: owner.sub,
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
  exchangeCode: (code) =>
    enableBankingFetch("/sessions", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  saveOwnerSession: async (owner, session) => {
    await put(
      bankingOwnerSessionPath(owner.sub),
      JSON.stringify({
        sealed: seal({
          ownerSub: owner.sub,
          ownerEmail: owner.email,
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
  requireSameOrigin: () => null,
  enforceRateLimit: () => null,
  readBoundedJson: async () => {
    throw new Error("Consent-start dependency unavailable in this route.");
  },
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handlers.completeConsent(request);
}
