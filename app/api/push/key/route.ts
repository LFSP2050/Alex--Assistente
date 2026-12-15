import { NextResponse } from "next/server";
import { getPushPublicKey } from "@/lib/push-notifications";

export const runtime = "nodejs";

export async function GET() {
  const publicKey = getPushPublicKey();
  if (!publicKey) return NextResponse.json({ error: "Notificações ainda não configuradas." }, { status: 503 });
  return NextResponse.json({ publicKey }, { headers: { "Cache-Control": "no-store" } });
}
