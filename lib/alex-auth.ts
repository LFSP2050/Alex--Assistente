import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, getPersistentGoogleSession } from "@/lib/google-auth";
import { getPersistentTodoistSession, getTodoistSession } from "@/lib/todoist-auth";
import { hasAlexProviderSession, resolveAlexProviderSessions } from "@/lib/alex-auth-policy.mjs";

/**
 * ALEX API access requires a same-origin request and at least one valid,
 * encrypted provider session. Persistent provider sessions are fallbacks
 * when the browser has no connected provider cookie.
 */
export async function requireAlexRequest(request: NextRequest): Promise<NextResponse | null> {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Pedido de origem não autorizado." }, { status: 403 });
  }

  const sessions = await resolveAlexProviderSessions({
    googleSession: getGoogleSession(request),
    todoistSession: getTodoistSession(request),
    loadPersistentGoogleSession: getPersistentGoogleSession,
    loadPersistentTodoistSession: getPersistentTodoistSession,
  });

  if (!hasAlexProviderSession(sessions)) {
    return NextResponse.json({ error: "Sessão ALEX não autenticada. Liga o Google Calendar ou o Todoist." }, { status: 401 });
  }

  return null;
}
