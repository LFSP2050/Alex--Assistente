import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";

const secret = "todoist-disconnect-integration-secret-32-bytes";
const ownerEmail = "alex-owner@example.test";
const otherEmail = "other@example.test";
const port = 5100 + (process.pid % 1000);
const baseUrl = `http://localhost:${port}`;
let server;
let serverOutput = "";

function sealedCookie(name, value) {
  const key = createHash("sha256").update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return name + "=" + [
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

function todoistCookie(email = ownerEmail) {
  return sealedCookie("alex_todoist_session", {
    access_token: "test-todoist-access-token",
    refresh_token: "test-todoist-refresh-token",
    expires_at: Date.now() + 60 * 60 * 1000,
    scope: "data:read",
    owner_email: email,
  });
}

async function disconnect({ cookie, origin = baseUrl } = {}) {
  const headers = { origin, "x-forwarded-for": "127.0.0.1" };
  if (cookie) headers.cookie = cookie;
  const response = await fetch(baseUrl + "/api/auth/todoist/disconnect", {
    method: "POST",
    headers,
  });
  return { response, body: await response.json() };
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
      NODE_ENV: "production",
      AUTH_SECRET: secret,
      ALEX_ALLOWED_GOOGLE_EMAIL: ownerEmail,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = (chunk) => {
    serverOutput = (serverOutput + chunk.toString()).slice(-8000);
  };
  server.stdout.on("data", capture);
  server.stderr.on("data", capture);

  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Next.js server exited before becoming ready (code ${server.exitCode}, signal ${server.signalCode}).\n${serverOutput}`);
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

test("anonymous request cannot disconnect Todoist", async () => {
  const { response, body } = await disconnect();
  assert.equal(response.status, 401, JSON.stringify(body));
  assert.equal(body.ok, undefined);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("cross-origin request is rejected before session revocation", async () => {
  const { response } = await disconnect({ cookie: todoistCookie(), origin: "https://attacker.example" });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("session belonging to a different owner is rejected", async () => {
  const { response, body } = await disconnect({ cookie: todoistCookie(otherEmail) });
  assert.equal(response.status, 401, JSON.stringify(body));
  assert.equal(response.headers.get("set-cookie"), null);
});

test("valid owner session disconnects and expires the browser cookie in Preview", async () => {
  const { response, body } = await disconnect({ cookie: todoistCookie() });
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.deepEqual(body, { ok: true });
  const setCookie = response.headers.get("set-cookie") || "";
  assert.match(setCookie, /alex_todoist_session=/);
  assert.match(setCookie, /Max-Age=0/i);
  assert.match(setCookie, /Path=\//i);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
});
