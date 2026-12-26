import { createD1PrivateStore, type D1Database, type D1PrivateStore } from "./d1-private-store.ts";

// OpenNext may bundle this module more than once (Worker entrypoint and route chunks).
// Symbol.for keeps the binding registry shared across those module copies in one isolate.
const D1_STORE_KEY = Symbol.for("alex.d1-private-store");
type SharedRuntimeState = typeof globalThis & { [key: symbol]: D1PrivateStore | null };

function sharedRuntimeState() {
  return globalThis as SharedRuntimeState;
}

/** Called by the Cloudflare Worker entrypoint for each request before Next.js handles it. */
export function configureD1PrivateStore(db: D1Database) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("ALEX_DB binding is missing; refusing to fall back to non-persistent storage in Cloudflare.");
  }
  sharedRuntimeState()[D1_STORE_KEY] = createD1PrivateStore(db);
}

/** Returns null on Vercel/local runtimes; Cloudflare configures the binding in its Worker entrypoint. */
export function getD1PrivateStore(): D1PrivateStore | null {
  return sharedRuntimeState()[D1_STORE_KEY] ?? null;
}
