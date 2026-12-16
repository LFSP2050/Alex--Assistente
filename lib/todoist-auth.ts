import { createHash, randomBytes } from "node:crypto";
import { del, get, put } from "@vercel/blob";
import type { NextRequest, NextResponse } from "next/server";
import { isAllowedOwnerEmail, seal, unseal } from "@/lib/google-auth";

export type TodoistSession = {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope: string;
  owner_email: string;
};

const COOKIE = "alex_todoist_oauth";
const SESSION_COOKIE = "alex_todoist_session";
const PRODUCTION_BLOB = "alex/private/todoist-session.json";
const PREVIEW_BLOB = "alex/private/todoist-session-preview.json";
export const TODOIST_CLIENT_ID = "https://alex-assistente.vercel.app/oauth/client-metadata.json";
export const TODOIST_PRODUCTION_REDIRECT_URI = "https://alex-assistente.vercel.app/api/auth/callback/todoist";
export const TODOIST_PREVIEW_REDIRECT_URI = "https://alex-assistente-git-feat-todoist-preview-oauth-pratasluis2001-6282.vercel.app/api/auth/callback/todoist";

export function todoistRedirectUri() {
  if (process.env.VERCEL_ENV === "preview") return TODOIST_PREVIEW_REDIRECT_URI;
  return TODOIST_PRODUCTION_REDIRECT_URI;
}

function persistentTodoistBlobPath() {
  if (process.env.VERCEL_ENV === "production") return PRODUCTION_BLOB;
  if (process.env.VERCEL_ENV === "preview") return PREVIEW_BLOB;
  return null;
}

export function createTodoistAuthorization() {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://app.todoist.com/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: TODOIST_CLIENT_ID,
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

export async function savePersistentTodoistSession(session: TodoistSession): Promise<boolean> {
  const path = persistentTodoistBlobPath();
  if (!path) return false;
  await put(path, JSON.stringify({ sealed: seal(session), updatedAt: new Date().toISOString() }), {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json"
  });
  return true;
}
export async function getPersistentTodoistSession(): Promise<TodoistSession | null> {
  const path = persistentTodoistBlobPath();
  if (!path) return null;
  const result = await get(path, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  try {
    const data = JSON.parse(await new Response(result.stream).text());
    const session = typeof data.sealed === "string" ? unseal<TodoistSession>(data.sealed) : null;
    return session && isAllowedOwnerEmail(session.owner_email) ? session : null;
  } catch { return null; }
}
export async function removePersistentTodoistSession() {
  const path = persistentTodoistBlobPath();
  if (!path) return;
  await del(path);
}

async function refreshTodoistSession(session: TodoistSession): Promise<TodoistSession> {
  if (!session.refresh_token) throw new Error("A ligação ao Todoist expirou. É necessário voltar a autorizar a conta.");
  const response = await fetch("https://api.todoist.com/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: TODOIST_CLIENT_ID, grant_type: "refresh_token", refresh_token: session.refresh_token }),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const reason = typeof data.error === "string" ? data.error : "refresh_failed";
    throw new Error("A renovação da autorização Todoist falhou (" + reason + "). É necessário voltar a autorizar a conta.");
  }
  const next: TodoistSession = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || session.refresh_token,
    expires_at: Date.now() + Number(data.expires_in || 3600) * 1000,
    scope: data.scope || session.scope,
    owner_email: session.owner_email,
  };
  await savePersistentTodoistSession(next);
  return next;
}

export async function getValidTodoistSession(session: TodoistSession): Promise<TodoistSession> {
  if (session.expires_at > Date.now() + 60_000) return session;
  return refreshTodoistSession(session);
}

async function sendTodoistRequest(session: TodoistSession, path: string, init?: RequestInit) {
  return fetch("https://api.todoist.com/api/v1" + path, {
    ...init,
    headers: { ...(init?.headers || {}), Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
    cache: "no-store"
  });
}

export async function todoistRequest(session: TodoistSession, path: string, init?: RequestInit) {
  let valid = await getValidTodoistSession(session);
  let response = await sendTodoistRequest(valid, path, init);
  if (response.status === 401 && valid.refresh_token) {
    valid = await refreshTodoistSession(valid);
    response = await sendTodoistRequest(valid, path, init);
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || data?.message || "Erro ao comunicar com o Todoist.");
  return { data, session: valid };
}
