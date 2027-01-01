import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSession, getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createD1DevelopmentTaskStore, deriveDevelopmentOwnerKey } from "@/lib/development-task-store";

export const runtime = "nodejs";

type WorkflowBinding = {
  get(id: string): Promise<{
    status(): Promise<{ status: string; error?: { message?: string }; output?: unknown }>;
    restart(): Promise<void>;
  }>;
};

type RuntimeEnv = {
  ALEX_DB?: { prepare: (sql: string) => any };
  AUTH_SECRET?: string;
  ALEX_DEVELOPMENT_WORKFLOW?: WorkflowBinding;
};

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "development-task-control", 20, 60_000);
  if (limited) return limited;

  const cookieSession = getGoogleSession(request);
  if (!cookieSession) return NextResponse.json({ error: "Inicia sessão Google no ALEX para aceder a esta tarefa." }, { status: 401 });

  try {
    const body = await readBoundedJson(request, 4_096) as {
      taskId?: unknown;
      action?: unknown;
      callId?: unknown;
    };
    if (typeof body.taskId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(body.taskId) ||
        !["status", "approve"].includes(String(body.action))) {
      return NextResponse.json({ error: "Pedido de tarefa inválido." }, { status: 400 });
    }

    const env = getCloudflareContext().env as unknown as RuntimeEnv;
    if (!env.ALEX_DB || !env.AUTH_SECRET || env.AUTH_SECRET.length < 32 || !env.ALEX_DEVELOPMENT_WORKFLOW) {
      return NextResponse.json({ error: "O serviço de tarefas autónomas não está disponível neste ambiente." }, { status: 503 });
    }
    const session = await getGoogleSessionOrPersistent(request);
    if (!session || session.sub !== cookieSession.sub) {
      return NextResponse.json({ error: "A sessão Google já não é válida." }, { status: 401 });
    }

    const ownerKey = await deriveDevelopmentOwnerKey(env.AUTH_SECRET, session.sub);
    const store = createD1DevelopmentTaskStore(env.ALEX_DB, env.AUTH_SECRET);
    const saved = await store.load(body.taskId, ownerKey);
    if (!saved) return NextResponse.json({ error: "Tarefa não encontrada ou sem acesso." }, { status: 404 });

    if (body.action === "approve") {
      if (typeof body.callId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(body.callId) ||
          saved.state.status !== "needs_approval" || !saved.state.pendingApproval ||
          saved.state.pendingApproval.callId !== body.callId ||
          (saved.state.approvedCallId && saved.state.approvedCallId !== body.callId)) {
        return NextResponse.json({ error: "Não existe uma aprovação pendente correspondente a este pedido." }, { status: 409 });
      }
      if (!saved.state.approvedCallId) {
        const approved = { ...saved.state, approvedCallId: body.callId, updatedAt: new Date().toISOString() };
        if (!await store.compareAndSwap(body.taskId, ownerKey, saved.version, approved)) {
          return NextResponse.json({ error: "A tarefa foi alterada entretanto. Atualiza o estado antes de aprovar." }, { status: 409 });
        }
      }
      const instance = await env.ALEX_DEVELOPMENT_WORKFLOW.get(body.taskId);
      await instance.restart();
      return NextResponse.json({
        taskId: body.taskId,
        status: "approval_accepted",
        message: "A aprovação foi registada e o Workflow foi retomado."
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const workflow = await env.ALEX_DEVELOPMENT_WORKFLOW.get(body.taskId).then(instance => instance.status()).catch(() => null);
    return NextResponse.json({
      taskId: body.taskId,
      status: saved.state.status,
      step: saved.state.step,
      result: saved.state.result || null,
      pendingApproval: saved.state.pendingApproval || null,
      workflowStatus: workflow?.status || "unavailable",
      workflowError: workflow?.error?.message || null,
      updatedAt: saved.state.updatedAt
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno.";
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
