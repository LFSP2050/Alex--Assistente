import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { hasAlexProviderSession } from "@/lib/alex-auth-policy.mjs";

/**
 * Interactive API access requires a provider session held by this browser.
 * Persistent server-side tokens are reserved for scheduled/background jobs;
 * they must not authenticate arbitrary visitors to the public app.
 */
export async function requireAlexRequest(request: NextRequest): Promise<NextResponse | null> {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Pedido de origem não autorizado." }, { status: 403 });
  }

  if (!hasAlexProviderSession({
    googleSession: getGoogleSession(request),
    todoistSession: getTodoistSession(request),
  })) {
    return NextResponse.json({ error: "Sessão ALEX não autenticada neste navegador. Liga o Google Calendar ou o Todoist." }, { status: 401 });
  }

  return null;
}
