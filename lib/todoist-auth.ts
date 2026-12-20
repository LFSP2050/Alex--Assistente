import { createHash, randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { isAllowedOwnerEmail, seal, unseal } from "@/lib/google-auth";
import { decodePersistentSession } from "@/lib/persistent-session";
import { persistTodoistRefresh } from "@/lib/todoist-token-refresh";
import { getD1PrivateStore } from "./d1-runtime.ts";
import { resolvePublicAppBaseUrl } from "./public-app-url.ts";

export type TodoistSession = {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope: string;
  owner_email: string;
};

type TodoistState = {
  version: 2;
  status: "connected" | "revoked";
  generation: number;
  sealed?: string;
  updatedAt: string;
};
type StateSnapshot = { state: TodoistState; etag: string; legacy: boolean };

const COOKIE = "alex_todoist_oauth";
const SESSION_COOKIE = "alex_todoist_session";
const BLOB = "alex/private/todoist-session.json";
function appBaseUrl() {
  return resolvePublicAppBaseUrl({
    d1Enabled: Boolean(getD1PrivateStore()),
    alexAppUrl: process.env.ALEX_APP_URL,
    vercelEnv: process.env.VERCEL_ENV,
    vercelBranchUrl: process.env.VERCEL_BRANCH_URL,
  });
}
export function todoistClientId() {
  return process.env.TODOIST_CLIENT_ID?.trim() || appBaseUrl() + "/oauth/client-metadata.json";
}
export function todoistRedirectUri() {
  return process.env.TODOIST_REDIRECT_URI?.trim() || appBaseUrl() + "/api/auth/callback/todoist";
}

function isPersistentRuntime() {
  return Boolean(getD1PrivateStore()) || process.env.VERCEL_ENV === "production";
}
function isPersistenceConflict(error: unknown) {
  if (error && typeof error === "object" && (error as { name?: unknown }).name === "BlobPreconditionFailedError") return true;
  if (!error || typeof error !== "object") return false;
  const value = error as { status?: unknown; statusCode?: unknown; code?: unknown; name?: unknown };
  return value.status === 409 || value.status === 412 || value.statusCode === 409 ||
    value.statusCode === 412 || value.code === "blob_precondition_failed" ||
    value.name === "BlobPreconditionFailedError";
}

export function createTodoistAuthorization() {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://app.todoist.com/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: todoistClientId(),
    scope: "data:read_write",
    state,
    response_type: "code",
    redirect_uri: todoistRedirectUri(),
    code_challenge: challenge,
    code_challenge_method: "S256"
  }).toString();
  return { url, state, verifier };
}

export function setTodoistOAuthCookie(response: NextResponse, value: string) {
  response.cookies.set(COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/auth/callback/todoist", maxAge: 600 });
}
export function clearTodoistOAuthCookie(response: NextResponse) {
  response.cookies.set(COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/auth/callback/todoist", maxAge: 0 });
}
export function getTodoistOAuthCookie(request: NextRequest) {
  return request.cookies.get(COOKIE)?.value;
}
export function setTodoistSessionCookie(response: NextResponse, session: TodoistSession) {
  response.cookies.set(SESSION_COOKIE, seal(session), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
}
export function clearTodoistSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}
export function getTodoistSession(request: NextRequest) {
  const value = request.cookies.get(SESSION_COOKIE)?.value;
  const session = value ? unseal<TodoistSession>(value) : null;
  return session && isAllowedOwnerEmail(session.owner_email) ? session : null;
}
export async function getTodoistSessionOrPersistent(request: NextRequest): Promise<TodoistSession | null> {
  const browserSession = getTodoistSession(request);
  if (browserSession) return browserSession;
  return getPersistentTodoistSession();
}

/** Browser-bound authorization for private dispatcher reads. A durable server session
 * may validate an existing browser session, but can never create one on its own. */
export async function getTodoistBrowserSession(request: NextRequest): Promise<TodoistSession | null> {
  const browserSession = getTodoistSession(request);
  if (!browserSession) return null;
  if (!isPersistentRuntime()) return browserSession;
  const persisted = await getPersistentTodoistSession();
  if (!persisted || persisted.owner_email.trim().toLowerCase() !== browserSession.owner_email.trim().toLowerCase()) return null;
  return browserSession;
}

function validSession(value: unknown): value is TodoistSession {
  return Boolean(value && typeof value === "object" &&
    typeof (value as TodoistSession).access_token === "string" &&
    Number.isFinite((value as TodoistSession).expires_at) &&
    typeof (value as TodoistSession).scope === "string" &&
    isAllowedOwnerEmail((value as TodoistSession).owner_email) &&
    ((value as TodoistSession).refresh_token === undefined || typeof (value as TodoistSession).refresh_token === "string"));
}

async function readPersistentState(): Promise<StateSnapshot | null> {
  const d1 = getD1PrivateStore();
  if (d1) {
    const stored = await d1.read(BLOB);
    if (!stored) return null;
    return decodeStoredState(stored.value, String(stored.version));
  }
  const { get } = await import("@vercel/blob");
  const result = await get(BLOB, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const raw = await new Response(result.stream).text();
  return decodeStoredState(raw, result.blob.etag);
}

/**
 * A damaged or undecryptable Todoist record must not permanently block OAuth.
 * Treat it as a revoked tombstone while retaining its CAS version. This keeps
 * the old token unusable and allows a fresh, owner-authorized OAuth callback to
 * replace the record atomically. No token material is returned or logged.
 */
function decodeStoredState(raw: string, etag: string): StateSnapshot {
  let parsed: any;
  try { parsed = JSON.parse(raw); } catch {
    return invalidStoredState(etag);
  }
  if (parsed?.version === 2 && (parsed.status === "connected" || parsed.status === "revoked") &&
      Number.isSafeInteger(parsed.generation) && parsed.generation >= 1 && typeof parsed.updatedAt === "string") {
    if (parsed.status === "revoked") return { state: parsed as TodoistState, etag, legacy: false };
    const session = typeof parsed.sealed === "string" ? unseal<TodoistSession>(parsed.sealed) : null;
    if (validSession(session)) return { state: parsed as TodoistState, etag, legacy: false };
    return invalidStoredState(etag, parsed.generation);
  }
  try {
    const legacy = decodePersistentSession<TodoistSession>(
      raw, value => unseal<TodoistSession>(value), validSession,
    );
    return {
      state: { version: 2, status: "connected", generation: 1, sealed: seal(legacy), updatedAt: new Date().toISOString() },
      etag,
      legacy: true,
    };
  } catch {
    return invalidStoredState(etag, Number.isSafeInteger(parsed?.generation) && parsed.generation >= 1 ? parsed.generation : 1);
  }
}

function invalidStoredState(etag: string, generation = 1): StateSnapshot {
  return {
    state: { version: 2, status: "revoked", generation, updatedAt: new Date().toISOString() },
    etag,
    legacy: false,
  };
}

async function writePersistentState(state: TodoistState, etag?: string) {
  const d1 = getD1PrivateStore();
  const value = JSON.stringify(state);
  if (d1) {
    const expectedVersion = etag === undefined ? null : Number(etag);
    if (expectedVersion !== null && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)) throw new Error("Versão persistente Todoist inválida.");
    const saved = await d1.compareAndSwap(BLOB, expectedVersion, value);
    if (!saved) throw Object.assign(new Error("Conflito de versão ao atualizar estado Todoist em D1."), { status: 412 });
    return;
  }
  const { put } = await import("@vercel/blob");
  await put(BLOB, value, {
    access: "private", addRandomSuffix: false, allowOverwrite: Boolean(etag),
    ...(etag ? { ifMatch: etag } : {}),
    contentType: "application/json",
  });
}

function sessionFromState(state: TodoistState): TodoistSession | null {
  if (state.status !== "connected" || !state.sealed) return null;
  const session = unseal<TodoistSession>(state.sealed);
  if (!validSession(session)) throw new Error("A sessão persistente Todoist está inválida.");
  return session;
}

/** CAS loop: all state transitions preserve a durable tombstone and reject stale writers. */
async function transitionPersistentState(
  makeNext: (current: StateSnapshot | null) => TodoistState,
  attempts = 8,
): Promise<StateSnapshot> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const current = await readPersistentState();
    const next = makeNext(current);
    try {
      await writePersistentState(next, current?.etag);
      const written = await readPersistentState();
      if (!written || written.state.generation !== next.generation || written.state.status !== next.status) {
        throw new Error("Não foi possível confirmar a atualização do estado Todoist.");
      }
      return written;
    } catch (error) {
      if (isPersistenceConflict(error)) continue;
      throw error;
    }
  }
  throw new Error("Conflito concorrente ao atualizar a ligação Todoist. Tenta novamente.");
}

export async function getPersistentTodoistGeneration(): Promise<number> {
  if (!isPersistentRuntime()) return 0;
  const current = await readPersistentState();
  return current?.state.generation || 0;
}

export async function savePersistentTodoistSession(session: TodoistSession, expectedGeneration?: number) {
  if (!isPersistentRuntime()) return;
  await transitionPersistentState(current => {
    const generation = current?.state.generation || 0;
    if (expectedGeneration !== undefined && generation !== expectedGeneration) {
      throw new Error("A ligação Todoist mudou durante a autorização. Reinicia a ligação.");
    }
    return {
      version: 2, status: "connected", generation: generation + 1,
      sealed: seal(session), updatedAt: new Date().toISOString(),
    };
  });
}

async function saveRefreshedTodoistSession(session: TodoistSession, expected: StateSnapshot) {
  const current = await readPersistentState();
  if (!current || current.state.status !== "connected" ||
      current.state.generation !== expected.state.generation || current.etag !== expected.etag) {
    throw new Error("A ligação Todoist mudou durante a renovação. A operação foi cancelada.");
  }
  try {
    await writePersistentState({
      version: 2, status: "connected", generation: current.state.generation,
      sealed: seal(session), updatedAt: new Date().toISOString(),
    }, expected.etag);
  } catch (error) {
    if (isPersistenceConflict(error)) {
      throw new Error("A ligação Todoist foi alterada durante a renovação. A operação foi cancelada.");
    }
    throw error;
  }
}

export async function getPersistentTodoistSession(): Promise<TodoistSession | null> {
  if (!isPersistentRuntime()) return null;
  const current = await readPersistentState();
  return current ? sessionFromState(current.state) : null;
}

export async function removePersistentTodoistSession() {
  if (!isPersistentRuntime()) return;
  await transitionPersistentState(current => ({
    version: 2, status: "revoked", generation: (current?.state.generation || 0) + 1,
    updatedAt: new Date().toISOString(),
  }));
}

async function refreshTodoistSession(session: TodoistSession, snapshot?: StateSnapshot): Promise<TodoistSession> {
  if (!session.refresh_token) throw new Error("A ligação ao Todoist expirou. É necessário voltar a autorizar a conta.");
  const response = await fetch("https://api.todoist.com/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: todoistClientId(), grant_type: "refresh_token", refresh_token: session.refresh_token }),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const reason = typeof data.error === "string" ? data.error : "refresh_failed";
    throw new Error("A renovação da autorização Todoist falhou (" + reason + "). É necessário voltar a autorizar a conta.");
  }
  const next = await persistTodoistRefresh(session, data, async value => {
    if (isPersistentRuntime()) {
      if (!snapshot) throw new Error("Não existe uma versão de sessão para validar a renovação Todoist.");
      await saveRefreshedTodoistSession(value as TodoistSession, snapshot);
    }
  });
  if (isPersistentRuntime()) {
    const latest = await readPersistentState();
    if (!snapshot || !latest || latest.state.status !== "connected" ||
        latest.state.generation !== snapshot.state.generation) {
      throw new Error("A ligação Todoist foi desligada ou substituída durante a renovação.");
    }
  }
  return next;
}

export async function getValidTodoistSession(session: TodoistSession): Promise<TodoistSession> {
  const persistent = isPersistentRuntime();
  const snapshot = persistent ? await readPersistentState() : undefined;
  let current = session;
  if (persistent) {
    const persisted = snapshot ? sessionFromState(snapshot.state) : null;
    if (!snapshot || snapshot.state.status !== "connected" || !persisted ||
        persisted.owner_email.toLowerCase() !== session.owner_email.toLowerCase()) {
      throw new Error("A ligação Todoist está desligada ou já não está disponível.");
    }
    current = persisted;
  }
  if (current.expires_at > Date.now() + 60_000) return current;
  return refreshTodoistSession(current, snapshot || undefined);
}

async function sendTodoistRequest(session: TodoistSession, path: string, init?: RequestInit) {
  return fetch("https://api.todoist.com/api/v1" + path, {
    ...init,
    headers: { ...(init?.headers || {}), Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
    cache: "no-store"
  });
}

export async function todoistRequest(session: TodoistSession, path: string, init?: RequestInit) {
  const persistent = isPersistentRuntime();
  let current = session;
  let snapshot: StateSnapshot | undefined;
  if (persistent) {
    snapshot = await readPersistentState() || undefined;
    if (!snapshot || snapshot.state.status !== "connected") {
      throw new Error("A ligação Todoist está desligada. Volta a autorizar a conta para continuar.");
    }
    const persisted = sessionFromState(snapshot.state);
    if (!persisted || persisted.owner_email.toLowerCase() !== session.owner_email.toLowerCase()) {
      throw new Error("A sessão Todoist não pertence à conta autorizada.");
    }
    current = persisted;
  }
  let valid = current.expires_at > Date.now() + 60_000
    ? current
    : await refreshTodoistSession(current, snapshot);
  let response = await sendTodoistRequest(valid, path, init);
  if (response.status === 401 && valid.refresh_token) {
    snapshot = persistent ? await readPersistentState() || undefined : undefined;
    if (persistent &&
        (!snapshot || snapshot.state.status !== "connected" ||
         sessionFromState(snapshot.state)?.owner_email.toLowerCase() !== session.owner_email.toLowerCase())) {
      throw new Error("A ligação Todoist foi desligada ou substituída.");
    }
    valid = await refreshTodoistSession(valid, snapshot);
    response = await sendTodoistRequest(valid, path, init);
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || data?.message || "Erro ao comunicar com o Todoist.");
  return { data, session: valid };
}
