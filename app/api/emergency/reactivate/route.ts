import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { readEmergencyState, setEmergencyState } from "@/lib/emergency-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "emergency-reactivate", 2, 60_000);
  if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Autenticação do criador necessária." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const body = await readBoundedJson(request, 2048) as { confirm?: unknown; reason?: unknown };
    if (body?.confirm !== "REACTIVATE_ALEX") return NextResponse.json({ error: "Confirmação explícita em falta." }, { status: 400 });
    const current = await readEmergencyState();
    // A verified creator may recover a malformed state explicitly; ordinary requests remain fail-closed until this authenticated action succeeds.
    if (current.status !== "suspended") return NextResponse.json({ status: "active", unchanged: true }, { headers: { "Cache-Control": "no-store" } });
    const suppliedReason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "";
    const reason = current.corrupt
      ? "Creator recovery from invalid emergency state" + (suppliedReason ? ": " + suppliedReason : "")
      : suppliedReason || "Manual creator reactivation";
    const result = await setEmergencyState("active", session.sub, reason, current.version);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível verificar a reativação. ALEX mantém-se bloqueado por segurança." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
