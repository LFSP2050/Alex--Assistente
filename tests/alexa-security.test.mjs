import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import {
  isExpectedAlexaSkill, isFreshAlexaTimestamp, normalizeAlexaCertificateUrl, verifyAlexaBodySignature,
} from "../lib/alexa-security.ts";

test("accepts the official Alexa certificate URL shape", () => {
  assert.equal(normalizeAlexaCertificateUrl("https://s3.amazonaws.com/echo.api/echo-api-cert.pem"),
    "https://s3.amazonaws.com/echo.api/echo-api-cert.pem");
});

test("rejects certificate URLs outside Amazon's allowed host, protocol, port and path", () => {
  for (const value of [
    "http://s3.amazonaws.com/echo.api/cert.pem",
    "https://evil.example/echo.api/cert.pem",
    "https://s3.amazonaws.com.evil.example/echo.api/cert.pem",
    "https://s3.amazonaws.com/other/cert.pem",
    "https://s3.amazonaws.com:444/echo.api/cert.pem",
    "https://user@s3.amazonaws.com/echo.api/cert.pem",
    "https://s3.amazonaws.com/echo.api//cert.pem",
    "https://s3.amazonaws.com/echo.api/cert.pem?next=https://evil.example",
  ]) assert.throws(() => normalizeAlexaCertificateUrl(value));
});

test("accepts only timestamps within 150 seconds in either direction", () => {
  const now = Date.parse("2026-12-16T00:00:00.000Z");
  assert.equal(isFreshAlexaTimestamp("2026-12-16T00:00:00.000Z", now), true);
  assert.equal(isFreshAlexaTimestamp("2026-12-15T23:57:30.000Z", now), true);
  assert.equal(isFreshAlexaTimestamp("2026-12-15T23:57:29.000Z", now), false);
  assert.equal(isFreshAlexaTimestamp("not-a-date", now), false);
});

test("requires the exact Alexa skill application ID", () => {
  const id = "amzn1.ask.skill.167e0f00-960b-4964-8e62-f8eb0fc48b19";
  assert.equal(isExpectedAlexaSkill({ session: { application: { applicationId: id } } }, id), true);
  assert.equal(isExpectedAlexaSkill({ context: { System: { application: { applicationId: id } } } }, id), true);
  assert.equal(isExpectedAlexaSkill({ session: { application: { applicationId: "other" } } }, id), false);
});

test("verifies the exact raw request body with RSA-SHA256", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const body = '{"version":"1.0","request":{"type":"LaunchRequest"}}';
  const signer = createSign("RSA-SHA256");
  signer.update(body, "utf8");
  signer.end();
  const signature = signer.sign(privateKey, "base64");
  assert.equal(verifyAlexaBodySignature(body, publicKey, signature), true);
  assert.equal(verifyAlexaBodySignature(body + " ", publicKey, signature), false);
});
