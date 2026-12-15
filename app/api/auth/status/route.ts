import { NextResponse } from "next/server";
import { getPersistentGoogleSession } from "@/lib/google-auth";

export const runtime = "nodejs";

export async function GET() {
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
