import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { parseGitHubAppPrivateKey } from "../lib/github-app-evolution.ts";

function makePem(type = "pkcs8") {
  return generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type, format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  }).privateKey;
}

test("accepts standard PKCS8 and PKCS1 PEM keys", () => {
  for (const type of ["pkcs8", "pkcs1"]) {
    assert.equal(parseGitHubAppPrivateKey(makePem(type)).asymmetricKeyType, "rsa");
  }
});

test("normalizes escaped newlines, CRLF, BOM and wrapping quotes", () => {
  const pem = makePem();
  const escaped = '"' + pem.replace(/\n/g, "\\n") + '"';
  const crlf = "\uFEFF'" + pem.replace(/\n/g, "\r\n") + "'";
  assert.equal(parseGitHubAppPrivateKey(escaped).asymmetricKeyType, "rsa");
  assert.equal(parseGitHubAppPrivateKey(crlf).asymmetricKeyType, "rsa");
});

test("accepts a base64-encoded PEM", () => {
  const pem = makePem();
  const encoded = Buffer.from(pem, "utf8").toString("base64");
  assert.equal(parseGitHubAppPrivateKey(encoded).asymmetricKeyType, "rsa");
});

test("rejects malformed keys without echoing supplied key material", () => {
  const supplied = "not-a-private-key";
  assert.throws(
    () => parseGitHubAppPrivateKey(supplied),
    (error) => error instanceof Error &&
      error.message.includes("not valid PEM") &&
      !error.message.includes(supplied),
  );
});
