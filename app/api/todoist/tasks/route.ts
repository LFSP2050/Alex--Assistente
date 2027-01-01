import { NextRequest, NextResponse } from "next/server";
import { getTodoistSessionOrPersistent, setTodoistSessionCookie, todoistRequest } from "@/lib/todoist-auth";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { consumeStoredActionProposal } from "@/lib/action-proposals";
import { enforceDistributedRateLimit, enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "todoist-task-read", 30, 60_000); if (limited) return limited;
  const google = await getGoogleSessionOrPersistent(request);
  if (!google) return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX." }, { status: 401 });
  const session = await getTodoistSessionOrPersistent(request);
  if (!session || session.owner_email.trim().toLowerCase() !== google.email.trim().toLowerCase()) return NextResponse.json({ error: "Liga o Todoist à mesma conta proprietária do ALEX." }, { status: 401 });
  try {
    const result = await todoistRequest(session, "/tasks?limit=100");
    const response = NextResponse.json({ tasks: Array.isArray(result.data) ? result.data : result.data?.results || [] }, { headers: { "Cache-Control": "no-store" } });
    if (result.session.refresh_token !== session.refresh_token) setTodoistSessionCookie(response, result.session);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível carregar tarefas do Todoist." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "todoist-task-write", 10, 60_000); if (limited) return limited;
  const google = await getGoogleSessionOrPersistent(request);
  if (!google) return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX." }, { status: 401 });
  const session = await getTodoistSessionOrPersistent(request);
  if (!session || session.owner_email.trim().toLowerCase() !== google.email.trim().toLowerCase()) return NextResponse.json({ error: "Liga o Todoist à mesma conta proprietária do ALEX." }, { status: 401 });
  try {
    const body = await readBoundedJson(request, 8_192) as { content?: unknown; projectId?: unknown; dueString?: unknown; priority?: unknown; confirmationToken?: unknown; proposalId?: unknown };
    const content = typeof body.content === "string" ? body.content.trim().slice(0, 500) : "";
    if (!content) return NextResponse.json({ error: "Escreve o nome da tarefa." }, { status: 400 });
    const payload: Record<string, unknown> = { content };
    if (typeof body.projectId === "string" && body.projectId.trim()) payload.project_id = body.projectId.trim();
    if (typeof body.dueString === "string" && body.dueString.trim()) payload.due_string = body.dueString.trim();
    const priorityValues: Record<string, number> = { p1: 4, p2: 3, p3: 2, p4: 1 };
    if (typeof body.priority === "string" && Object.prototype.hasOwnProperty.call(priorityValues, body.priority)) payload.priority = priorityValues[body.priority];
    const confirmationPayload = {
      content,
      ...(typeof body.projectId === "string" && body.projectId.trim() ? { projectId: body.projectId.trim() } : {}),
      ...(typeof body.dueString === "string" && body.dueString.trim() ? { dueString: body.dueString.trim() } : {}),
      ...(typeof body.priority === "string" && ["p1", "p2", "p3", "p4"].includes(body.priority) ? { priority: body.priority } : {}),
    };
    let confirmed = false;
    try { confirmed = await (await consumeStoredActionProposal(body.proposalId, "todoist.create", confirmationPayload, body.confirmationToken, session.owner_email.toLowerCase())) && await consumeActionConfirmation(body.confirmationToken, "todoist.create", confirmationPayload, session.owner_email.toLowerCase()); }
    catch { return NextResponse.json({ error: "O serviço de confirmação está indisponível. A ação não foi executada." }, { status: 503 }); }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
    const result = await todoistRequest(session, "/tasks", { method: "POST", body: JSON.stringify(payload) });
    const response = NextResponse.json({ task: result.data }, { status: 201 });
    if (result.session.refresh_token !== session.refresh_token) setTodoistSessionCookie(response, result.session);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível criar a tarefa no Todoist." }, { status: 502 });
  }
}
