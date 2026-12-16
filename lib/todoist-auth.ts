import { createHash, randomBytes } from "node:crypto";
import { del, get, put } from "@vercel/blob";
import type { NextRequest, NextResponse } from "next/server";
import { isAllowedOwnerEmail, seal, unseal } from "@/lib/google-auth";
import { decodePersistentSession } from "@/lib/persistent-session";
import { persistTodoistRefresh } from "@/lib/todoist-token-refresh";


export type TodoistSession = {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope: string;
  owner_email: string;
};

const COOKIE = "alex_todoist_oauth";
const SESSION_COOKIE = "alex_todoist_session";
const BLOB = "alex/private/todoist-session.json";
export const TODOIST_CLIENT_ID = "https://alex-assistente.vercel.app/oauth/client-metadata.json";
export const TODOIST_REDIRECT_URI = "https://alex-assistente.vercel.app/api/auth/callback/todoist";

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
    redirect_uri: TODOIST_REDIRECT_URI,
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

export async function savePersistentTodoistSession(session: TodoistSession) {
  if (process.env.VERCEL_ENV !== "production") return;
  await put(BLOB, JSON.stringify({ sealed: seal(session), updatedAt: new Date().toISOString() }), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json" });
}
export async function getPersistentTodoistSession(): Promise<TodoistSession | null> {
  if (process.env.VERCEL_ENV !== "production") return null;
  const result = await get(BLOB, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const raw = await new Response(result.stream).text();
  return decodePersistentSession<TodoistSession>(
    raw,
    value => unseal<TodoistSession>(value),
    (value): value is TodoistSession => Boolean(
      value && typeof value === "object" &&
      typeof (value as TodoistSession).access_token === "string" &&
      Number.isFinite((value as TodoistSession).expires_at) &&
      typeof (value as TodoistSession).scope === "string" &&
      isAllowedOwnerEmail((value as TodoistSession).owner_email) &&
      ((value as TodoistSession).refresh_token === undefined || typeof (value as TodoistSession).refresh_token === "string")
    ),
  );
}
export async function removePersistentTodoistSession() {
  if (process.env.VERCEL_ENV !== "production") return;
  await del(BLOB);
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
  return persistTodoistRefresh(session, data, savePersistentTodoistSession);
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
  // In Production, the private Blob is the canonical token store. Browser cookies
  // may lag behind a background schedule that has already rotated the refresh token.
  const persisted = process.env.VERCEL_ENV === "production"
    ? await getPersistentTodoistSession()
    : null;
  const current = persisted && persisted.owner_email.toLowerCase() === session.owner_email.toLowerCase()
    ? persisted
    : session;
  let valid = await getValidTodoistSession(current);
  let response = await sendTodoistRequest(valid, path, init);
  if (response.status === 401 && valid.refresh_token) {
    valid = await refreshTodoistSession(valid);
    response = await sendTodoistRequest(valid, path, init);
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || data?.message || "Erro ao comunicar com o Todoist.");
  return { data, session: valid };
}
