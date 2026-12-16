import test from "node:test";
import assert from "node:assert/strict";
import {
  bankingOwnerSessionPath,
  bankingStateClaimPath,
  completeBankingCallback,
  isValidBankingOAuthState,
  isValidBankingProviderSession,
  safeBankingAuthorizationUrl,
} from "../lib/banking-security.ts";

const owner = { sub: "google-sub-123", email: "owner@example.com" };
const otherOwner = { sub: "google-sub-456", email: "other@example.com" };
const now = 1_800_000_000_000;
const valid = {
  state: "random-state-value",
  createdAt: now - 60_000,
  ownerSub: owner.sub,
  ownerEmail: owner.email,
};
const providerSession = {
  session_id: "provider-session-123",
  accounts: [{ uid: "account-1" }],
  aspsp: { name: "Example Bank" },
};

test("owner storage path is deterministic and scoped to the owner", () => {
  const first = bankingOwnerSessionPath(owner.sub);
  assert.equal(first, bankingOwnerSessionPath(owner.sub));
  assert.match(first, /^alex\\/private\\/enable-banking\\/[a-f0-9]{64}\\.json$/);
  assert.notEqual(first, bankingOwnerSessionPath("another-owner"));
});

test("state claim path is deterministic and does not expose the state", () => {
  const first = bankingStateClaimPath(valid.state);
  assert.equal(first, bankingStateClaimPath(valid.state));
  assert.match(first, /^alex\\/private\\/enable-banking-state\\/[a-f0-9]{64}\\.json$/);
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

test("accepts only safe HTTPS authorization URLs", () => {
  assert.equal(safeBankingAuthorizationUrl("https://bank.example/authorize?state=abc"), "https://bank.example/authorize?state=abc");
  assert.equal(safeBankingAuthorizationUrl("https://bank.example"), "https://bank.example/");
});

test("rejects unsafe or malformed authorization URLs", () => {
  for (const value of [
    "http://bank.example/authorize",
    "javascript:alert(1)",
    "https://user:password@bank.example/authorize",
    "not a url",
    "",
    null,
    42,
    "https://bank.example/" + "x".repeat(4097),
  ]) {
    assert.equal(safeBankingAuthorizationUrl(value), null);
  }
});

test("accepts a structurally valid provider session", () => {
  assert.equal(isValidBankingProviderSession(providerSession), true);
});

test("rejects malformed or oversized provider sessions", () => {
  assert.equal(isValidBankingProviderSession(null), false);
  assert.equal(isValidBankingProviderSession({ session_id: "", accounts: [] }), false);
  assert.equal(isValidBankingProviderSession({ session_id: "   ", accounts: [] }), false);
  assert.equal(isValidBankingProviderSession({ session_id: "x".repeat(513), accounts: [] }), false);
  assert.equal(isValidBankingProviderSession({ session_id: "valid", accounts: "not-an-array" }), false);
  assert.equal(isValidBankingProviderSession({ session_id: "valid", accounts: Array(101).fill({}) }), false);
});

test("mocked callback completes claim, exchange and owner-scoped save in order", async () => {
  const calls = [];
  const result = await completeBankingCallback(owner, valid.state, "mock-code", {
    hasOwnerSession: async (currentOwner) => {
      calls.push(["has", currentOwner.sub]);
      return false;
    },
    claimState: async (state, currentOwner) => calls.push(["claim", state, currentOwner.sub]),
    exchangeCode: async (code) => {
      calls.push(["exchange", code]);
      return providerSession;
    },
    saveOwnerSession: async (currentOwner, session) => calls.push(["save", currentOwner.sub, session.session_id]),
  });

  assert.equal(result, "connected");
  assert.deepEqual(calls, [
    ["has", owner.sub],
    ["claim", valid.state, owner.sub],
    ["exchange", "mock-code"],
    ["save", owner.sub, providerSession.session_id],
  ]);
});

test("mocked callback refuses an already connected owner before claiming or exchanging", async () => {
  const calls = [];
  const result = await completeBankingCallback(owner, valid.state, "mock-code", {
    hasOwnerSession: async (currentOwner) => {
      calls.push(["has", currentOwner.sub]);
      return true;
    },
    claimState: async () => calls.push(["claim"]),
    exchangeCode: async () => {
      calls.push(["exchange"]);
      return providerSession;
    },
    saveOwnerSession: async () => calls.push(["save"]),
  });

  assert.equal(result, "already_connected");
  assert.deepEqual(calls, [["has", owner.sub]]);
});

test("mocked callback stops on a replayed state claim", async () => {
  const calls = [];
  await assert.rejects(() => completeBankingCallback(owner, valid.state, "mock-code", {
    hasOwnerSession: async () => false,
    claimState: async () => {
      calls.push("claim");
      throw new Error("create-only claim already exists");
    },
    exchangeCode: async () => {
      calls.push("exchange");
      return providerSession;
    },
    saveOwnerSession: async () => calls.push("save"),
  }), /create-only claim already exists/);
  assert.deepEqual(calls, ["claim"]);
});

test("mocked callback does not save an invalid provider response", async () => {
  const calls = [];
  const result = await completeBankingCallback(owner, valid.state, "mock-code", {
    hasOwnerSession: async () => false,
    claimState: async () => calls.push("claim"),
    exchangeCode: async () => {
      calls.push("exchange");
      return { session_id: "", accounts: [] };
    },
    saveOwnerSession: async () => calls.push("save"),
  });

  assert.equal(result, "invalid_session");
  assert.deepEqual(calls, ["claim", "exchange"]);
});

test("mocked callback does not save when provider exchange fails", async () => {
  const calls = [];
  await assert.rejects(() => completeBankingCallback(owner, valid.state, "mock-code", {
    hasOwnerSession: async () => false,
    claimState: async () => calls.push("claim"),
    exchangeCode: async () => {
      calls.push("exchange");
      throw new Error("provider unavailable");
    },
    saveOwnerSession: async () => calls.push("save"),
  }), /provider unavailable/);
  assert.deepEqual(calls, ["claim", "exchange"]);
});

test("mocked callback passes the exact owner identity to persistence", async () => {
  let savedOwner;
  const result = await completeBankingCallback(otherOwner, valid.state, "mock-code", {
    hasOwnerSession: async () => false,
    claimState: async (_state, currentOwner) => assert.deepEqual(currentOwner, otherOwner),
    exchangeCode: async () => providerSession,
    saveOwnerSession: async (currentOwner) => {
      savedOwner = currentOwner;
    },
  });
  assert.equal(result, "connected");
  assert.deepEqual(savedOwner, otherOwner);
});
