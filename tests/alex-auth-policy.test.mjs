import test from "node:test";
import assert from "node:assert/strict";
import { hasAlexProviderSession, resolveAlexProviderSessions } from "../lib/alex-auth-policy.mjs";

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

test("loads persistent Google when no browser provider session exists", async () => {
  const sessions = await resolveAlexProviderSessions({
    loadPersistentGoogleSession: async () => ({ access_token: "google-stored" }),
    loadPersistentTodoistSession: async () => null,
  });
  assert.equal(sessions.persistentGoogleSession.access_token, "google-stored");
});

test("loads persistent Todoist when no browser provider session exists", async () => {
  const sessions = await resolveAlexProviderSessions({
    loadPersistentGoogleSession: async () => null,
    loadPersistentTodoistSession: async () => ({ access_token: "todoist-stored" }),
  });
  assert.equal(sessions.persistentTodoistSession.access_token, "todoist-stored");
});

test("keeps checking the other provider if one persistent store fails", async () => {
  const sessions = await resolveAlexProviderSessions({
    loadPersistentGoogleSession: async () => { throw new Error("Blob unavailable"); },
    loadPersistentTodoistSession: async () => ({ access_token: "todoist-stored" }),
  });
  assert.equal(sessions.persistentGoogleSession, null);
  assert.equal(sessions.persistentTodoistSession.access_token, "todoist-stored");
});

test("does not read persistent stores when a browser session already exists", async () => {
  let reads = 0;
  const sessions = await resolveAlexProviderSessions({
    googleSession: { access_token: "google-cookie" },
    loadPersistentGoogleSession: async () => { reads++; return null; },
    loadPersistentTodoistSession: async () => { reads++; return null; },
  });
  assert.equal(sessions.googleSession.access_token, "google-cookie");
  assert.equal(reads, 0);
});


test("prefers the browser Google session and falls back to the persistent session", async () => {
  const { selectGoogleSession } = await import("../lib/alex-auth-policy.mjs");
  const browser = { access_token: "browser" };
  const persistent = { access_token: "persistent" };
  assert.equal(selectGoogleSession(browser, persistent), browser);
  assert.equal(selectGoogleSession(null, persistent), persistent);
  assert.equal(selectGoogleSession(null, null), null);
});
