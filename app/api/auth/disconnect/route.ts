import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, getGoogleSession, removePersistentGoogleSession } from "@/lib/google-auth";
import { requireSameOrigin } from "@/lib/api-security";
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  if (!getGoogleSession(request)) return NextResponse.json({ error: "Sessão não autenticada." }, { status: 401 });
  try {
    await removePersistentGoogleSession();
    const response = NextResponse.json({ ok: true }); clearSessionCookie(response); return response;
  } catch {
    return NextResponse.json({ error: "Não foi possível desligar a ligação persistente. A sessão do navegador mantém-se ativa." }, { status: 502 });
  }
}
