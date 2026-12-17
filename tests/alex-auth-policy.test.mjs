import test from "node:test";
import assert from "node:assert/strict";
import { hasAlexProviderSession } from "../lib/alex-auth-policy.mjs";

test("accepts a valid Google cookie session", () => {
  assert.equal(hasAlexProviderSession({ googleSession: { access_token: "google" } }), true);
});

test("accepts a valid Todoist cookie session", () => {
  assert.equal(hasAlexProviderSession({ todoistSession: { access_token: "todoist" } }), true);
});

test("accepts a persistent Google session without a browser cookie", () => {
  assert.equal(hasAlexProviderSession({ persistentGoogleSession: { access_token: "stored-google" } }), true);
});

test("accepts a persistent Todoist session without a browser cookie", () => {
  assert.equal(hasAlexProviderSession({ persistentTodoistSession: { access_token: "stored" } }), true);
});

test("rejects requests without any provider session", () => {
  assert.equal(hasAlexProviderSession({}), false);
});

test("rejects null and invalid session values", () => {
  assert.equal(hasAlexProviderSession({ googleSession: null, todoistSession: null, persistentTodoistSession: null }), false);
  assert.equal(hasAlexProviderSession({ googleSession: false, todoistSession: 0 }), false);
});
