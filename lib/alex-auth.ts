import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";

/**
 * ALEX API access currently relies on the encrypted, HttpOnly Google session
 * cookie already issued by the app's OAuth flow.
 */
export function requireAlexRequest(request: NextRequest): NextResponse | null {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Pedido de origem não autorizado." }, { status: 403 });
  }

  if (!getGoogleSession(request)) {
    return NextResponse.json({ error: "Sessão ALEX não autenticada. Liga primeiro a tua conta Google." }, { status: 401 });
  }

  return null;
}
