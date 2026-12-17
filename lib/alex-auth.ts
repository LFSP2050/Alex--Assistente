import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession, getPersistentGoogleSession } from "@/lib/google-auth";
import { getPersistentTodoistSession, getTodoistSession } from "@/lib/todoist-auth";
import { hasAlexProviderSession } from "@/lib/alex-auth-policy.mjs";

/**
 * ALEX API access requires a same-origin request and at least one valid,
 * encrypted provider session. Persistent Todoist storage is used as a fallback
 * when the browser cookie is absent.
 */
export async function requireAlexRequest(request: NextRequest): Promise<NextResponse | null> {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Pedido de origem não autorizado." }, { status: 403 });
  }

  const googleSession = getGoogleSession(request);
  const todoistSession = getTodoistSession(request);
  let persistentGoogleSession = null;
  let persistentTodoistSession = null;

  if (!googleSession && !todoistSession) {
    try {
      persistentTodoistSession = await getPersistentTodoistSession();
    } catch {
      // A storage outage must not turn a valid provider cookie into a denial.
    }
  }

  if (!hasAlexProviderSession({ googleSession, todoistSession, persistentTodoistSession })) {
    return NextResponse.json({ error: "Sessão ALEX não autenticada. Liga o Google Calendar ou o Todoist." }, { status: 401 });
  }

  return null;
}
