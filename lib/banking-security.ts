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
