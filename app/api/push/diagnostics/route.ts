import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { isValidPushSubscription, type PushSubscriptionRecord } from "@/lib/push-notifications";
import { unseal } from "@/lib/google-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Owner-only, read-only diagnostics. Never returns subscription endpoints,
 * encryption material, or stored payloads.
 */
export async function GET(request: NextRequest) {
  if (!getGoogleSession(request)) {
    return NextResponse.json({ error: "Autenticação necessária." }, { status: 401 });
  }

  const store = getD1PrivateStore();
  if (!store) {
    return NextResponse.json({ error: "Armazenamento D1 indisponível neste runtime." }, { status: 503 });
  }

  try {
    const record = await store.read("alex/private/push-subscriptions-cloudflare.json");
    if (!record) {
      return NextResponse.json({ exists: false, valid: true, recordCount: 0 });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(record.value);
    } catch {
      return NextResponse.json({
        exists: true, valid: false, reason: "invalid_json",
        recordVersion: record.version, storedBytes: Buffer.byteLength(record.value),
      });
    }

    const sealed = parsed && typeof parsed === "object"
      ? (parsed as { sealed?: unknown }).sealed
      : undefined;
    if (typeof sealed !== "string") {
      return NextResponse.json({
        exists: true, valid: false, reason: "missing_sealed_payload",
        recordVersion: record.version, storedBytes: Buffer.byteLength(record.value),
      });
    }

    const decoded = unseal<PushSubscriptionRecord[]>(sealed);
    if (!Array.isArray(decoded)) {
      return NextResponse.json({
        exists: true, valid: false, reason: "decrypt_or_payload_shape_failed",
        recordVersion: record.version, storedBytes: Buffer.byteLength(record.value),
      });
    }

    const invalidRecords = decoded.reduce((count, item) => {
      const valid = Boolean(
        item && typeof item.id === "string" && item.subscription &&
        isValidPushSubscription(item.subscription) && typeof item.createdAt === "string"
      );
      return count + (valid ? 0 : 1);
    }, 0);

    return NextResponse.json({
      exists: true,
      valid: invalidRecords === 0,
      reason: invalidRecords === 0 ? "ok" : "invalid_subscription_entries",
      recordVersion: record.version,
      recordCount: decoded.length,
      invalidRecordCount: invalidRecords,
      storedBytes: Buffer.byteLength(record.value),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível diagnosticar o armazenamento." }, { status: 500 });
  }
}
