import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { decodePersistentSession } from "@/lib/persistent-session";
import { getD1PrivateStore } from "./d1-runtime.ts";
import { saveGoogleRefreshWithCas } from "./google-session-cas.ts";

export type GoogleSession = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  email: string;
  sub: string;
};

const SESSION_COOKIE = "alex_google_session";
const OAUTH_COOKIE = "alex_google_oauth";
const REDIRECT_URI = "https://alex-assistente.vercel.app/api/auth/callback/google";

function encryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET não está configurado corretamente.");
  return createHash("sha256").update(secret).digest();
}

export function seal(value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function unseal<T>(value: string): T | null {
  try {
    const [ivText, tagText, encryptedText] = value.split(".");
    if (!ivText || !tagText || !encryptedText) return null;
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
    decipher.setAuthTag(Buffer.from(tagText, "base64url"));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedText, "base64url")), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function googleRedirectUri() {
  const d1 = getD1PrivateStore();
  if (d1) {
    const raw = (process.env.ALEX_APP_URL || "").trim();
    let base: URL;
    try { base = new URL(raw); } catch { throw new Error("ALEX_APP_URL não está configurado para OAuth Google no Cloudflare."); }
    if (base.protocol !== "https:" || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
      throw new Error("ALEX_APP_URL tem de ser uma origem HTTPS válida para OAuth Google.");
    }
    return base.origin + "/api/auth/callback/google";
  }
  // Preview may use a dedicated OAuth client and its fixed, pre-authorized
  // callback URI. Keep the callback on the same host as the session cookie.
  if (process.env.VERCEL_ENV === "preview") {
    const host = (process.env.VERCEL_BRANCH_URL || "").trim().toLowerCase();
    const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
    // A Preview must complete OAuth on the same branch host that issued the
    // state cookie. A shared callback from another branch loses that cookie.
    if (host && host.endsWith(".vercel.app") && !host.includes("/") && !host.includes("@")) {
      const expected = "https://" + host + "/api/auth/callback/google";
      if (!configured || configured.toLowerCase() !== expected.toLowerCase()) return expected;
      return configured;
    }
    if (configured) return configured;
    throw new Error("O domínio estável da branch Preview do ALEX não está disponível para OAuth Google.");
  }
  return process.env.GOOGLE_REDIRECT_URI || REDIRECT_URI;
}
export function googleClientId() {
  return process.env.GOOGLE_CLIENT_ID;
}

export function googleClientSecret() {
  return process.env.GOOGLE_CLIENT_SECRET;
}

export function setOAuthCookie(response: NextResponse, value: string) {
  response.cookies.set(OAUTH_COOKIE, value, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
    path: "/api/auth/callback/google", maxAge: 600,
  });
}

export function clearOAuthCookie(response: NextResponse) {
  response.cookies.set(OAUTH_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/auth/callback/google", maxAge: 0 });
}

export function setSessionCookie(response: NextResponse, session: GoogleSession) {
  response.cookies.set(SESSION_COOKIE, seal(session), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
    path: "/", maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export function getOAuthCookie(request: NextRequest) {
  return request.cookies.get(OAUTH_COOKIE)?.value;
}

export function allowedOwnerEmail() {
  return (process.env.ALEX_ALLOWED_GOOGLE_EMAIL || "").trim().toLowerCase();
}

export function isAllowedOwnerEmail(email: unknown) {
  const allowed = allowedOwnerEmail();
  return Boolean(allowed && typeof email === "string" && email.trim().toLowerCase() === allowed);
}

export function getGoogleSession(request: NextRequest) {
  const value = request.cookies.get(SESSION_COOKIE)?.value;
  const session = value ? unseal<GoogleSession>(value) : null;
  return session && isAllowedOwnerEmail(session.email) && typeof session.sub === "string" ? session : null;
}

/** Resolve the canonical owner session only for the browser that owns it. D1 is authoritative for credentials, but a durable session must never authenticate a request without a matching owner cookie. */
export async function getGoogleSessionOrPersistent(request: NextRequest): Promise<GoogleSession | null> {
  const browser = getGoogleSession(request);
  if (!browser) return null;
  if (getD1PrivateStore()) {
    const durable = await getPersistentGoogleSession();
    if (!durable || durable.sub !== browser.sub ||
        durable.email.trim().toLowerCase() !== browser.email.trim().toLowerCase()) return null;
    return durable;
  }
  return browser;
}

export async function getValidGoogleSession(session: GoogleSession, signal?: AbortSignal): Promise<GoogleSession> {
  if (session.expires_at > Date.now() + 60_000) return session;
  const clientId = googleClientId();
  const clientSecret = googleClientSecret();
  if (!clientId || !clientSecret || !session.refresh_token) throw new Error("A ligação Google expirou. Liga novamente o calendário.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId, client_secret: clientSecret, refresh_token: session.refresh_token,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
    ...(signal ? { signal } : {}),
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("Não foi possível renovar a ligação ao Google. Liga novamente o calendário.");
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || session.refresh_token,
    expires_at: Date.now() + Number(data.expires_in || 3600) * 1000,
    email: session.email,
    sub: session.sub,
  };
}

export async function googleCalendarRequest(session: GoogleSession, path: string, init?: RequestInit) {
  const d1 = getD1PrivateStore();
  // On Cloudflare, prefer the latest durable session over a potentially stale
  // browser cookie. This prevents parallel requests from refreshing an old token.
  const storedBefore = d1 ? await getPersistentGoogleSessionSnapshot() : null;
  // The D1 record is authoritative on Cloudflare. Never resurrect a missing
  // or revoked durable session from a stale browser cookie.
  if (d1 && !storedBefore) {
    throw new Error("A sessão Google persistente não está ativa. Liga novamente o calendário.");
  }
  const source = storedBefore?.session ?? session;
  const valid = await getValidGoogleSession(source, init?.signal ?? undefined);
  // Persist refreshes with D1 compare-and-swap. If another isolate won the
  // refresh race, use its verified durable session rather than overwrite it.
  let effective = valid;
  if (valid !== source) {
    if (d1 && storedBefore) {
      effective = await saveGoogleRefreshWithCas({
        refreshed: valid,
        expectedVersion: storedBefore.version,
        save: savePersistentGoogleSession,
        readLatest: getPersistentGoogleSession,
      });
    } else {
      await savePersistentGoogleSession(valid);
    }
  }
  const response = await fetch("https://www.googleapis.com/calendar/v3" + path, {
    ...init,
    headers: { ...(init?.headers || {}), Authorization: "Bearer " + effective.access_token, "Content-Type": "application/json" },
    cache: "no-store",
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message || "Erro ao comunicar com o Google Calendar.");
  return { data, session: effective };
}

export { REDIRECT_URI };

const GOOGLE_SESSION_BLOB = "alex/private/google-calendar-session.json";
type GoogleStoredSession = { status?: "connected" | "revoked"; sealed?: string; updatedAt: string };

/**
 * Keep Preview and Production credentials in separate private Blob objects.
 * Preview must never overwrite or read the Production refresh token.
 * Local development deliberately has no persistent session store.
 */
function persistentGoogleSessionBlobPath() {
  if (getD1PrivateStore()) return "alex/private/google-calendar-session-cloudflare.json";
  const environment = process.env.VERCEL_ENV;
  if (environment === "production") return GOOGLE_SESSION_BLOB;
  if (environment === "preview") return "alex/private/google-calendar-session-preview.json";
  return null;
}

export async function savePersistentGoogleSession(session: GoogleSession, expectedVersion?: number): Promise<boolean> {
  const blobPath = persistentGoogleSessionBlobPath();
  if (!blobPath) return false;
  const d1 = getD1PrivateStore();
  const value = JSON.stringify({ status: "connected", sealed: seal(session), updatedAt: new Date().toISOString() } satisfies GoogleStoredSession);
  if (d1) {
    if (expectedVersion !== undefined) return d1.compareAndSwap(blobPath, expectedVersion, value);
    await d1.write(blobPath, value);
    return true;
  }
  if (expectedVersion !== undefined) throw new Error("Versioned Google session writes require D1.");
  const { put } = await import("@vercel/blob");
  await put(blobPath, value, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
  return true;
}

export async function getPersistentGoogleSessionSnapshot(): Promise<{ session: GoogleSession; version: number } | null> {
  const blobPath = persistentGoogleSessionBlobPath();
  const d1 = getD1PrivateStore();
  if (!blobPath || !d1) return null;
  const stored = await d1.read(blobPath);
  if (!stored) return null;
  let parsed: GoogleStoredSession;
  try { parsed = JSON.parse(stored.value) as GoogleStoredSession; } catch { throw new Error("A sessão Google guardada em D1 está inválida."); }
  if (parsed.status === "revoked") return null;
  const session = decodePersistentSession<GoogleSession>(
    stored.value,
    value => unseal<GoogleSession>(value),
    (value): value is GoogleSession => Boolean(
      value && typeof value === "object" &&
      typeof (value as GoogleSession).access_token === "string" &&
      typeof (value as GoogleSession).refresh_token === "string" &&
      Number.isFinite((value as GoogleSession).expires_at) &&
      isAllowedOwnerEmail((value as GoogleSession).email) &&
      typeof (value as GoogleSession).sub === "string"
    ),
  );
  return { session, version: stored.version };
}

export async function getPersistentGoogleSession(): Promise<GoogleSession | null> {
  const blobPath = persistentGoogleSessionBlobPath();
  if (!blobPath) return null;
  const d1 = getD1PrivateStore();
  if (d1) {
    const stored = await d1.read(blobPath);
    if (!stored) return null;
    let parsed: GoogleStoredSession;
    try { parsed = JSON.parse(stored.value) as GoogleStoredSession; } catch { throw new Error("A sessão Google guardada em D1 está inválida."); }
    if (parsed.status !== undefined && parsed.status !== "connected" && parsed.status !== "revoked") {
      throw new Error("A sessão Google guardada em D1 tem um estado inválido.");
    }
    if (parsed.status === "revoked") return null;
    return decodePersistentSession<GoogleSession>(
      stored.value,
      value => unseal<GoogleSession>(value),
      (value): value is GoogleSession => Boolean(
        value && typeof value === "object" &&
        typeof (value as GoogleSession).access_token === "string" &&
        typeof (value as GoogleSession).refresh_token === "string" &&
        Number.isFinite((value as GoogleSession).expires_at) &&
        isAllowedOwnerEmail((value as GoogleSession).email) &&
        typeof (value as GoogleSession).sub === "string"
      ),
    );
  }
  const { get } = await import("@vercel/blob");
  const result = await get(blobPath, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const raw = await new Response(result.stream).text();
  return decodePersistentSession<GoogleSession>(
    raw,
    value => unseal<GoogleSession>(value),
    (value): value is GoogleSession => Boolean(
      value && typeof value === "object" &&
      typeof (value as GoogleSession).access_token === "string" &&
      typeof (value as GoogleSession).refresh_token === "string" &&
      Number.isFinite((value as GoogleSession).expires_at) &&
      isAllowedOwnerEmail((value as GoogleSession).email) &&
      typeof (value as GoogleSession).sub === "string"
    ),
  );
}

export async function removePersistentGoogleSession() {
  const blobPath = persistentGoogleSessionBlobPath();
  if (!blobPath) return;
  const d1 = getD1PrivateStore();
  if (d1) {
    // Preserve a versioned tombstone so a stale callback cannot reuse a deleted key version.
    await d1.write(blobPath, JSON.stringify({ status: "revoked", updatedAt: new Date().toISOString() } satisfies GoogleStoredSession));
    return;
  }
  const { del } = await import("@vercel/blob");
  await del(blobPath);
}
