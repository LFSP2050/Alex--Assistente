import test from "node:test";
import assert from "node:assert/strict";
import { hasAlexOwnerSession, normalizeAlexOwnerEmail } from "../lib/alex-auth-policy.mjs";

const ownerSession = {
  access_token: "google-access",
  refresh_token: "google-refresh",
  owner_email: "pratas.luis2001@gmail.com",
};

test("accepts only the configured owner Google session", () => {
  assert.equal(hasAlexOwnerSession({ googleSession: ownerSession, ownerEmail: "pratas.luis2001@gmail.com" }), true);
});

test("normalizes email case and surrounding whitespace", () => {
  assert.equal(normalizeAlexOwnerEmail("  PRATAS.LUIS2001@GMAIL.COM "), "pratas.luis2001@gmail.com");
  assert.equal(hasAlexOwnerSession({ googleSession: ownerSession, ownerEmail: " PRATAS.LUIS2001@GMAIL.COM " }), true);
});

test("rejects a Google session belonging to another account", () => {
  assert.equal(hasAlexOwnerSession({ googleSession: { ...ownerSession, owner_email: "other@example.com" }, ownerEmail: "pratas.luis2001@gmail.com" }), false);
});

test("rejects missing or unconfigured owner identity", () => {
  assert.equal(hasAlexOwnerSession({ googleSession: ownerSession }), false);
  assert.equal(hasAlexOwnerSession({ googleSession: ownerSession, ownerEmail: "" }), false);
  assert.equal(hasAlexOwnerSession({ googleSession: null, ownerEmail: "pratas.luis2001@gmail.com" }), false);
});

test("rejects legacy or incomplete Google sessions without verified owner identity", () => {
  assert.equal(hasAlexOwnerSession({ googleSession: { access_token: "google", refresh_token: "refresh" }, ownerEmail: "pratas.luis2001@gmail.com" }), false);
  assert.equal(hasAlexOwnerSession({ googleSession: { ...ownerSession, owner_email: "" }, ownerEmail: "pratas.luis2001@gmail.com" }), false);
});

test("rejects sessions without both access and refresh tokens", () => {
  assert.equal(hasAlexOwnerSession({ googleSession: { ...ownerSession, refresh_token: "" }, ownerEmail: "pratas.luis2001@gmail.com" }), false);
  assert.equal(hasAlexOwnerSession({ googleSession: { ...ownerSession, access_token: "" }, ownerEmail: "pratas.luis2001@gmail.com" }), false);
});

test("rejects Todoist-only or persistent-only credentials as owner authentication", () => {
  assert.equal(hasAlexOwnerSession({ todoistSession: { access_token: "todoist" }, ownerEmail: "pratas.luis2001@gmail.com" }), false);
  assert.equal(hasAlexOwnerSession({ persistentGoogleSession: ownerSession, ownerEmail: "pratas.luis2001@gmail.com" }), false);
});
