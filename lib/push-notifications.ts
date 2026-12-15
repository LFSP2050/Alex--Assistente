import { createHash } from "node:crypto";
import { get, put } from "@vercel/blob";
import webpush from "web-push";
import { seal, unseal } from "@/lib/google-auth";

export type PushSubscriptionRecord = {
  id: string;
  subscription: webpush.PushSubscription;
  createdAt: string;
};

const BLOB_PATH = "alex/private/push-subscriptions.json";

function configurePush() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@alex-assistente.vercel.app";
  if (!publicKey || !privateKey) throw new Error("As chaves de notificações ainda não estão configuradas.");
  webpush.setVapidDetails(subject, publicKey, privateKey);
}

export function getPushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || "";
}

async function readSubscriptions(): Promise<PushSubscriptionRecord[]> {
  const result = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return [];
  try {
    const data = JSON.parse(await new Response(result.stream).text());
    const decoded = typeof data.sealed === "string" ? unseal<PushSubscriptionRecord[]>(data.sealed) : null;
    return Array.isArray(decoded) ? decoded : [];
  } catch { return []; }
}

async function writeSubscriptions(records: PushSubscriptionRecord[]) {
  await put(BLOB_PATH, JSON.stringify({ sealed: seal(records), updatedAt: new Date().toISOString() }), {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json",
  });
}

export async function savePushSubscription(subscription: webpush.PushSubscription) {
  const id = createHash("sha256").update(subscription.endpoint).digest("hex");
  const records = await readSubscriptions();
  const next = records.filter(record => record.id !== id);
  next.push({ id, subscription, createdAt: new Date().toISOString() });
  await writeSubscriptions(next);
  return next.length;
}

export async function sendPushNotification(payload: { title: string; body: string; url?: string }) {
  configurePush();
  const records = await readSubscriptions();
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
  if (expired.size) await writeSubscriptions(records.filter(record => !expired.has(record.id)));
  return { sent, removed: expired.size };
}
