import { randomBytes, createHash } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { seal, unseal } from "@/lib/google-auth";
import { getD1PrivateStore } from "./d1-runtime.ts";

const MCP_URL = "https://ai.metricool.com/mcp";
const RESOURCE = "https://ai.metricool.com/mcp";
const COOKIE = "alex_metricool_oauth";
const TIMEOUT_MS = 15_000;
const PROTOCOL_VERSION = "2025-11-25";

type OAuthMetadata = {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
  client_id_metadata_document_supported?: boolean;
  issuer: string;
};
type OAuthStart = {
  state: string;
  verifier: string;
  redirectUri: string;
  resource: string;
  metadata: OAuthMetadata;
  clientId: string;
  clientSecret?: string;
  tokenEndpointAuthMethod: string;
};
export type MetricoolMcpSession = {
  owner: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  tokenEndpointAuthMethod: string;
  resource: string;
  updatedAt: string;
};
type StoredSession = { version: 1; status?: "connected" | "revoked"; sealed?: string; updatedAt: string };
type SessionSnapshot = { session: MetricoolMcpSession; etag: string };

function blobPath() {
  if (getD1PrivateStore()) return "alex/private/metricool-mcp-session-cloudflare.json";
  if (process.env.VERCEL_ENV === "production") return "alex/private/metricool-mcp-session.json";
  if (process.env.VERCEL_ENV === "preview") return "alex/private/metricool-mcp-session-preview.json";
  return null;
}
function safeHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      (url.hostname === "metricool.com" || url.hostname.endsWith(".metricool.com"));
  } catch { return false; }
}
function metadataUrl(issuer: string, suffix: string) {
  const url = new URL(issuer);
  const path = url.pathname.replace(/\/$/, "");
  return url.origin + "/.well-known/" + suffix + path;
}
async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!text || text.length > 256_000) throw new Error("Resposta OAuth/MCP inválida.");
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch { throw new Error("Resposta OAuth/MCP não contém JSON válido."); }
}
async function discoverResourceMetadata() {
  const init = {
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "ALEX", version: "1.0.0" } },
  };
  let challenge = "";
  try {
    const response = await fetch(MCP_URL, {
      method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" },
      body: JSON.stringify(init), cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    challenge = response.headers.get("www-authenticate") || "";
  } catch { /* use standard OAuth resource metadata discovery below */ }

  const match = challenge.match(/resource_metadata="([^"]+)"/i);
  const candidates = [
    ...(match && safeHttpsUrl(match[1]) ? [match[1]] : []),
    "https://ai.metricool.com/.well-known/oauth-protected-resource/mcp",
    "https://ai.metricool.com/.well-known/oauth-protected-resource",
  ];
  for (const candidate of [...new Set(candidates)]) {
    try {
      const response = await fetch(candidate, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) continue;
      const data = await readJson(response);
      const servers = Array.isArray(data.authorization_servers) ? data.authorization_servers : [];
      if (servers.length && typeof servers[0] === "string" && safeHttpsUrl(servers[0])) {
        return { resourceMetadata: data, issuer: servers[0] as string };
      }
    } catch { /* try next standards-compliant metadata location */ }
  }
  throw new Error("O servidor Metricool não publicou metadados OAuth acessíveis. Não é seguro inventar os endpoints de autorização.");
}
async function discoverAuthorizationServer(issuer: string): Promise<OAuthMetadata> {
  const urls = [
    metadataUrl(issuer, "oauth-authorization-server"),
    new URL(issuer).origin + "/.well-known/oauth-authorization-server",
    metadataUrl(issuer, "openid-configuration"),
    new URL(issuer).origin + "/.well-known/openid-configuration",
  ];
  for (const candidate of [...new Set(urls)]) {
    try {
      const response = await fetch(candidate, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) continue;
      const data = await readJson(response);
      if (safeHttpsUrl(data.authorization_endpoint) && safeHttpsUrl(data.token_endpoint) &&
          typeof data.issuer === "string") {
        return {
          authorization_endpoint: data.authorization_endpoint,
          token_endpoint: data.token_endpoint,
          ...(safeHttpsUrl(data.registration_endpoint) ? { registration_endpoint: data.registration_endpoint } : {}),
          client_id_metadata_document_supported: data.client_id_metadata_document_supported === true,
          issuer: data.issuer,
        };
      }
    } catch { /* try the next metadata format */ }
  }
  throw new Error("O servidor de autorização Metricool não anunciou endpoints OAuth e registo dinâmico compatíveis.");
}
function alexOAuthBaseUrl() {
  if (getD1PrivateStore()) {
    const raw = (process.env.ALEX_APP_URL || "").trim();
    let base: URL;
    try { base = new URL(raw); } catch { throw new Error("ALEX_APP_URL não está configurado para OAuth Metricool no Cloudflare."); }
    if (base.protocol !== "https:" || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
      throw new Error("ALEX_APP_URL tem de ser uma origem HTTPS válida para OAuth Metricool.");
    }
    return base.origin;
  }
  if (process.env.VERCEL_ENV === "production") return "https://alex-assistente.vercel.app";
  if (process.env.VERCEL_ENV === "preview") {
    // OAuth cookies are host-only. Use the stable Git branch URL so the
    // start request and provider callback return to the same browser origin.
    const host = (process.env.VERCEL_BRANCH_URL || "").trim().toLowerCase();
    if (!host || !/^[a-z0-9.-]+\.vercel\.app$/.test(host)) throw new Error("O domínio estável da branch Preview do ALEX não está disponível para OAuth.");
    return "https://" + host;
  }
  throw new Error("OAuth Metricool requer um domínio HTTPS publicado do ALEX.");
}
function setOAuthCookie(response: NextResponse, value: string) {
  response.cookies.set(COOKIE, value, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
    path: "/api/auth/callback/metricool", maxAge: 600,
  });
}
export function clearMetricoolOAuthCookie(response: NextResponse) {
  response.cookies.set(COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/auth/callback/metricool", maxAge: 0 });
}
export function getMetricoolOAuthCookie(request: NextRequest) {
  const value = request.cookies.get(COOKIE)?.value;
  return value ? unseal<OAuthStart>(value) : null;
}
export async function beginMetricoolOAuth(request: NextRequest, response: NextResponse) {
  const { issuer } = await discoverResourceMetadata();
  const metadata = await discoverAuthorizationServer(issuer);
  const baseUrl = alexOAuthBaseUrl();
  const redirectUri = new URL("/api/auth/callback/metricool", baseUrl).toString();
  let clientId: string;
  let clientSecret: string | undefined;
  let tokenEndpointAuthMethod = "none";

  if (metadata.client_id_metadata_document_supported) {
    clientId = new URL("/api/oauth/metricool/client-metadata", baseUrl).toString();
  } else if (metadata.registration_endpoint) {
    const registrationResponse = await fetch(metadata.registration_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        client_name: "ALEX — Assistente pessoal",
        application_type: "web",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!registrationResponse.ok) throw new Error("Metricool recusou o registo OAuth do ALEX (" + registrationResponse.status + ").");
    const registration = await readJson(registrationResponse);
    if (typeof registration.client_id !== "string") throw new Error("O registo OAuth Metricool não devolveu um client_id válido.");
    clientId = registration.client_id;
    clientSecret = typeof registration.client_secret === "string" ? registration.client_secret : undefined;
    tokenEndpointAuthMethod = typeof registration.token_endpoint_auth_method === "string" ? registration.token_endpoint_auth_method : "none";
  } else {
    throw new Error("O servidor OAuth Metricool não anuncia suporte CIMD nem Dynamic Client Registration. É necessária uma credencial OAuth pré-registada; não foi usado nenhum endpoint inventado.");
  }

  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const start: OAuthStart = {
    state, verifier, redirectUri, resource: RESOURCE, metadata,
    clientId,
    ...(clientSecret ? { clientSecret } : {}),
    tokenEndpointAuthMethod,
  };
  setOAuthCookie(response, seal(start));
  const authorization = new URL(metadata.authorization_endpoint);
  authorization.search = new URLSearchParams({
    response_type: "code", client_id: start.clientId, redirect_uri: redirectUri,
    code_challenge: challenge, code_challenge_method: "S256", state, resource: RESOURCE,
    scope: "mcp:read mcp:write",
  }).toString();
  return authorization;
}
function validSession(value: unknown): value is MetricoolMcpSession {
  if (!value || typeof value !== "object") return false;
  const session = value as MetricoolMcpSession;
  return typeof session.owner === "string" && Boolean(session.owner) &&
    typeof session.accessToken === "string" && session.accessToken.length > 10 &&
    Number.isFinite(session.expiresAt) && safeHttpsUrl(session.tokenEndpoint) &&
    typeof session.clientId === "string" && typeof session.resource === "string";
}
async function readStoredSession(owner: string): Promise<SessionSnapshot | null> {
  const path = blobPath();
  if (!path) return null;
  const d1 = getD1PrivateStore();
  if (d1) {
    const stored = await d1.read(path);
    if (!stored) return null;
    const parsed = JSON.parse(stored.value) as StoredSession;
    if (parsed.version !== 1 || (parsed.status !== undefined && parsed.status !== "connected" && parsed.status !== "revoked")) {
      throw new Error("A sessão Metricool guardada está inválida.");
    }
    if (parsed.status === "revoked") return null;
    if (typeof parsed.sealed !== "string") throw new Error("A sessão Metricool guardada está inválida.");
    const session = unseal<MetricoolMcpSession>(parsed.sealed);
    if (!validSession(session) || session.owner !== owner) return null;
    return { session, etag: String(stored.version) };
  }
  const { get } = await import("@vercel/blob");
  const result = await get(path, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const raw = await new Response(result.stream).text();
  const parsed = JSON.parse(raw) as StoredSession;
  if (parsed.version !== 1 || (parsed.status !== undefined && parsed.status !== "connected" && parsed.status !== "revoked")) {
    throw new Error("A sessão Metricool guardada está inválida.");
  }
  if (parsed.status === "revoked") return null;
  if (typeof parsed.sealed !== "string") throw new Error("A sessão Metricool guardada está inválida.");
  const session = unseal<MetricoolMcpSession>(parsed.sealed);
  if (!validSession(session) || session.owner !== owner) return null;
  return { session, etag: result.blob.etag };
}
export async function saveMetricoolMcpSession(session: MetricoolMcpSession) {
  const path = blobPath();
  if (!path) throw new Error("A ligação persistente Metricool só pode ser guardada num runtime persistente suportado.");
  const value = JSON.stringify({ version: 1, status: "connected", sealed: seal(session), updatedAt: new Date().toISOString() } satisfies StoredSession);
  const d1 = getD1PrivateStore();
  if (d1) {
    await d1.write(path, value);
    return;
  }
  const { put } = await import("@vercel/blob");
  await put(path, value, {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json",
  });
}
export async function getMetricoolMcpSession(owner: string) {
  const stored = await readStoredSession(owner);
  return stored?.session ?? null;
}
export async function removeMetricoolMcpSession() {
  const path = blobPath();
  if (!path) return;
  const d1 = getD1PrivateStore();
  if (d1) {
    // Keep a versioned tombstone so an in-flight refresh with an older CAS version cannot resurrect a revoked token.
    await d1.write(path, JSON.stringify({ version: 1, status: "revoked", updatedAt: new Date().toISOString() } satisfies StoredSession));
    return;
  }
  const { del } = await import("@vercel/blob");
  await del(path);
}
export async function completeMetricoolOAuth(code: string, state: string, start: OAuthStart, owner: string) {
  if (!code || !state || state !== start.state || !owner) throw new Error("Estado OAuth Metricool inválido ou expirado.");
  const body = new URLSearchParams({
    grant_type: "authorization_code", code, redirect_uri: start.redirectUri,
    client_id: start.clientId, code_verifier: start.verifier, resource: start.resource,
  });
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" };
  if (start.clientSecret && start.tokenEndpointAuthMethod === "client_secret_post") body.set("client_secret", start.clientSecret);
  if (start.clientSecret && start.tokenEndpointAuthMethod === "client_secret_basic") {
    headers.Authorization = "Basic " + Buffer.from(start.clientId + ":" + start.clientSecret).toString("base64");
  }
  const response = await fetch(start.metadata.token_endpoint, {
    method: "POST", headers, body, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("A troca do código OAuth Metricool falhou (" + response.status + ").");
  const token = await readJson(response);
  if (typeof token.access_token !== "string") throw new Error("Metricool não devolveu um access token válido.");
  const session: MetricoolMcpSession = {
    owner, accessToken: token.access_token,
    ...(typeof token.refresh_token === "string" ? { refreshToken: token.refresh_token } : {}),
    expiresAt: Date.now() + Number(token.expires_in || 3600) * 1000,
    tokenEndpoint: start.metadata.token_endpoint, clientId: start.clientId,
    ...(start.clientSecret ? { clientSecret: start.clientSecret } : {}),
    tokenEndpointAuthMethod: start.tokenEndpointAuthMethod, resource: start.resource,
    updatedAt: new Date().toISOString(),
  };
  await saveMetricoolMcpSession(session);
  return session;
}
const refreshesInFlight = new Map<string, Promise<MetricoolMcpSession>>();

async function readFreshSessionAfterConflict(owner: string): Promise<MetricoolMcpSession | null> {
  // Blob metadata can briefly lag a conditional write. Re-read before
  // reporting a conflict; never fall back to the token we just rotated.
  for (const delay of [0, 100, 250, 500, 900]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const latest = await readStoredSession(owner);
    if (latest && latest.session.expiresAt > Date.now() + 60_000) return latest.session;
  }
  return null;
}

async function refreshSession(snapshot: SessionSnapshot): Promise<MetricoolMcpSession> {
  const current = snapshot.session;
  if (!current.refreshToken) throw new Error("A autorização Metricool expirou. Liga novamente a conta.");
  const body = new URLSearchParams({
    grant_type: "refresh_token", refresh_token: current.refreshToken,
    client_id: current.clientId, resource: current.resource,
  });
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" };
  if (current.clientSecret && current.tokenEndpointAuthMethod === "client_secret_post") body.set("client_secret", current.clientSecret);
  if (current.clientSecret && current.tokenEndpointAuthMethod === "client_secret_basic") {
    headers.Authorization = "Basic " + Buffer.from(current.clientId + ":" + current.clientSecret).toString("base64");
  }
  const response = await fetch(current.tokenEndpoint, { method: "POST", headers, body, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) {
    // Another serverless instance may have rotated a one-time refresh token
    // first. Prefer its newly persisted session instead of forcing relinking.
    const latest = await readFreshSessionAfterConflict(current.owner);
    if (latest && latest.accessToken !== current.accessToken) return latest;
    throw new Error("Não foi possível renovar a autorização Metricool (" + response.status + "). Atualiza novamente; se persistir, será necessário voltar a ligar a conta.");
  }
  const token = await readJson(response);
  if (typeof token.access_token !== "string") throw new Error("Metricool não devolveu um token renovado válido.");
  const next: MetricoolMcpSession = {
    ...current, accessToken: token.access_token,
    ...(typeof token.refresh_token === "string" ? { refreshToken: token.refresh_token } : {}),
    expiresAt: Date.now() + Number(token.expires_in || 3600) * 1000,
    updatedAt: new Date().toISOString(),
  };
  const path = blobPath();
  if (!path) throw new Error("O armazenamento seguro Metricool não está disponível.");
  try {
    const value = JSON.stringify({ version: 1, status: "connected", sealed: seal(next), updatedAt: next.updatedAt } satisfies StoredSession);
    const d1 = getD1PrivateStore();
    if (d1) {
      const expectedVersion = Number(snapshot.etag);
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          !(await d1.compareAndSwap(path, expectedVersion, value))) {
        throw Object.assign(new Error("Conflito de versão ao renovar sessão Metricool em D1."), { status: 412 });
      }
    } else {
      const { put } = await import("@vercel/blob");
      await put(path, value, {
        access: "private", addRandomSuffix: false, allowOverwrite: true, ifMatch: snapshot.etag, contentType: "application/json",
      });
    }
  } catch {
    const latest = await readFreshSessionAfterConflict(current.owner);
    if (latest) return latest;
    throw new Error("A renovação Metricool entrou em conflito e a sessão atualizada ainda não ficou disponível. Tenta atualizar novamente; não é necessário desligar a conta.");
  }
  return next;
}
async function getValidSession(owner: string) {
  const snapshot = await readStoredSession(owner);
  if (!snapshot) throw new Error("Metricool ainda não está ligado ao website ALEX.");
  if (snapshot.session.expiresAt > Date.now() + 60_000) return snapshot.session;

  // Coalesce refreshes within this serverless instance to avoid rotating
  // the same refresh token from parallel status and scheduler requests.
  const active = refreshesInFlight.get(owner);
  if (active) return active;

  const pending = refreshSession(snapshot);
  refreshesInFlight.set(owner, pending);
  try {
    return await pending;
  } finally {
    if (refreshesInFlight.get(owner) === pending) refreshesInFlight.delete(owner);
  }
}
type RpcResponse = { result?: Record<string, unknown>; error?: { message?: string; code?: number } };
function parseRpc(text: string): RpcResponse {
  if (!text) throw new Error("Metricool devolveu uma resposta MCP vazia.");
  const dataLines = text.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim());
  const jsonText = dataLines.length ? dataLines[dataLines.length - 1] : text;
  try { return JSON.parse(jsonText) as RpcResponse; } catch { throw new Error("Resposta MCP Metricool inválida."); }
}
async function rpc(url: string, token: string, method: string, params: Record<string, unknown>, id: number, sessionId?: string, protocolVersion = PROTOCOL_VERSION) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + token,
      "Content-Type": "application/json",
      "Accept": "application/json, text/event-stream",
      "MCP-Protocol-Version": protocolVersion,
      ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("Metricool MCP respondeu HTTP " + response.status + ".");
  return { body: parseRpc(await response.text()), sessionId: response.headers.get("Mcp-Session-Id") || sessionId, protocolVersion };
}
async function openMcpSession(session: MetricoolMcpSession) {
  const init = await rpc(MCP_URL, session.accessToken, "initialize", {
    protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "ALEX", version: "1.0.0" },
  }, 1);
  if (init.body.error) throw new Error(init.body.error.message || "Falha ao iniciar sessão MCP Metricool.");
  const negotiated = typeof init.body.result?.protocolVersion === "string" ? init.body.result.protocolVersion : PROTOCOL_VERSION;
  const initialized = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + session.accessToken,
      "Content-Type": "application/json",
      "Accept": "application/json, text/event-stream",
      "MCP-Protocol-Version": negotiated,
      ...(init.sessionId ? { "Mcp-Session-Id": init.sessionId } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!initialized.ok) throw new Error("Metricool recusou a inicialização da sessão MCP (" + initialized.status + ").");
  return { sessionId: init.sessionId, protocolVersion: negotiated };
}
export async function listMetricoolTools(owner: string) {
  const session = await getValidSession(owner);
  const connection = await openMcpSession(session);
  const listed = await rpc(MCP_URL, session.accessToken, "tools/list", {}, 2, connection.sessionId, connection.protocolVersion);
  if (listed.body.error) throw new Error(listed.body.error.message || "Não foi possível listar ferramentas Metricool.");
  const tools = Array.isArray(listed.body.result?.tools) ? listed.body.result!.tools as Array<Record<string, unknown>> : [];
  return tools.slice(0, 40).flatMap(tool => {
    if (typeof tool.name !== "string" || !/^[a-zA-Z0-9_.-]{1,100}$/.test(tool.name)) return [];
    const schema = tool.inputSchema && typeof tool.inputSchema === "object" && !Array.isArray(tool.inputSchema)
      ? tool.inputSchema as Record<string, unknown>
      : {};
    return [{
      name: tool.name,
      description: typeof tool.description === "string" ? tool.description.slice(0, 500) : "",
      inputSchema: schema,
    }];
  });
}

export async function callMetricoolTool(owner: string, toolName: string, args: Record<string, unknown> = {}) {
  const session = await getValidSession(owner);
  const connection = await openMcpSession(session);
  const listed = await rpc(MCP_URL, session.accessToken, "tools/list", {}, 2, connection.sessionId, connection.protocolVersion);
  if (listed.body.error) throw new Error(listed.body.error.message || "Não foi possível listar ferramentas Metricool.");
  const tools = Array.isArray(listed.body.result?.tools) ? listed.body.result!.tools as Array<Record<string, unknown>> : [];
  const tool = tools.find(item => item.name === toolName);
  if (!tool) throw new Error("A ferramenta Metricool pedida não está disponível: " + toolName + ".");
  const called = await rpc(MCP_URL, session.accessToken, "tools/call", { name: toolName, arguments: args }, 3, connection.sessionId, connection.protocolVersion);
  if (called.body.error) throw new Error(called.body.error.message || "A ferramenta Metricool falhou.");
  const result = called.body.result ?? {};
  if (result.isError === true) {
    const content = Array.isArray(result.content) ? result.content : [];
    const message = content.map(item => item && typeof item === "object" && typeof (item as Record<string, unknown>).text === "string" ? (item as Record<string, unknown>).text : "").filter(Boolean).join("\n");
    throw new Error(message.slice(0, 500) || "Metricool devolveu um erro na ferramenta.");
  }
  return { result, tool };
}
export function extractMetricoolToolContent(result: Record<string, unknown>): unknown {
  const content = Array.isArray(result.content) ? result.content : [];
  const text = content.map(item => item && typeof item === "object" && typeof (item as Record<string, unknown>).text === "string" ? (item as Record<string, unknown>).text as string : "").filter(Boolean);
  if (text.length === 1) {
    try { return JSON.parse(text[0]); } catch { return text[0]; }
  }
  if (text.length) return text;
  return result.structuredContent ?? result;
}
export function makeOAuthStart() {
  return { state: randomBytes(32).toString("base64url"), verifier: randomBytes(48).toString("base64url") };
}

export async function callMetricoolToolByAliases(
  owner: string,
  candidates: string[],
  values: Record<string, unknown> = {},
) {
  const session = await getValidSession(owner);
  const connection = await openMcpSession(session);
  const listed = await rpc(MCP_URL, session.accessToken, "tools/list", {}, 2, connection.sessionId, connection.protocolVersion);
  if (listed.body.error) throw new Error(listed.body.error.message || "Não foi possível listar ferramentas Metricool.");
  const tools = Array.isArray(listed.body.result?.tools) ? listed.body.result!.tools as Array<Record<string, unknown>> : [];
  const tool = tools.find(item => typeof item.name === "string" && candidates.includes(item.name));
  if (!tool || typeof tool.name !== "string") throw new Error("Nenhuma das ferramentas Metricool necessárias está disponível: " + candidates.join(", ") + ".");
  const schema = tool.inputSchema && typeof tool.inputSchema === "object" ? tool.inputSchema as Record<string, unknown> : {};
  const properties = schema.properties && typeof schema.properties === "object" ? schema.properties as Record<string, unknown> : {};
  const aliases: Record<string, string[]> = {
    blogid: ["brandId", "brand_id", "blogId", "blog_id"],
    network: ["network", "socialNetwork", "social_network"],
    connector: ["connector", "type"],
    from: ["from", "fromDate", "from_date", "start", "startDate", "start_date"],
    to: ["to", "toDate", "to_date", "end", "endDate", "end_date"],
    metrics: ["metrics", "metricNames", "metric_names"],
    brandid: ["brandId", "brand_id", "blogId", "blog_id"],
    fromdate: ["from", "fromDate", "from_date"],
    todate: ["to", "toDate", "to_date"],
    timezone: ["timezone"],
    extendedrange: ["extendedRange", "extended_range"],
    date: ["date"],
    info: ["info"],
    text: ["text"],
    media: ["media"],
    providers: ["providers"],
  };
  const args: Record<string, unknown> = {};
  for (const key of Object.keys(properties)) {
    const normalized = key.toLowerCase().replace(/[_-]/g, "");
    const choices = aliases[normalized] ?? [key];
    const source = choices.find(candidate => Object.prototype.hasOwnProperty.call(values, candidate));
    if (source) args[key] = values[source];
  }
  const required = Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : [];
  const missing = required.filter(key => !Object.prototype.hasOwnProperty.call(args, key));
  if (missing.length) throw new Error("Não foi possível preencher os campos obrigatórios da ferramenta Metricool: " + missing.join(", ") + ".");
  const called = await rpc(MCP_URL, session.accessToken, "tools/call", { name: tool.name, arguments: args }, 3, connection.sessionId, connection.protocolVersion);
  if (called.body.error) throw new Error(called.body.error.message || "A ferramenta Metricool falhou.");
  const result = called.body.result ?? {};
  if (result.isError === true) {
    const content = Array.isArray(result.content) ? result.content : [];
    const message = content.map(item => item && typeof item === "object" && typeof (item as Record<string, unknown>).text === "string" ? (item as Record<string, unknown>).text : "").filter(Boolean).join("\n");
    throw new Error(message.slice(0, 500) || "Metricool devolveu um erro na ferramenta.");
  }
  return { result, tool, toolName: tool.name };
}
