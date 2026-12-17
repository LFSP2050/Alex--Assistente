import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedPushEndpoint } from "../lib/push-endpoint-policy.mjs";

test("accepts known browser push endpoints", () => {
  assert.equal(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/example"), true);
  assert.equal(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/example"), true);
  assert.equal(isAllowedPushEndpoint("https://web.push.apple.com/Qabc"), true);
});

test("rejects arbitrary HTTPS destinations", () => {
  assert.equal(isAllowedPushEndpoint("https://example.com/push"), false);
  assert.equal(isAllowedPushEndpoint("https://127.0.0.1/push"), false);
  assert.equal(isAllowedPushEndpoint("https://localhost/push"), false);
});

test("rejects lookalike hosts, credentials, ports and non-HTTPS URLs", () => {
  assert.equal(isAllowedPushEndpoint("https://fcm.googleapis.com.attacker.test/push"), false);
  assert.equal(isAllowedPushEndpoint("https://attacker.test@fcm.googleapis.com/push"), false);
  assert.equal(isAllowedPushEndpoint("https://fcm.googleapis.com:8443/push"), false);
  assert.equal(isAllowedPushEndpoint("http://fcm.googleapis.com/push"), false);
});

test("rejects malformed, oversized and root-only URLs", () => {
  assert.equal(isAllowedPushEndpoint("not a URL"), false);
  assert.equal(isAllowedPushEndpoint("https://fcm.googleapis.com/"), false);
  assert.equal(isAllowedPushEndpoint("https://fcm.googleapis.com/" + "a".repeat(4096)), false);
});
