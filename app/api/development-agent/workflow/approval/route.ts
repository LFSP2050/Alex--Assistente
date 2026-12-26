import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { createD1DevelopmentTaskStore, deriveDevelopmentOwnerKey } from "@/lib/development-task-store";
import type { D1Database } from "@/lib/d1-private-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type WorkflowInstance = { status(): Promise<{ status: string }> };
type WorkflowBinding = {
  create(args: { id: string; params: { taskId: string; ownerKey: string; approvedCallId: string; mode?: "development" | "assistant" } }): Promise<WorkflowInstance>;
  get(id: string): Promise<WorkflowInstance>;
};
type Env = { ALEX_DB?: D1Database; AUTH_SECRET?: string; ALEX_DEVELOPMENT_WORKFLOW?: WorkflowBinding };

function getEnv(): Env { return getCloudflareContext().env as unknown as Env; }
function validTaskId(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(value); }
function validCallId(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value); }

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session?.sub) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const limited = await enforceDistributedRateLimit(request, "development-workflow-approval", 3, 60_000);
  if (limited) return limited;

  try {
    const env = getEnv();
    const secret = env.AUTH_SECRET;
    if (!secret || new TextEncoder().encode(secret).byteLength < 32 || !env.ALEX_DB || !env.ALEX_DEVELOPMENT_WORKFLOW) {
      return NextResponse.json({ error: "A cifragem, D1 ou Cloudflare Workflow não está configurado." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const body = await readBoundedJson(request, 2_000) as { taskId?: unknown; callId?: unknown };
    if (!validTaskId(body?.taskId) || !validCallId(body?.callId)) {
      return NextResponse.json({ error: "Identificador de tarefa ou operação inválido." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    const ownerKey = await deriveDevelopmentOwnerKey(secret, session.sub);
    const store = createD1DevelopmentTaskStore(env.ALEX_DB, secret);
    const current = await store.load(body.taskId, ownerKey);
    if (!current) return NextResponse.json({ error: "Tarefa não encontrada ou expirada." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    const state = current.state;
    const pending = state.pendingApproval;
    const alreadyApproved = state.approvedCallId === body.callId &&
      (state.status === "running" || state.status === "needs_approval");
    if (!alreadyApproved && (state.status !== "needs_approval" || !pending || pending.callId !== body.callId)) {
      return NextResponse.json({ error: "A operação já não está pendente ou não corresponde ao pedido." }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    if (state.approvedCallId && state.approvedCallId !== body.callId) {
      return NextResponse.json({ error: "Existe outra aprovação registada para esta tarefa." }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }

    if (!state.approvedCallId) {
      const approved = { ...state, approvedCallId: body.callId, updatedAt: new Date().toISOString() };
      if (!await store.compareAndSwap(body.taskId, ownerKey, current.version, approved)) {
        return NextResponse.json({ error: "A tarefa foi alterada em simultâneo. Atualiza o estado antes de aprovar." }, { status: 409, headers: { "Cache-Control": "no-store" } });
      }
    }

    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.taskId + ":" + body.callId));
    const workflowId = body.taskId + "-a-" + [...new Uint8Array(digest)].slice(0, 16).map(v => v.toString(16).padStart(2, "0")).join("");
    try {
      await env.ALEX_DEVELOPMENT_WORKFLOW.create({
        id: workflowId,
        params: { taskId: body.taskId, ownerKey, approvedCallId: body.callId, mode: state.workflowMode || "development" },
      });
    } catch {
      try {
        const existing = await env.ALEX_DEVELOPMENT_WORKFLOW.get(workflowId);
        const status = await existing.status();
        if (status.status === "errored" || status.status === "terminated") {
          return NextResponse.json({ taskId: body.taskId, status: "failed", error: "A execução aprovada terminou com erro. Consulta o estado da tarefa antes de repetir." }, { status: 503, headers: { "Cache-Control": "no-store" } });
        }
      } catch {
        return NextResponse.json({ taskId: body.taskId, status: "starting", reconciliationRequired: true, error: "A aprovação foi registada; o arranque ainda não pôde ser confirmado. Não repitas a operação." }, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "3" } });
      }
    }
    return NextResponse.json({ taskId: body.taskId, status: "accepted", approvedCallId: body.callId, durable: true }, { status: 202, headers: { "Cache-Control": "no-store", "Retry-After": "2" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao aprovar a operação.";
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
