import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";

/**
 * ALEX API access requires a same-origin request and at least one valid,
 * encrypted provider session cookie. This permits Todoist-only users to use
 * read-only Todoist orchestration without requiring an unrelated Google login.
 */
export function requireAlexRequest(request: NextRequest): NextResponse | null {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Pedido de origem não autorizado." }, { status: 403 });
  }

  if (!getGoogleSession(request) && !getTodoistSession(request)) {
    return NextResponse.json({ error: "Sessão ALEX não autenticada. Liga o Google Calendar ou o Todoist." }, { status: 401 });
  }

  return null;
}
