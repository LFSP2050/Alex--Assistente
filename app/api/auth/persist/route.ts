import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, savePersistentGoogleSession } from "@/lib/google-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const session = getGoogleSession(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
  try {
    await savePersistentGoogleSession(session);
    return NextResponse.json({ ok: true, persistent: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível guardar a ligação segura." }, { status: 502 });
  }
}
