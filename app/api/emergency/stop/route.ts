import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { readEmergencyState, setEmergencyState } from "@/lib/emergency-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "emergency-stop", 3, 60_000);
  if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Autenticação do criador necessária." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const body = await readBoundedJson(request, 2048) as { confirm?: unknown; reason?: unknown };
    if (body?.confirm !== "STOP_ALEX") return NextResponse.json({ error: "Confirmação explícita em falta." }, { status: 400 });
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 240) : "Manual creator emergency stop";
    const current = await readEmergencyState();
    if (current.corrupt) {
      return NextResponse.json({ error: "O estado está inválido e já se encontra bloqueado. A recuperação exige diagnóstico seguro." }, { status: 503 });
    }
    if (current.status === "suspended") return NextResponse.json({ status: "suspended", unchanged: true }, { headers: { "Cache-Control": "no-store" } });
    const result = await setEmergencyState("suspended", session.sub, reason || "Manual creator emergency stop", current.version);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível ativar e verificar a suspensão. Não foi confirmada qualquer alteração." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
