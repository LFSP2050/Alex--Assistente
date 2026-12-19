import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { getTodoistSession, setTodoistSessionCookie, todoistRequest } from "@/lib/todoist-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "todoist-update", 5, 60_000);
  if (limited) return limited;

  const session = getTodoistSession(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX." }, { status: 401 });

  try {
    const body = await readBoundedJson(request, 8_192) as Record<string, unknown>;
    const taskId = typeof body.taskId === "string" ? body.taskId.trim().slice(0, 128) : "";
    const currentContent = typeof body.currentContent === "string" ? body.currentContent.trim().slice(0, 500) : "";
    const content = typeof body.content === "string" ? body.content.trim().slice(0, 500) : "";
    const dueString = typeof body.dueString === "string" ? body.dueString.trim().slice(0, 200) : "";
    const priorityValues: Record<string, number> = { p1: 4, p2: 3, p3: 2, p4: 1 };
    const priority = typeof body.priority === "string" && Object.prototype.hasOwnProperty.call(priorityValues, body.priority)
      ? body.priority
      : "";
    if (!taskId || !currentContent || (!content && !dueString && !priority)) {
      return NextResponse.json({ error: "A alteração indicada é inválida." }, { status: 400 });
    }

    const confirmationPayload = {
      taskId,
      currentContent,
      ...(content ? { content } : {}),
      ...(dueString ? { dueString } : {}),
      ...(priority ? { priority } : {}),
    };
    const current = await todoistRequest(session, "/tasks/" + encodeURIComponent(taskId));
    if (current.data?.content !== currentContent) {
      return NextResponse.json({ error: "A tarefa mudou desde a preparação. Não foi alterada; consulta novamente e confirma de novo." }, { status: 409 });
    }

    let confirmed = false;
    try {
      confirmed = await consumeActionConfirmation(
        body.confirmationToken,
        "todoist.update",
        confirmationPayload,
        session.owner_email.toLowerCase(),
      );
    } catch {
      return NextResponse.json({ error: "O serviço de confirmação está indisponível. A tarefa não foi alterada." }, { status: 503 });
    }
    if (!confirmed) {
      return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
    }

    const updatePayload: Record<string, unknown> = {};
    if (content) updatePayload.content = content;
    if (dueString) updatePayload.due_string = dueString;
    if (priority) updatePayload.priority = priorityValues[priority];
    const { data, session: valid } = await todoistRequest(
      current.session,
      "/tasks/" + encodeURIComponent(taskId),
      { method: "POST", body: JSON.stringify(updatePayload) },
    );
    const response = NextResponse.json({ updated: true, task: data });
    if (valid.refresh_token !== session.refresh_token) setTodoistSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Não foi possível alterar a tarefa no Todoist." },
      { status: 502 },
    );
  }
}
