import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { seal, unseal } from "@/lib/google-auth";
import { mutatePushSubscriptionsWithStore, type PushSubscriptionSnapshot } from "@/lib/push-subscription-store";
import { getD1PrivateStore } from "./d1-runtime.ts";

export type PushSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

export type PushSubscriptionRecord = {
  id: string;
  subscription: PushSubscription;
  createdAt: string;
};

const PRODUCTION_BLOB_PATH = "alex/private/push-subscriptions.json";
const PREVIEW_BLOB_PATH = "alex/private/push-subscriptions-preview.json";
function pushBlobPath() {
  if (getD1PrivateStore()) return "alex/private/push-subscriptions-cloudflare.json";
  if (process.env.VERCEL_ENV === "production") return PRODUCTION_BLOB_PATH;
  if (process.env.VERCEL_ENV === "preview") return PREVIEW_BLOB_PATH;
  return null;
}
const MAX_PUSH_SUBSCRIPTIONS = 20;
const ALLOWED_PUSH_HOSTS = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "web.push.apple.com",
  "notify.windows.com",
];

export function isValidPushSubscription(value: unknown): value is PushSubscription {
  if (!value || typeof value !== "object") return false;
  const subscription = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof subscription.endpoint !== "string" || subscription.endpoint.length > 2048) return false;
  if (typeof subscription.keys?.p256dh !== "string" || subscription.keys.p256dh.length < 40 || subscription.keys.p256dh.length > 256) return false;
  if (typeof subscription.keys?.auth !== "string" || subscription.keys.auth.length < 16 || subscription.keys.auth.length > 256) return false;
  try {
    const endpoint = new URL(subscription.endpoint);
    const host = endpoint.hostname.toLowerCase();
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.port && endpoint.port !== "443" || endpoint.hash) return false;
    if (isIP(host) || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
    return ALLOWED_PUSH_HOSTS.some(allowed => host === allowed || host.endsWith("." + allowed));
  } catch {
    return false;
  }
}

async function configurePush() {
  const webpush = (await import("web-push")).default;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@alex-assistente.vercel.app";
  if (!publicKey || !privateKey) throw new Error("As chaves de notificações ainda não estão configuradas.");
  webpush.setVapidDetails(subject, publicKey, privateKey);
}

export function getPushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || "";
}

async function readSubscriptionSnapshot(): Promise<PushSubscriptionSnapshot<PushSubscriptionRecord>> {
  const path = pushBlobPath();
  if (!path) throw new Error("Ambiente de armazenamento push não reconhecido.");
  const d1 = getD1PrivateStore();
  if (d1) {
    const stored = await d1.read(path);
    if (!stored) return { records: [], etag: null };
    const data = JSON.parse(stored.value);
    const decoded = typeof data.sealed === "string" ? unseal<PushSubscriptionRecord[]>(data.sealed) : null;
    if (!Array.isArray(decoded) || decoded.some(record =>
      !record || typeof record.id !== "string" || !record.subscription ||
      !isValidPushSubscription(record.subscription) || typeof record.createdAt !== "string"
    )) throw new Error("O armazenamento D1 de subscrições push está inválido; a escrita foi bloqueada para proteger os dispositivos existentes.");
    return { records: decoded, etag: String(stored.version) };
  }

  // head() uses the connected private-store token; access is not a head() option.
  const { get, head } = await import("@vercel/blob");
  const metadata = await head(path);
  if (!metadata) return { records: [], etag: null };

  const result = await get(path, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) {
    throw new Error("Não foi possível ler o armazenamento de subscrições push.");
  }

  const data = JSON.parse(await new Response(result.stream).text());
  const decoded = typeof data.sealed === "string" ? unseal<PushSubscriptionRecord[]>(data.sealed) : null;
  if (!Array.isArray(decoded) || decoded.some(record =>
    !record || typeof record.id !== "string" || !record.subscription ||
    !isValidPushSubscription(record.subscription) || typeof record.createdAt !== "string"
  )) {
    throw new Error("O armazenamento de subscrições push está inválido; a escrita foi bloqueada para proteger os dispositivos existentes.");
  }

  return { records: decoded, etag: metadata.etag };
}

async function writeSubscriptionSnapshot(records: PushSubscriptionRecord[], etag: string | null) {
  const path = pushBlobPath();
  if (!path) throw new Error("Ambiente de armazenamento push não reconhecido.");
  const d1 = getD1PrivateStore();
  const value = JSON.stringify({ sealed: seal(records), updatedAt: new Date().toISOString() });
  if (d1) {
    const expectedVersion = etag === null ? null : Number(etag);
    if (expectedVersion !== null && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)) throw new Error("Versão D1 de subscrições push inválida.");
    const saved = await d1.compareAndSwap(path, expectedVersion, value);
    if (!saved) throw Object.assign(new Error("Conflito ao atualizar subscrições push em D1."), { status: 409 });
    return;
  }

  const options = {
    access: "private" as const,
    addRandomSuffix: false,
    allowOverwrite: etag !== null,
    contentType: "application/json" as const,
    ...(etag ? { ifMatch: etag } : {}),
  };
  const { put } = await import("@vercel/blob");
  await put(path, value, options);
}

async function mutateSubscriptions(update: (records: PushSubscriptionRecord[]) => PushSubscriptionRecord[]) {
  return mutatePushSubscriptionsWithStore(readSubscriptionSnapshot, writeSubscriptionSnapshot, update, 5);
}

export async function savePushSubscription(subscription: PushSubscription) {
  if (!pushBlobPath()) throw new Error("O armazenamento de notificações não está disponível neste ambiente.");
  if (!isValidPushSubscription(subscription)) throw new Error("Endpoint de notificações inválido ou não suportado.");
  const id = createHash("sha256").update(subscription.endpoint).digest("hex");

  const next = await mutateSubscriptions(records => {
    const filtered = records.filter(record => record.id !== id);
    if (filtered.length >= MAX_PUSH_SUBSCRIPTIONS) throw new Error("Foi atingido o limite de dispositivos com notificações.");
    filtered.push({ id, subscription, createdAt: new Date().toISOString() });
    return filtered;
  });
  return next.length;
}

export async function sendPushNotification(payload: { title: string; body: string; url?: string }) {
  if (!pushBlobPath()) return { sent: 0, removed: 0 };
  const records = (await readSubscriptionSnapshot()).records;
  // Avoid loading the Node-oriented web-push stack in scheduled Worker runs
  // when there are no registered devices to notify.
  if (records.length === 0) return { sent: 0, removed: 0 };
  const webpush = (await import("web-push")).default;
  await configurePush();
  let sent = 0;
  const expired = new Set<string>();
  await Promise.all(records.map(async record => {
    try {
      await webpush.sendNotification(record.subscription, JSON.stringify({
        title: payload.title, body: payload.body, url: payload.url || "/",
      }));
      sent++;
    } catch (error: any) {
      if (error?.statusCode === 404 || error?.statusCode === 410) expired.add(record.id);
      else console.error("ALEX push delivery failed", error?.statusCode || error);
    }
  }));

  if (expired.size) {
    await mutateSubscriptions(current => current.filter(record => !expired.has(record.id)));
  }
  return { sent, removed: expired.size };
}
