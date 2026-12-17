import test from "node:test";
import assert from "node:assert/strict";
import { hasAlexProviderSession } from "../lib/alex-auth-policy.mjs";

test("accepts a Google session held by this browser", () => {
  assert.equal(hasAlexProviderSession({ googleSession: { access_token: "google" } }), true);
});

test("accepts a Todoist session held by this browser", () => {
  assert.equal(hasAlexProviderSession({ todoistSession: { access_token: "todoist" } }), true);
});

test("rejects persistent Google sessions as interactive browser authentication", () => {
  assert.equal(hasAlexProviderSession({ persistentGoogleSession: { access_token: "stored-google" } }), false);
});

test("rejects persistent Todoist sessions as interactive browser authentication", () => {
  assert.equal(hasAlexProviderSession({ persistentTodoistSession: { access_token: "stored-todoist" } }), false);
});

test("rejects requests without a browser provider session", () => {
  assert.equal(hasAlexProviderSession({}), false);
  assert.equal(hasAlexProviderSession({ googleSession: null, todoistSession: null }), false);
});
