import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

const secret = "orchestrate-integration-test-secret-32-bytes-minimum";
const ownerEmail = "alex-owner@example.test";
const port = 3100 + (process.pid % 1000);
const baseUrl = `http://localhost:${port}`;
let server;
let serverOutput = "";

process.env.AUTH_SECRET = secret;
process.env.ALEX_ALLOWED_GOOGLE_EMAIL = ownerEmail;
delete process.env.GEMINI_API_KEY;
delete process.env.FIRECRAWL_API_KEY;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;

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

function googleCookie(overrides = {}) {
  return sealedCookie("alex_google_session", {
    access_token: "test-google-access-token",
    refresh_token: "test-google-refresh-token",
    expires_at: Date.now() + 60 * 60 * 1000,
    email: ownerEmail,
    sub: "test-google-sub",
    ...overrides,
  });
}

function todoistCookie(overrides = {}) {
  return sealedCookie("alex_todoist_session", {
    access_token: "test-todoist-access-token",
    expires_at: Date.now() + 60 * 60 * 1000,
    scope: "data:read",
    owner_email: ownerEmail,
    ...overrides,
  });
}

async function post(message, cookie) {
  const headers = {
    "content-type": "application/json",
    origin: baseUrl,
    "x-forwarded-for": "127.0.0.1",
  };
  if (cookie) headers.cookie = cookie;
  const response = await fetch(baseUrl + "/api/orchestrate", {
    method: "POST",
    headers,
    body: JSON.stringify({ message }),
  });
  return { status: response.status, body: await response.json() };
}

async function postCommand(command) {
  const response = await fetch(baseUrl + "/api/commands", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
      "x-forwarded-for": "127.0.0.1",
    },
    body: JSON.stringify({ command }),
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
      FIRECRAWL_API_KEY: "",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const captureServerOutput = (chunk) => {
    serverOutput = (serverOutput + chunk.toString()).slice(-12_000);
  };
  server.stdout?.on("data", captureServerOutput);
  server.stderr?.on("data", captureServerOutput);

  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Next.js server exited before becoming ready (exit " + server.exitCode + "). Output: " + serverOutput.replace(/(AUTH_SECRET|GOOGLE_CLIENT_SECRET|GEMINI_API_KEY|FIRECRAWL_API_KEY)=\\S+/g, "$1=[redacted]"));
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

test("Metricool capability reaches its authenticated connector instead of falling through to model.chat", async () => {
  const response = await post("Consulta o Metricool", googleCookie());
  assert.ok([401, 503].includes(response.status), JSON.stringify(response.body));
  assert.match(response.body.error, /Metricool/i);
});

test("anonymous conversation is rejected before Gemini can be reached", async () => {
  const response = await post("Olá, ALEX");
  assert.equal(response.status, 401, JSON.stringify(response.body));
  assert.match(response.body.error, /Liga primeiro uma conta Google ou Todoist ao ALEX/);
});

test("anonymous research is rejected before Firecrawl can be reached", async () => {
  const response = await post("Pesquisa notícias recentes sobre Portugal");
  assert.equal(response.status, 401);
  assert.match(response.body.error, /Inicia sessão na conta proprietária do ALEX para pesquisar/);
});

test("anonymous calendar access is rejected", async () => {
  const response = await post("Consulta a minha agenda");
  assert.equal(response.status, 401);
  assert.match(response.body.error, /liga o Google Calendar/i);
});

test("informational agent catalog remains available without an account", async () => {
  const response = await post("lista de agentes");
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.policy, "read_only");
  assert.equal(response.body.intent, "agents");
  assert.equal(typeof response.body.reply, "string");
});

test("system status remains available without an account", async () => {
  const response = await post("estado do sistema");
  assert.equal(response.status, 200);
  assert.equal(response.body.policy, "read_only");
  assert.equal(response.body.intent, "status");
  assert.match(response.body.reply, /conectividade real dos serviços não foi verificada/i);
  assert.match(response.body.reply, /não é um teste de ligação/i);
});

test("command status labels catalogue counts as implementation, not connectivity", async () => {
  const response = await postCommand("estado do sistema");
  assert.equal(response.status, 200);
  assert.equal(response.body.summary.connectivity, "not_checked");
  assert.match(response.body.statusNote, /conectividade real das contas e serviços não foi testada/i);
});

test("valid owner Google session passes the conversation gate without calling Gemini", async () => {
  const response = await post("Olá, ALEX", googleCookie());
  assert.equal(response.status, 500, JSON.stringify(response.body));
  assert.equal(response.body.error, "A chave Gemini não está configurada no servidor.");
});

test("valid owner Google session reaches free public web search without Firecrawl", async () => {
  const response = await post("Pesquisa notícias recentes sobre Portugal", googleCookie());
  // The Next.js app runs in a child process; a fetch mock in this process
  // cannot intercept its outbound request. Keep CI independent of provider uptime.
  assert.notEqual(response.status, 401, JSON.stringify(response.body));
  assert.ok([200, 502].includes(response.status), JSON.stringify(response.body));
  if (response.status === 200) {
    assert.equal(response.body.agent, "ALEX Web Search");
    assert.equal(response.body.metered, false);
    assert.ok(Number.isInteger(response.body.resultCount));
    assert.ok(Array.isArray(response.body.results));
  } else {
    assert.match(response.body.error, /pesquisa pública|serviço público/i);
  }
});

test("Google-only session is required for calendar; expired test session fails before network access", async () => {
  const cookie = googleCookie({ expires_at: Date.now() - 60_000 });
  const response = await post("Consulta a minha agenda", cookie);
  assert.equal(response.status, 400, JSON.stringify(response.body));
  assert.equal(response.body.error, "Pedido inválido ou erro interno do orquestrador.");
});

test("Todoist-only persistent session cannot authorize ALEX conversation", async () => {
  const response = await post("Olá, ALEX", todoistCookie());
  assert.equal(response.status, 401);
  assert.match(response.body.error, /conta proprietária do ALEX|conta Google/);
});

test("Todoist-only persistent session cannot authorize public research", async () => {
  const response = await post("Pesquisa notícias recentes sobre Portugal", todoistCookie());
  assert.equal(response.status, 401);
  assert.match(response.body.error, /conta proprietária do ALEX/);
});

test("Todoist session cannot authorize Google Calendar access", async () => {
  const response = await post("Consulta a minha agenda", todoistCookie());
  assert.equal(response.status, 401);
  assert.match(response.body.error, /liga o Google Calendar/i);
});

test("tampered Google session cookie is rejected", async () => {
  const response = await post("Olá, ALEX", googleCookie() + "tampered");
  assert.equal(response.status, 401);
});


test("browser calendar access never falls back to a persistent server-side Google session", async () => {
  const source = await readFile(new URL("../app/api/orchestrate/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /getPersistentGoogleSession/);
  assert.match(source, /const cookieSession = getGoogleSession\(request\);/);
  assert.match(source, /if \(!cookieSession\) return NextResponse\.json/);
});

test("run history is not available without an authenticated owner session", async () => {
  const response = await fetch(baseUrl + "/api/orchestrate/runs");
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.match(body.error, /Liga uma conta Google ou Todoist/i);
});
