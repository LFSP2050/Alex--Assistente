import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, getPersistentGoogleSession } from "@/lib/google-auth";
import { enforceRateLimit } from "@/lib/api-security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "google-auth-status", 30, 60_000); if (limited) return limited;
  if (!getGoogleSession(request)) {
    return NextResponse.json({ error: "Não autenticado." }, {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }
  try {
    const session = await getPersistentGoogleSession();
    return NextResponse.json({
      persistent: Boolean(session?.refresh_token),
      expiresAt: session?.expires_at ?? null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ persistent: false, error: "Não foi possível verificar o armazenamento seguro." }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
