import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";

/**
 * All interactive API access is bound to the single Google identity configured
 * as ALEX_OWNER_EMAIL. A Todoist session or server-side persistent token alone
 * must never authenticate a browser visitor.
 */
export async function requireAlexRequest(request: NextRequest): Promise<NextResponse | null> {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Pedido de origem não autorizado." }, { status: 403 });
  }

  if (!getGoogleSession(request)) {
    return NextResponse.json({ error: "Sessão do proprietário do ALEX não autenticada. Liga a conta Google autorizada." }, { status: 401 });
  }

  return null;
}
