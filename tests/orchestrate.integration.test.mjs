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

async function postApi(path, body, cookie, origin = baseUrl) {
  const headers = {
    "content-type": "application/json",
    origin,
    "x-forwarded-for": "127.0.0.1",
  };
  if (cookie) headers.cookie = cookie;
  const response = await fetch(baseUrl + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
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

test("orchestrator planner rejects anonymous requests before creating a plan", async () => {
  const response = await postApi("/api/orchestrator/plan", { goal: "Consulta a minha agenda" });
  assert.equal(response.status, 401, JSON.stringify(response.body));
  assert.match(response.body.error, /Liga uma conta Google ou Todoist/i);
});

test("orchestrator planner enforces same-origin requests", async () => {
  const response = await postApi("/api/orchestrator/plan", { goal: "Consulta a minha agenda" }, googleCookie(), "https://attacker.example");
  assert.equal(response.status, 403);
});

test("authenticated planner returns a deterministic read-only plan without executing it", async () => {
  const response = await postApi("/api/orchestrator/plan", {
    goal: "Consulta a minha agenda, tarefas no Todoist e publicações agendadas na Metricool",
  }, googleCookie());
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.status, "ready");
  assert.equal(response.body.execution, "not_started");
  assert.equal(response.body.writesEnabled, false);
  assert.equal(response.body.executionPolicy, "allow_list_only");
  assert.deepEqual(response.body.steps.map(step => step.intent), ["calendar", "tasks", "metricool"]);
  assert.match(response.body.message, /Nenhum agente foi executado/);
});

test("planner marks write requests for confirmation and never enables writes", async () => {
  const response = await postApi("/api/orchestrator/plan", {
    goal: "Cria uma reunião na agenda e publica nas redes sociais",
  }, googleCookie());
  assert.equal(response.status, 200);
  assert.equal(response.body.writesEnabled, false);
  assert.ok(response.body.steps.every(step => step.action === "confirm" && step.requiresUserConfirmation));
});

test("planner validates malformed and oversized goals", async () => {
  const malformed = await postApi("/api/orchestrator/plan", { goal: "   " }, googleCookie());
  assert.equal(malformed.status, 400);
  const oversized = await postApi("/api/orchestrator/plan", { goal: "x".repeat(2001) }, googleCookie());
  assert.equal(oversized.status, 400);
});

test("orchestrator executor rejects anonymous requests before checking runtime storage", async () => {
  const response = await postApi("/api/orchestrator/execute", {
    goal: "Consulta a minha agenda",
    idempotencyKey: "integration-test-001",
  });
  assert.equal(response.status, 401, JSON.stringify(response.body));
});

test("orchestrator executor validates owner requests before requiring Cloudflare D1", async () => {
  const missingKey = await postApi("/api/orchestrator/execute", {
    goal: "Consulta a minha agenda",
  }, googleCookie());
  assert.equal(missingKey.status, 400);
  assert.match(missingKey.body.error, /chave de idempotência/i);

  const validRead = await postApi("/api/orchestrator/execute", {
    goal: "Consulta a minha agenda",
    idempotencyKey: "integration-test-002",
  }, googleCookie());
  assert.equal(validRead.status, 503);
  assert.match(validRead.body.error, /ambiente Cloudflare/i);
});

test("anonymous conversation is rejected before Gemini can be reached", async () => {
  const response = await post("Olá, ALEX");
  assert.equal(response.status, 401, JSON.stringify(response.body));
  assert.match(response.body.error, /Liga primeiro uma conta Google ou Todoist/);
});

test("anonymous research is rejected before Firecrawl can be reached", async () => {
  const response = await post("Pesquisa notícias recentes sobre Portugal");
  assert.equal(response.status, 401);
  assert.match(response.body.error, /Liga primeiro uma conta Google ou Todoist/);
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

test("valid owner Google session passes the research gate without calling Firecrawl", async () => {
  const response = await post("Pesquisa notícias recentes sobre Portugal", googleCookie());
  assert.equal(response.status, 503, JSON.stringify(response.body));
  assert.equal(response.body.error, "Firecrawl ainda não está configurado no servidor.");
});

test("Google-only session is required for calendar; expired test session fails before network access", async () => {
  const cookie = googleCookie({ expires_at: Date.now() - 60_000 });
  const response = await post("Consulta a minha agenda", cookie);
  assert.equal(response.status, 400, JSON.stringify(response.body));
  assert.equal(response.body.error, "Pedido inválido ou erro interno do orquestrador.");
});

test("valid owner Todoist session passes conversation gate without calling Gemini", async () => {
  const response = await post("Olá, ALEX", todoistCookie());
  assert.equal(response.status, 500);
  assert.equal(response.body.error, "A chave Gemini não está configurada no servidor.");
});

test("valid owner Todoist session passes research gate without calling Firecrawl", async () => {
  const response = await post("Pesquisa notícias recentes sobre Portugal", todoistCookie());
  assert.equal(response.status, 503);
  assert.equal(response.body.error, "Firecrawl ainda não está configurado no servidor.");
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
