import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";
import { getTodoistSessionOrPersistent, setTodoistSessionCookie, todoistRequest } from "@/lib/todoist-auth";
import { consumeActionConfirmation, type ConfirmableAction } from "@/lib/action-confirmation";
import { consumeStoredActionProposal } from "@/lib/action-proposals";

export const runtime = "nodejs";

// Deploy marker: confirmed Todoist actions stay behind the central chat gateway.

async function consumeProposalAndToken(id: unknown, token: unknown, action: ConfirmableAction, payload: Record<string, unknown>, owner: string) {
  const claimed = await consumeStoredActionProposal(id, action, payload, token, owner);
  if (!claimed) return false;
  return consumeActionConfirmation(token, action, payload, owner);
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "confirmed-action-execute", 5, 60_000);
  if (limited) return limited;

  const google = await getGoogleSessionOrPersistent(request);
  if (!google) return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX." }, { status: 401 });

  try {
    const body = await readBoundedJson(request, 8_192) as Record<string, unknown>;
    if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
      return NextResponse.json({ error: "Dados da ação confirmada inválidos." }, { status: 400 });
    }
    const input = body.payload as Record<string, unknown>;
    if (body.action === "calendar.create") {
      const summary = typeof input.summary === "string" ? input.summary.trim().slice(0, 200) : "";
      const start = typeof input.start === "string" ? input.start : "";
      const end = typeof input.end === "string" ? input.end : "";
      if (Object.keys(input).some(key => !["summary", "start", "end"].includes(key)) ||
          !summary || !start || !end || !Number.isFinite(Date.parse(start)) ||
          !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) {
        return NextResponse.json({ error: "Os dados do evento são inválidos." }, { status: 400 });
      }
      const payload = { summary, start, end };
      let confirmed = false;
      try { confirmed = await consumeProposalAndToken(body.proposalId, body.confirmationToken, "calendar.create", payload, google.sub); }
      catch { return NextResponse.json({ error: "O serviço de confirmação está indisponível. O evento não foi criado." }, { status: 503 }); }
      if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
      const { data, session: valid } = await googleCalendarRequest(google, "/calendars/primary/events", {
        method: "POST",
        body: JSON.stringify({ summary, start: { dateTime: start }, end: { dateTime: end } }),
      });
      const response = NextResponse.json({ ok: true, event: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
      if (valid !== google) setSessionCookie(response, valid);
      return response;
    }
    if (!["todoist.create", "todoist.complete", "todoist.update"].includes(String(body.action))) {
      return NextResponse.json({ error: "Ação confirmada desconhecida ou inválida." }, { status: 400 });
    }
    const session = await getTodoistSessionOrPersistent(request);
    if (!session || session.owner_email.trim().toLowerCase() !== google.email.trim().toLowerCase()) {
      return NextResponse.json({ error: "Liga o Todoist à mesma conta proprietária do ALEX." }, { status: 401 });
    }
    if (body.action === "todoist.update") {
      const taskId = typeof input.taskId === "string" ? input.taskId.trim().slice(0, 128) : "";
      const content = typeof input.content === "string" ? input.content.trim().slice(0, 500) : "";
      const priority = ["p1", "p2", "p3", "p4"].includes(String(input.priority)) ? String(input.priority) : "";
      const payload = { taskId, content, priority };
      if (!taskId || !content || !priority || Object.keys(input).some(key => !["taskId", "content", "priority"].includes(key))) return NextResponse.json({ error: "Os dados da alteração da tarefa são inválidos." }, { status: 400 });
      let confirmed = false;
      try { confirmed = await consumeProposalAndToken(body.proposalId, body.confirmationToken, "todoist.update", payload, session.owner_email.toLowerCase()); }
      catch { return NextResponse.json({ error: "O serviço de confirmação está indisponível. A tarefa não foi alterada." }, { status: 503 }); }
      if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a alteração e confirma novamente." }, { status: 403 });
      const priorities: Record<string, number> = { p1: 4, p2: 3, p3: 2, p4: 1 };
      const result = await todoistRequest(session, "/tasks/" + encodeURIComponent(taskId), { method: "POST", body: JSON.stringify({ content, priority: priorities[priority] }) });
      const response = NextResponse.json({ ok: true, task: result.data }, { headers: { "Cache-Control": "no-store" } });
      if (result.session.refresh_token !== session.refresh_token) setTodoistSessionCookie(response, result.session);
      return response;
    }
    if (body.action === "todoist.complete") {
      const taskId = typeof input.taskId === "string" ? input.taskId.trim().slice(0, 128) : "";
      const content = typeof input.content === "string" ? input.content.trim().slice(0, 500) : "";
      const payload = { taskId, content };
      if (!taskId || !content || Object.keys(input).some(key => !["taskId", "content"].includes(key))) {
        return NextResponse.json({ error: "Os dados da tarefa são inválidos." }, { status: 400 });
      }
      let confirmed = false;
      try {
        confirmed = await consumeProposalAndToken(body.proposalId, body.confirmationToken, "todoist.complete", payload, session.owner_email.toLowerCase());
      } catch {
        return NextResponse.json({ error: "O serviço de confirmação está indisponível. A ação não foi executada." }, { status: 503 });
      }
      if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
      const result = await todoistRequest(session, "/tasks/" + encodeURIComponent(taskId) + "/close", { method: "POST" });
      const response = NextResponse.json({ ok: true, taskId, content }, { headers: { "Cache-Control": "no-store" } });
      if (result.session.refresh_token !== session.refresh_token) setTodoistSessionCookie(response, result.session);
      return response;
    }
    const content = typeof input.content === "string" ? input.content.trim().slice(0, 500) : "";
    const projectId = typeof input.projectId === "string" ? input.projectId.trim().slice(0, 128) : "";
    const dueString = typeof input.dueString === "string" ? input.dueString.trim().slice(0, 200) : "";
    const priority = ["p1", "p2", "p3", "p4"].includes(String(input.priority)) ? String(input.priority) : "";
    if (!content || Object.keys(input).some(key => !["content", "projectId", "dueString", "priority"].includes(key))) {
      return NextResponse.json({ error: "Os dados da tarefa são inválidos." }, { status: 400 });
    }
    const payload = {
      content,
      ...(projectId ? { projectId } : {}),
      ...(dueString ? { dueString } : {}),
      ...(priority ? { priority } : {}),
    };
    let confirmed = false;
    try {
      confirmed = await consumeProposalAndToken(body.proposalId, body.confirmationToken, "todoist.create", payload, session.owner_email.toLowerCase());
    } catch {
      return NextResponse.json({ error: "O serviço de confirmação está indisponível. A ação não foi executada." }, { status: 503 });
    }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });

    const todoistPayload: Record<string, unknown> = { content };
    if (projectId) todoistPayload.project_id = projectId;
    if (dueString) todoistPayload.due_string = dueString;
    const priorities: Record<string, number> = { p1: 4, p2: 3, p3: 2, p4: 1 };
    if (priority) todoistPayload.priority = priorities[priority];
    const result = await todoistRequest(session, "/tasks", { method: "POST", body: JSON.stringify(todoistPayload) });
    const response = NextResponse.json({ ok: true, task: result.data }, { status: 201, headers: { "Cache-Control": "no-store" } });
    if (result.session.refresh_token !== session.refresh_token) setTodoistSessionCookie(response, result.session);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível executar a ação confirmada." }, { status: 502 });
  }
}
