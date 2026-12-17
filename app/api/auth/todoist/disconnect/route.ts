import { NextRequest, NextResponse } from "next/server";
import { clearTodoistSessionCookie, getTodoistSession, removePersistentTodoistSession } from "@/lib/todoist-auth";
import { enforceRateLimit, requireSameOrigin } from "@/lib/api-security";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const limited = enforceRateLimit(request, "todoist-auth-disconnect", 3, 60_000);
  if (limited) return limited;

  // The encrypted, owner-validated browser cookie is required. Never let an
  // anonymous request or a server-side scheduled session revoke the account.
  const session = getTodoistSession(request);
  if (!session) {
    return NextResponse.json({ error: "Sessão Todoist não autenticada." }, { status: 401 });
  }

  try {
    await removePersistentTodoistSession();
  } catch {
    // Keep the browser cookie when durable revocation fails, so the UI does
    // not report a disconnect while the persistent credential may remain.
    return NextResponse.json(
      { error: "Não foi possível desligar a ligação persistente. A sessão do navegador mantém-se ativa." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  clearTodoistSessionCookie(response);
  return response;
}
