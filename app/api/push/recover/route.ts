import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSession } from "@/lib/google-auth";
import { seal } from "@/lib/google-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SOURCE_KEY = "alex/private/push-subscriptions-cloudflare.json";
const ARCHIVE_PREFIX = "alex/private/archive/push-subscriptions-cloudflare-v";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "push-recovery", 2, 60_000);
  if (limited) return limited;

  const session = getGoogleSession(request);
  if (!session) return NextResponse.json({ error: "Autenticação do proprietário necessária." }, { status: 401 });

  let body: unknown;
  try { body = await readBoundedJson(request, 1024); }
  catch { return NextResponse.json({ error: "Pedido inválido." }, { status: 400 }); }
  if (!body || typeof body !== "object" || (body as { confirm?: unknown }).confirm !== "ARCHIVE_AND_RESET_PUSH") {
    return NextResponse.json({ error: "Confirmação explícita em falta." }, { status: 400 });
  }

  const store = getD1PrivateStore();
  if (!store) return NextResponse.json({ error: "Armazenamento D1 indisponível." }, { status: 503 });

  try {
    const current = await store.read(SOURCE_KEY);
    if (!current) return NextResponse.json({ ok: true, archived: false, reset: false, reason: "already_empty" });

    const archiveKey = ARCHIVE_PREFIX + current.version + ".json";
    const archiveValue = JSON.stringify({
      sourceKey: SOURCE_KEY,
      sourceVersion: current.version,
      sourceUpdatedAt: current.updatedAt,
      originalValue: current.value,
      archivedAt: new Date().toISOString(),
    });

    const created = await store.createOnly(archiveKey, archiveValue);
    const archive = await store.read(archiveKey);
    if (!archive || archive.value !== archiveValue) {
      return NextResponse.json({ error: "Não foi possível verificar a cópia de segurança; o registo original foi mantido." }, { status: 500 });
    }

    const latest = await store.read(SOURCE_KEY);
    if (!latest || latest.version !== current.version || latest.value !== current.value) {
      return NextResponse.json({ error: "O registo original mudou durante a operação. A cópia foi preservada; não foi feito reset." }, { status: 409 });
    }

    const resetValue = JSON.stringify({ sealed: seal([]), updatedAt: new Date().toISOString() });
    const reset = await store.compareAndSwap(SOURCE_KEY, current.version, resetValue);
    if (!reset) {
      return NextResponse.json({ error: "A cópia foi preservada, mas o reset não foi aplicado devido a uma alteração concorrente." }, { status: 409 });
    }

    const verified = await store.read(SOURCE_KEY);
    if (!verified || verified.version !== current.version + 1) {
      return NextResponse.json({ error: "A cópia foi preservada. O reset foi escrito, mas a verificação final falhou." }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      archived: true,
      archiveCreated: created,
      archiveVersion: archive.version,
      originalVersion: current.version,
      reset: true,
      newVersion: verified.version,
      subscriptions: 0,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Falha na recuperação. O registo original não foi deliberadamente apagado." }, { status: 500 });
  }
}
