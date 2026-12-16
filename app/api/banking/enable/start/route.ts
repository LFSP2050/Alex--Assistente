import { get } from "@vercel/blob";
import { NextRequest, NextResponse } from "next/server";
import { bankingOwnerSessionPath } from "@/lib/banking-security";
import { createBankingHttpHandlers } from "@/lib/banking-http";
import { ENABLE_BANKING_REDIRECT_URI, enableBankingFetch, newBankingState } from "@/lib/enable-banking";
import { getGoogleSession, seal, unseal } from "@/lib/google-auth";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";

export const runtime = "nodejs";

const handlers = createBankingHttpHandlers({
  redirectUri: ENABLE_BANKING_REDIRECT_URI,
  getOwner: getGoogleSession,
  seal,
  unseal,
  newState: newBankingState,
  getOwnerSession: async (owner) => {
    const existing = await get(bankingOwnerSessionPath(owner.sub), {
      access: "private",
      useCache: false,
    });
    return Boolean(existing);
  },
  listAspsps: (country) =>
    enableBankingFetch("/aspsps?country=" + encodeURIComponent(country)),
  startAuthorization: (input) =>
    enableBankingFetch("/auth", {
      method: "POST",
      body: JSON.stringify({
        access: { valid_until: input.validUntil },
        aspsp: { name: input.aspspName, country: "PT" },
        state: input.state,
        redirect_url: input.redirectUri,
        psu_type: "personal",
        language: "pt",
      }),
    }),
  claimState: async () => {
    throw new Error("Callback dependency unavailable in this route.");
  },
  exchangeCode: async () => {
    throw new Error("Callback dependency unavailable in this route.");
  },
  saveOwnerSession: async () => {
    throw new Error("Callback dependency unavailable in this route.");
  },
  requireSameOrigin,
  enforceRateLimit,
  readBoundedJson,
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handlers.listAspsps(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handlers.startConsent(request);
}
