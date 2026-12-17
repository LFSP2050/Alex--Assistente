import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, removePersistentGoogleSession } from "@/lib/google-auth";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  }
  try { await removePersistentGoogleSession(); } catch {
    return NextResponse.json({ error: "Não foi possível remover a sessão Google persistente. A ligação não foi desligada." }, { status: 502 });
  }
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
