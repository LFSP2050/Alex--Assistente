import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest, NextResponse } from "next/server.js";
import { createBankingHttpHandlers } from "../lib/banking-http.ts";

const OWNER = { sub: "owner-sub-1", email: "owner@example.com" };
const OTHER_OWNER = { sub: "owner-sub-2", email: "other@example.com" };
const STATE = "mock-oauth-state-123";
const PROVIDER_SESSION = {
  session_id: "mock-provider-session",
  accounts: [{ uid: "mock-account" }],
  aspsp: { name: "Banco Fictício" },
};

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decode(value) {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function makeHarness(overrides = {}) {
  const calls = [];
  const savedSessions = new Map();
  const claimedStates = new Set();
  const deps = {
    redirectUri: "https://preview.example/api/banking/enable/callback",
    getOwner: (request) => {
      const identity = request.headers.get("x-owner");
      if (identity === "owner-1") return OWNER;
      if (identity === "owner-2") return OTHER_OWNER;
      return null;
    },
    seal: encode,
    unseal: decode,
    newState: () => STATE,
    getOwnerSession: async (owner) => savedSessions.has(owner.sub),
    listAspsps: async (country) => {
      calls.push(["list", country]);
      return [{ name: "Banco Fictício", country }];
    },
    startAuthorization: async (input) => {
      calls.push(["start", input]);
      return { url: "https://bank.example/authorize?state=" + input.state };
    },
    claimState: async (state, owner) => {
      calls.push(["claim", state, owner.sub]);
      if (claimedStates.has(state)) throw new Error("state already claimed");
      claimedStates.add(state);
    },
    exchangeCode: async (code) => {
      calls.push(["exchange", code]);
      return PROVIDER_SESSION;
    },
    saveOwnerSession: async (owner, session) => {
      calls.push(["save", owner.sub, session.session_id]);
      savedSessions.set(owner.sub, session);
    },
    requireSameOrigin: (request) =>
      request.headers.get("origin") === request.nextUrl.origin
        ? null
        : NextResponse.json({ error: "origin denied" }, { status: 403 }),
    enforceRateLimit: () => null,
    readBoundedJson: async (request, maxBytes) => {
      const text = await request.text();
      if (Buffer.byteLength(text) > maxBytes) throw new Error("body too large");
      return JSON.parse(text);
    },
  };
  Object.assign(deps, overrides);
  return {
    handlers: createBankingHttpHandlers(deps),
    calls,
    savedSessions,
    claimedStates,
    deps,
  };
}

function postRequest({ owner = "owner-1", origin = "https://preview.example", body = { aspsp_name: "Banco Fictício" } } = {}) {
  const headers = {
    origin,
    "content-type": "application/json",
  };
  if (owner) headers["x-owner"] = owner;
  return new NextRequest("https://preview.example/api/banking/enable/start", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function callbackRequest({
  owner = "owner-1",
  state = STATE,
  code = "mock-authorization-code",
  cookieState = state,
  cookieOwner = OWNER,
  extraQuery = "",
} = {}) {
  const saved = cookieState === null
    ? null
    : { state: cookieState, createdAt: Date.now() - 1000, ownerSub: cookieOwner.sub, ownerEmail: cookieOwner.email };
  const headers = {};
  if (owner) headers["x-owner"] = owner;
  if (saved) headers.cookie = "alex_enable_banking_oauth=" + encode(saved);
  const query = extraQuery || "code=" + encodeURIComponent(code ?? "") + "&state=" + encodeURIComponent(state ?? "");
  return new NextRequest("https://preview.example/api/banking/enable/callback?" + query, { headers });
}

test("HTTP POST rejects cross-origin requests before reading the body or contacting provider", async () => {
  const { handlers, calls } = makeHarness();
  const response = await handlers.startConsent(postRequest({ origin: "https://attacker.example" }));
  assert.equal(response.status, 403);
  assert.deepEqual(calls, []);
});

test("HTTP POST requires an authenticated owner", async () => {
  const { handlers, calls } = makeHarness();
  const response = await handlers.startConsent(postRequest({ owner: null }));
  assert.equal(response.status, 401);
  assert.deepEqual(calls, []);
});

test("HTTP POST rejects malformed and oversized JSON with 400", async () => {
  const { handlers, calls } = makeHarness();
  const malformed = await handlers.startConsent(postRequest({ body: "{" }));
  assert.equal(malformed.status, 400);
  const oversized = await handlers.startConsent(postRequest({ body: { aspsp_name: "x".repeat(5000) } }));
  assert.equal(oversized.status, 400);
  assert.deepEqual(calls, []);
});

test("HTTP POST rejects invalid ASPSP names", async () => {
  const { handlers, calls } = makeHarness();
  const response = await handlers.startConsent(postRequest({ body: { aspsp_name: "x".repeat(121) } }));
  assert.equal(response.status, 400);
  assert.deepEqual(calls, []);
});

test("HTTP POST refuses to start a second connection for an owner", async () => {
  const { handlers, calls } = makeHarness({
    getOwnerSession: async () => true,
  });
  const response = await handlers.startConsent(postRequest());
  assert.equal(response.status, 409);
  assert.deepEqual(calls, []);
});

test("HTTP POST rejects an unsafe provider authorization URL and does not set OAuth cookie", async () => {
  const { handlers, calls } = makeHarness({
    startAuthorization: async () => {
      calls.push(["start"]);
      return { url: "http://not-secure.example/authorize" };
    },
  });
  const response = await handlers.startConsent(postRequest());
  assert.equal(response.status, 502);
  assert.equal(response.cookies.get("alex_enable_banking_oauth"), undefined);
  assert.deepEqual(calls, [["start"]]);
});

test("HTTP POST returns a safe URL and sets a short-lived HttpOnly SameSite cookie scoped to callback", async () => {
  const { handlers, calls } = makeHarness();
  const response = await handlers.startConsent(postRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    url: "https://bank.example/authorize?state=" + STATE,
  });
  const cookie = response.cookies.get("alex_enable_banking_oauth");
  assert.ok(cookie?.value);
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, "lax");
  assert.equal(cookie.path, "/api/banking/enable/callback");
  assert.equal(cookie.maxAge, 600);
  assert.equal(decode(cookie.value).ownerSub, OWNER.sub);
  assert.equal(decode(cookie.value).ownerEmail, OWNER.email);
  assert.equal(calls[0][0], "start");
  assert.equal(calls[0][1].aspspName, "Banco Fictício");
  assert.equal(calls[0][1].redirectUri, "https://preview.example/api/banking/enable/callback");
});

test("HTTP GET ASPSP list requires owner and validates country", async () => {
  const { handlers, calls } = makeHarness();
  const unauth = await handlers.listAspsps(new NextRequest("https://preview.example/api/banking/enable/start?country=PT"));
  assert.equal(unauth.status, 401);
  const invalid = await handlers.listAspsps(new NextRequest("https://preview.example/api/banking/enable/start?country=123", {
    headers: { "x-owner": "owner-1" },
  }));
  assert.equal(invalid.status, 400);
  const valid = await handlers.listAspsps(new NextRequest("https://preview.example/api/banking/enable/start?country=pt", {
    headers: { "x-owner": "owner-1" },
  }));
  assert.equal(valid.status, 200);
  assert.deepEqual(calls, [["list", "PT"]]);
});

test("HTTP callback requires the owner session and clears the OAuth cookie", async () => {
  const { handlers, calls } = makeHarness();
  const response = await handlers.completeConsent(callbackRequest({ owner: null }));
  assert.equal(response.status, 307);
  assert.match(response.headers.get("location"), /banking_error=owner_session_required/);
  assert.equal(response.cookies.get("alex_enable_banking_oauth")?.maxAge, 0);
  assert.deepEqual(calls, []);
});

test("HTTP callback rejects missing, mismatched and expired OAuth state before provider exchange", async () => {
  const { handlers, calls } = makeHarness();
  const missing = await handlers.completeConsent(callbackRequest({ cookieState: null }));
  assert.match(missing.headers.get("location"), /banking_error=invalid_or_expired_state/);
  const mismatchedOwner = await handlers.completeConsent(callbackRequest({ cookieOwner: OTHER_OWNER }));
  assert.match(mismatchedOwner.headers.get("location"), /banking_error=invalid_or_expired_state/);
  const expiredSaved = { state: STATE, createdAt: Date.now() - 11 * 60 * 1000, ownerSub: OWNER.sub, ownerEmail: OWNER.email };
  const expired = await handlers.completeConsent(new NextRequest(
    "https://preview.example/api/banking/enable/callback?code=mock-code&state=" + STATE,
    { headers: { "x-owner": "owner-1", cookie: "alex_enable_banking_oauth=" + encode(expiredSaved) } },
  ));
  assert.match(expired.headers.get("location"), /banking_error=invalid_or_expired_state/);
  assert.deepEqual(calls, []);
});

test("HTTP callback completes mocked claim, exchange and owner-scoped persistence in order", async () => {
  const { handlers, calls, savedSessions } = makeHarness();
  const response = await handlers.completeConsent(callbackRequest());
  assert.equal(response.status, 307);
  assert.match(response.headers.get("location"), /banking=connected/);
  assert.equal(response.cookies.get("alex_enable_banking_oauth")?.maxAge, 0);
  assert.deepEqual(calls, [
    ["claim", STATE, OWNER.sub],
    ["exchange", "mock-authorization-code"],
    ["save", OWNER.sub, PROVIDER_SESSION.session_id],
  ]);
  assert.equal(savedSessions.get(OWNER.sub).session_id, PROVIDER_SESSION.session_id);
});

test("HTTP callback blocks an already-connected owner before claiming or exchanging", async () => {
  const { handlers, calls } = makeHarness({
    getOwnerSession: async () => true,
  });
  const response = await handlers.completeConsent(callbackRequest());
  assert.match(response.headers.get("location"), /banking_error=bank_already_connected/);
  assert.deepEqual(calls, []);
});

test("HTTP callback stops a replayed state before provider exchange", async () => {
  const { handlers, calls } = makeHarness({
    claimState: async () => {
      calls.push(["claim-replay"]);
      throw new Error("state already claimed");
    },
  });
  const response = await handlers.completeConsent(callbackRequest());
  assert.match(response.headers.get("location"), /banking_error=secure_connection_failed/);
  assert.deepEqual(calls, [["claim-replay"]]);
});

test("HTTP callback does not persist an invalid provider session", async () => {
  const { handlers, calls, savedSessions } = makeHarness({
    exchangeCode: async (code) => {
      calls.push(["exchange", code]);
      return { session_id: "", accounts: [] };
    },
  });
  const response = await handlers.completeConsent(callbackRequest());
  assert.match(response.headers.get("location"), /banking_error=invalid_bank_session/);
  assert.equal(savedSessions.size, 0);
  assert.deepEqual(calls, [
    ["claim", STATE, OWNER.sub],
    ["exchange", "mock-authorization-code"],
  ]);
});

test("HTTP callback does not persist if provider exchange fails", async () => {
  const { handlers, calls, savedSessions } = makeHarness({
    exchangeCode: async (code) => {
      calls.push(["exchange", code]);
      throw new Error("mock provider failure");
    },
  });
  const response = await handlers.completeConsent(callbackRequest());
  assert.match(response.headers.get("location"), /banking_error=secure_connection_failed/);
  assert.equal(savedSessions.size, 0);
  assert.deepEqual(calls, [
    ["claim", STATE, OWNER.sub],
    ["exchange", "mock-authorization-code"],
  ]);
});

test("HTTP callback cancellation clears OAuth cookie without contacting provider", async () => {
  const { handlers, calls } = makeHarness();
  const response = await handlers.completeConsent(callbackRequest({
    extraQuery: "error=access_denied",
  }));
  assert.match(response.headers.get("location"), /banking_error=authorization_cancelled/);
  assert.equal(response.cookies.get("alex_enable_banking_oauth")?.maxAge, 0);
  assert.deepEqual(calls, []);
});
