import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, savePersistentGoogleSession } from "@/lib/google-auth";
import { enforceRateLimit, requireSameOrigin } from "@/lib/api-security";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = enforceRateLimit(request, "auth-persist", 5, 60_000); if (limited) return limited;
  const session = getGoogleSession(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
  try {
    const persistent = await savePersistentGoogleSession(session);
    if (!persistent) {
      return NextResponse.json({ error: "A persistência da ligação só está disponível nos ambientes Vercel Preview e Production.", persistent: false }, { status: 503 });
    }
    return NextResponse.json({ ok: true, persistent: true });
  } catch {
    return NextResponse.json({ error: "Não foi possível guardar a ligação segura no armazenamento privado.", persistent: false }, { status: 502 });
  }
}
