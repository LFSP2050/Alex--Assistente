import { createHash } from "node:crypto";

export type BankingOAuthState = {
  state: string;
  createdAt: number;
  ownerSub: string;
  ownerEmail: string;
};

export type BankingOwner = {
  sub: string;
  email: string;
};

export type BankingProviderSession = {
  session_id: string;
  accounts: unknown[];
  aspsp?: unknown;
};

export type BankingCallbackDependencies = {
  hasOwnerSession: (owner: BankingOwner) => Promise<boolean>;
  claimState: (state: string, owner: BankingOwner) => Promise<void>;
  exchangeCode: (code: string) => Promise<unknown>;
  saveOwnerSession: (owner: BankingOwner, session: BankingProviderSession) => Promise<void>;
};

export function bankingOwnerSessionPath(sub: string) {
  const owner = createHash("sha256").update(sub).digest("hex");
  return `alex/private/enable-banking/${owner}.json`;
}

export function bankingStateClaimPath(state: string) {
  const digest = createHash("sha256").update(state).digest("hex");
  return `alex/private/enable-banking-state/${digest}.json`;
}

export function isValidBankingOAuthState(
  saved: BankingOAuthState | null,
  code: string | null,
  state: string | null,
  owner: BankingOwner,
  now = Date.now(),
) {
  return Boolean(
    code &&
    code.length <= 4096 &&
    state &&
    state.length <= 256 &&
    saved &&
    state === saved.state &&
    Number.isFinite(saved.createdAt) &&
    saved.createdAt <= now + 30_000 &&
    now - saved.createdAt <= 10 * 60 * 1000 &&
    saved.ownerSub === owner.sub &&
    saved.ownerEmail === owner.email
  );
}

export function safeBankingAuthorizationUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function isValidBankingProviderSession(value: unknown): value is BankingProviderSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Record<string, unknown>;
  return (
    typeof session.session_id === "string" &&
    session.session_id.trim().length > 0 &&
    session.session_id.length <= 512 &&
    Array.isArray(session.accounts) &&
    session.accounts.length <= 100
  );
}

/** Executes the callback's one-time claim, provider exchange and owner-scoped save in order. */
export async function completeBankingCallback(
  owner: BankingOwner,
  state: string,
  code: string,
  dependencies: BankingCallbackDependencies,
): Promise<"connected" | "already_connected" | "invalid_session"> {
  if (await dependencies.hasOwnerSession(owner)) return "already_connected";
  await dependencies.claimState(state, owner);
  const session = await dependencies.exchangeCode(code);
  if (!isValidBankingProviderSession(session)) return "invalid_session";
  await dependencies.saveOwnerSession(owner, session);
  return "connected";
}
