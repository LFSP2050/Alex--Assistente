import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, getPersistentGoogleSession } from "@/lib/google-auth";
import { selectGoogleSession } from "@/lib/alex-auth-policy.mjs";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const session = selectGoogleSession(getGoogleSession(request), await getPersistentGoogleSession());
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const persistent = Boolean(session.refresh_token);
    return NextResponse.json({ persistent, expiresAt: session.expires_at ?? null }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ persistent: false, error: "Não foi possível verificar o armazenamento seguro." }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
