import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { consumeStoredActionProposal } from "@/lib/action-proposals";

export const runtime = "nodejs";
type Context = { params: Promise<{ taskId: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "task-write", 10, 60_000); if (limited) return limited;
  const session = await getGoogleSessionOrPersistent(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
  try {
    const { taskId } = await context.params;
    const body = await readBoundedJson(request, 8_192) as Record<string, unknown>;
    if (body.status !== "completed") return NextResponse.json({ error: "Estado de tarefa inválido." }, { status: 400 });
    let confirmed = false;
    try { confirmed = await (await consumeStoredActionProposal(body.proposalId, "task.complete", { taskId, status: "completed" }, body.confirmationToken, session.sub)) && await consumeActionConfirmation(body.confirmationToken, "task.complete", { taskId, status: "completed" }, session.sub); }
    catch { return NextResponse.json({ error: "O serviço de confirmação está indisponível. A ação não foi executada." }, { status: 503 }); }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a ação e confirma novamente." }, { status: 403 });
    const { data: current, session: first } = await googleCalendarRequest(session, "/calendars/primary/events/" + encodeURIComponent(taskId));
    if (current?.extendedProperties?.private?.alexTask !== "true") return NextResponse.json({ error: "Esta tarefa não pertence ao ALEX." }, { status: 404 });
    const privateProps = { ...(current.extendedProperties?.private || {}), alexTaskStatus: "completed", completedAt: new Date().toISOString() };
    const { data, session: valid } = await googleCalendarRequest(first, "/calendars/primary/events/" + encodeURIComponent(taskId), {
      method: "PATCH", body: JSON.stringify({ extendedProperties: { private: privateProps }, summary: "Concluída: " + (privateProps.originalTitle || current.summary || "Tarefa") }),
    });
    const response = NextResponse.json({ task: data });
    if (valid !== session) setSessionCookie(response, valid);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível concluir a tarefa." }, { status: 502 });
  }
}
