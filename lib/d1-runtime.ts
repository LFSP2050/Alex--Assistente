import { createD1PrivateStore, type D1Database, type D1PrivateStore } from "@/lib/d1-private-store";

let activeStore: D1PrivateStore | null = null;

/** Called by the Cloudflare Worker entrypoint for each request before Next.js handles it. */
export function configureD1PrivateStore(db: D1Database) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("ALEX_DB binding is missing; refusing to fall back to non-persistent storage in Cloudflare.");
  }
  activeStore = createD1PrivateStore(db);
}

/** Returns null on Vercel/local runtimes; Cloudflare configures the binding in its Worker entrypoint. */
export function getD1PrivateStore(): D1PrivateStore | null {
  return activeStore;
}
