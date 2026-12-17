import { NextRequest, NextResponse } from "next/server";
import { clearTodoistSessionCookie, getTodoistSession, removePersistentTodoistSession } from "@/lib/todoist-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  }

  if (!getTodoistSession(request)) return NextResponse.json({ error: "Não existe sessão Todoist neste navegador." }, { status: 401 });

  try {
    await removePersistentTodoistSession();
  } catch {
    return NextResponse.json({ error: "Não foi possível remover a sessão persistente do Todoist." }, { status: 502 });
  }

  const response = NextResponse.json({
    connected: false,
    message: "Ligação removida do ALEX. A autorização da aplicação no Todoist pode continuar ativa; revoga-a também nas definições de aplicações autorizadas do Todoist se quiseres terminar o acesso.",
  }, { headers: { "Cache-Control": "no-store" } });
  clearTodoistSessionCookie(response);
  return response;
}
