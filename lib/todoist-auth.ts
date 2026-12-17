import { createHash, randomBytes } from "node:crypto";
import { deletePrivateRecord, readPrivateRecord, writePrivateRecord } from "@/lib/persistent-store";
import type { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, seal, unseal } from "@/lib/google-auth";

export type TodoistSession = {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope: string;
};

const COOKIE = "alex_todoist_oauth";
const SESSION_COOKIE = "alex_todoist_session";
const BLOB = "alex/private/todoist-session.json";
const LEGACY_APP_URL = "https://alex-assistente.vercel.app";
const APP_URL = (process.env.ALEX_APP_URL || LEGACY_APP_URL).trim().replace(/\\/$/, "");
export const TODOIST_CLIENT_ID = process.env.TODOIST_CLIENT_ID?.trim() || `${APP_URL}/oauth/client-metadata.json`;
export const TODOIST_REDIRECT_URI = process.env.TODOIST_REDIRECT_URI?.trim() || `${APP_URL}/api/auth/callback/todoist`;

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
  // Todoist is a secondary integration, never an identity provider for ALEX.
  if (!getGoogleSession(request)) return null;
  const value = request.cookies.get(SESSION_COOKIE)?.value;
  return value ? unseal<TodoistSession>(value) : null;
}
export async function getTodoistSessionOrPersistent(request: NextRequest): Promise<TodoistSession | null> {
  // A persistent Todoist token is usable only inside the verified owner browser.
  if (!getGoogleSession(request)) return null;
  // The persistent record is updated whenever a rotating refresh token is exchanged.
  // Prefer it over the browser cookie so a consumed refresh token is never reused.
  const persistentSession = await getPersistentTodoistSession();
  if (persistentSession) return persistentSession;
  return getTodoistSession(request);
}

export async function savePersistentTodoistSession(session: TodoistSession) {
  await writePrivateRecord(BLOB, JSON.stringify({ sealed: seal(session), updatedAt: new Date().toISOString() }));
}
export async function getPersistentTodoistSession(): Promise<TodoistSession | null> {
  const raw = await readPrivateRecord(BLOB);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    return typeof data.sealed === "string" ? unseal<TodoistSession>(data.sealed) : null;
  } catch { return null; }
}
export async function removePersistentTodoistSession() { await deletePrivateRecord(BLOB); }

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
    scope: data.scope || session.scope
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
