import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";

const secret = "chat-integration-test-secret-32-bytes-minimum";
const ownerEmail = "alex-owner@example.test";
const port = 4100 + (process.pid % 1000);
const baseUrl = `http://localhost:${port}`;
let server;

process.env.AUTH_SECRET = secret;
process.env.ALEX_ALLOWED_GOOGLE_EMAIL = ownerEmail;
delete process.env.GEMINI_API_KEY;

function googleCookie() {
  const key = createHash("sha256").update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const session = {
    access_token: "test-google-access-token",
    refresh_token: "test-google-refresh-token",
    expires_at: Date.now() + 60 * 60 * 1000,
    email: ownerEmail,
    sub: "test-google-sub",
  };
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(session), "utf8"), cipher.final()]);
  const sealed = [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
  return "alex_google_session=" + sealed;
}

async function post(body, { origin = baseUrl, cookie } = {}) {
  const headers = {
    "content-type": "application/json",
    origin,
    "x-forwarded-for": "127.0.0.1",
  };
  if (cookie) headers.cookie = cookie;
  const response = await fetch(baseUrl + "/api/chat", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  server = spawn(process.execPath, [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "localhost",
    "--port",
    String(port),
  ], {
    env: {
      ...process.env,
      PORT: String(port),
      HOSTNAME: "localhost",
      VERCEL_ENV: "preview",
      AUTH_SECRET: secret,
      ALEX_ALLOWED_GOOGLE_EMAIL: ownerEmail,
      GEMINI_API_KEY: "",
    },
    stdio: "ignore",
  });

  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Next.js server exited before becoming ready.");
    try {
      await fetch(baseUrl, { signal: AbortSignal.timeout(1000) });
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (!ready) {
    server.kill("SIGTERM");
    throw new Error("Next.js server did not become ready within 20 seconds.");
  }
});

after(() => {
  if (server && server.exitCode === null) server.kill("SIGTERM");
});

test("anonymous chat passes authentication and reaches model configuration", async () => {
  const response = await post({ messages: [{ role: "user", content: "Olá" }] });
  assert.equal(response.status, 500, JSON.stringify(response.body));
  assert.equal(response.body.error, "A chave Gemini não está configurada no servidor.");
});

test("chat rejects requests from a different origin", async () => {
  const response = await post({ messages: [{ role: "user", content: "Olá" }] }, {
    origin: "https://attacker.example",
  });
  assert.equal(response.status, 403, JSON.stringify(response.body));
});

test("chat rejects missing and invalid message arrays", async () => {
  const cookie = googleCookie();
  const missing = await post({}, { cookie });
  assert.equal(missing.status, 400, JSON.stringify(missing.body));
  assert.match(missing.body.error, /Escreve uma mensagem/);

  const invalid = await post({ messages: [{ role: "assistant", content: "Não sou uma mensagem do utilizador final." }] }, { cookie });
  assert.equal(invalid.status, 400, JSON.stringify(invalid.body));
});

test("valid owner session passes authentication but missing Gemini configuration blocks upstream call", async () => {
  const response = await post({ messages: [{ role: "user", content: "Responde apenas ALEX." }] }, {
    cookie: googleCookie(),
  });
  assert.equal(response.status, 500, JSON.stringify(response.body));
  assert.equal(response.body.error, "A chave Gemini não está configurada no servidor.");
});
