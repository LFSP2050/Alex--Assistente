import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { getTodoistSessionOrPersistent, setTodoistSessionCookie, todoistRequest } from "@/lib/todoist-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "todoist-complete", 5, 60_000);
  if (limited) return limited;

  const session = await getTodoistSessionOrPersistent(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX." }, { status: 401 });

  try {
    const body = await readBoundedJson(request, 8_192) as Record<string, unknown>;
    const taskId = typeof body.taskId === "string" ? body.taskId.trim().slice(0, 128) : "";
    const content = typeof body.content === "string" ? body.content.trim().slice(0, 500) : "";
    if (!taskId || !content) {
      return NextResponse.json({ error: "A tarefa indicada é inválida." }, { status: 400 });
    }

    const payload = { taskId, content };
    let confirmed = false;
    try {
      confirmed = await consumeActionConfirmation(
        body.confirmationToken,
        "todoist.complete",
        payload,
        session.owner_email.toLowerCase(),
      );
    } catch {
      return NextResponse.json({ error: "O serviço de confirmação está indisponível. A tarefa não foi alterada." }, { status: 503 });
    }
    if (!confirmed) {
      return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
    }

    const { session: valid } = await todoistRequest(
      session,
      "/tasks/" + encodeURIComponent(taskId) + "/close",
      { method: "POST" },
    );
    const response = NextResponse.json({ completed: true, taskId, content });
    if (valid !== session) setTodoistSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Não foi possível concluir a tarefa no Todoist." },
      { status: 502 },
    );
  }
}
