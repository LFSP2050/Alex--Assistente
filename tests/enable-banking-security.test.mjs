import test from "node:test";
import assert from "node:assert/strict";
import {
  bankingOwnerSessionPath,
  bankingStateClaimPath,
  isValidBankingOAuthState,
} from "../lib/banking-security.ts";

const owner = { sub: "google-sub-123", email: "owner@example.com" };
const now = 1_800_000_000_000;
const valid = {
  state: "random-state-value",
  createdAt: now - 60_000,
  ownerSub: owner.sub,
  ownerEmail: owner.email,
};

test("owner storage path is deterministic and scoped to the owner", () => {
  const first = bankingOwnerSessionPath(owner.sub);
  assert.equal(first, bankingOwnerSessionPath(owner.sub));
  assert.match(first, /^alex\/private\/enable-banking\/[a-f0-9]{64}\.json$/);
  assert.notEqual(first, bankingOwnerSessionPath("another-owner"));
});

test("state claim path is deterministic and does not expose the state", () => {
  const first = bankingStateClaimPath(valid.state);
  assert.equal(first, bankingStateClaimPath(valid.state));
  assert.match(first, /^alex\/private\/enable-banking-state\/[a-f0-9]{64}\.json$/);
  assert.ok(!first.includes(valid.state));
  assert.notEqual(first, bankingStateClaimPath("different-state"));
});

test("accepts a matching, unexpired state for the same owner", () => {
  assert.equal(isValidBankingOAuthState(valid, "authorization-code", valid.state, owner, now), true);
});

test("rejects missing state, code, or saved cookie", () => {
  assert.equal(isValidBankingOAuthState(null, "authorization-code", valid.state, owner, now), false);
  assert.equal(isValidBankingOAuthState(valid, null, valid.state, owner, now), false);
  assert.equal(isValidBankingOAuthState(valid, "authorization-code", null, owner, now), false);
});

test("rejects mismatched state and owner identity", () => {
  assert.equal(isValidBankingOAuthState(valid, "authorization-code", "wrong-state", owner, now), false);
  assert.equal(isValidBankingOAuthState({ ...valid, ownerSub: "other-sub" }, "authorization-code", valid.state, owner, now), false);
  assert.equal(isValidBankingOAuthState({ ...valid, ownerEmail: "other@example.com" }, "authorization-code", valid.state, owner, now), false);
});

test("rejects expired, implausibly future, and malformed timestamps", () => {
  assert.equal(isValidBankingOAuthState({ ...valid, createdAt: now - 10 * 60 * 1000 - 1 }, "authorization-code", valid.state, owner, now), false);
  assert.equal(isValidBankingOAuthState({ ...valid, createdAt: now + 30_001 }, "authorization-code", valid.state, owner, now), false);
  assert.equal(isValidBankingOAuthState({ ...valid, createdAt: Number.NaN }, "authorization-code", valid.state, owner, now), false);
});

test("rejects oversized callback parameters", () => {
  assert.equal(isValidBankingOAuthState(valid, "x".repeat(4097), valid.state, owner, now), false);
  assert.equal(isValidBankingOAuthState(valid, "authorization-code", "x".repeat(257), owner, now), false);
});
