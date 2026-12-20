import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { enforceDistributedRateLimit } from "@/lib/api-security";
import { readEmergencyState } from "@/lib/emergency-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = await enforceDistributedRateLimit(request, "emergency-status", 10, 60_000);
  if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Autenticação do criador necessária." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const state = await readEmergencyState();
    return NextResponse.json({
      status: state.status,
      updatedAt: state.updatedAt,
      reason: state.reason,
      recoveryRequired: state.status === "suspended",
      stateIntegrity: state.corrupt ? "invalid_fail_closed" : "valid",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "O estado de emergência não pode ser verificado. ALEX mantém-se bloqueado por segurança." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
