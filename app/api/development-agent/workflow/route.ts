import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { createD1DevelopmentTaskStore, deriveDevelopmentOwnerKey } from "@/lib/development-task-store";
import type { DevelopmentTaskState } from "@/lib/development-agent";
import { buildDevelopmentTaskContext } from "@/lib/development-task-context";
import type { D1Database } from "@/lib/d1-private-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type WorkflowInstance = {
  status(): Promise<{ status: string; error?: { name?: string; message?: string } }>;
};
type WorkflowBinding = {
  create(args: { id: string; params: { taskId: string; ownerKey: string; approvedCallId?: string; mode?: "development" | "assistant" } }): Promise<WorkflowInstance>;
  get(id: string): Promise<WorkflowInstance>;
};
type Env = {
  ALEX_DB?: D1Database;
  AUTH_SECRET?: string;
  ALEX_DEVELOPMENT_WORKFLOW?: WorkflowBinding;
};

function validTaskId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

async function ownerContext(request: NextRequest) {
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session?.sub) return null;
  const secret = getEnv().AUTH_SECRET;
  if (!secret || new TextEncoder().encode(secret).byteLength < 32) throw new Error("A cifragem de tarefas não está configurada.");
  return { ownerKey: await deriveDevelopmentOwnerKey(secret, session.sub), secret };
}

async function approvalWorkflowId(taskId: string, callId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(taskId + ":" + callId));
  return taskId + "-a-" + [...new Uint8Array(digest)].slice(0, 16).map(v => v.toString(16).padStart(2, "0")).join("");
}

function getEnv(): Env {
  return getCloudflareContext().env as unknown as Env;
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  let owner: Awaited<ReturnType<typeof ownerContext>>;
  try { owner = await ownerContext(request); }
  catch (error) {
    const message = error instanceof Error ? error.message : "Falha de autenticação.";
    return NextResponse.json({ error: message }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!owner) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });

  const limited = await enforceDistributedRateLimit(request, "development-workflow", 3, 60_000);
  if (limited) return limited;

  try {
    const body = await readBoundedJson(request, 10_000) as { prompt?: unknown; mode?: unknown; previousTaskId?: unknown };
    if (typeof body?.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 8_000) {
      return NextResponse.json({ error: "Indica uma tarefa com até 8.000 caracteres." }, { status: 400 });
    }
    const mode = body.mode === undefined ? "development" : body.mode;
    if (mode !== "development" && mode !== "assistant") {
      return NextResponse.json({ error: "Modo de execução inválido." }, { status: 400 });
    }
    const env = getEnv();
    if (!env.ALEX_DB || !env.ALEX_DEVELOPMENT_WORKFLOW) {
      return NextResponse.json({ error: "O binding Cloudflare Workflow ou D1 não está configurado." }, { status: 503 });
    }

    const taskId = crypto.randomUUID().replaceAll("-", "");
    const store = createD1DevelopmentTaskStore(env.ALEX_DB, owner.secret);
    let messages: DevelopmentTaskState["messages"] = [{ role: "user", content: body.prompt.trim() }];
    if (body.previousTaskId !== undefined) {
      if (!validTaskId(body.previousTaskId)) {
        return NextResponse.json({ error: "Identificador da tarefa anterior inválido." }, { status: 400 });
      }
      const previous = await store.load(body.previousTaskId, owner.ownerKey);
      if (!previous) {
        return NextResponse.json({ error: "A tarefa anterior não existe ou não pertence a esta sessão." }, { status: 404 });
      }
      const carried = buildDevelopmentTaskContext(previous.state, owner.ownerKey, mode, body.prompt.trim());
      if (!carried) {
        return NextResponse.json({ error: "Só é possível recuperar contexto de uma tarefa concluída do mesmo utilizador e modo, sem aprovações pendentes." }, { status: 409 });
      }
      messages = carried;
    }
    const initial: DevelopmentTaskState = {
      schemaVersion: 1,
      taskId,
      ownerId: owner.ownerKey,
      workflowMode: mode,
      status: "running",
      step: 0,
      messages,
      updatedAt: new Date().toISOString(),
    };
    if (!await store.create(initial)) {
      return NextResponse.json({ error: "Não foi possível reservar a tarefa." }, { status: 409 });
    }

    try {
      await env.ALEX_DEVELOPMENT_WORKFLOW.create({
        id: taskId,
        params: { taskId, ownerKey: owner.ownerKey, mode },
      });
    } catch (createError) {
      // A create() rejection can be ambiguous: the instance may have been accepted
      // before the response was lost. Never mark D1 failed without checking Cloudflare.
      try {
        const instance = await env.ALEX_DEVELOPMENT_WORKFLOW.get(taskId);
        const workflow = await instance.status();
        if (workflow.status === "errored" || workflow.status === "terminated") {
          const current = await store.load(taskId, owner.ownerKey);
          if (current?.state.status === "running") {
            const failed = {
              ...current.state,
              status: "failed" as const,
              result: "O Cloudflare Workflow terminou antes de concluir a tarefa.",
            };
            await store.compareAndSwap(taskId, owner.ownerKey, current.version, failed);
          }
          return NextResponse.json({
            taskId, status: "failed", durable: true,
            error: workflow.error?.message || "A execução durável terminou com erro.",
          }, { status: 503, headers: { "Cache-Control": "no-store" } });
        }
        return NextResponse.json({ taskId, status: "accepted", durable: true, reconciled: true }, {
          status: 202,
          headers: { "Cache-Control": "no-store", "Retry-After": "2" },
        });
      } catch {
        // Preserve the reserved D1 task. The client can resume polling by taskId;
        // a transient lookup failure is not proof that the workflow was rejected.
        const message = createError instanceof Error ? createError.message : "Resposta ambígua do Cloudflare.";
        return NextResponse.json({
          taskId,
          status: "starting",
          durable: false,
          reconciliationRequired: true,
          error: "O arranque ainda não pôde ser confirmado. A tarefa foi reservada e será reconciliada: " + message.slice(0, 180),
        }, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "3" } });
      }
    }

    return NextResponse.json({ taskId, status: "accepted", durable: true }, {
      status: 202,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao iniciar a tarefa.";
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function GET(request: NextRequest) {
  let owner: Awaited<ReturnType<typeof ownerContext>>;
  try { owner = await ownerContext(request); }
  catch (error) {
    const message = error instanceof Error ? error.message : "Falha de autenticação.";
    return NextResponse.json({ error: message }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!owner) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });

  const taskId = new URL(request.url).searchParams.get("taskId");
  if (!validTaskId(taskId)) return NextResponse.json({ error: "Identificador de tarefa inválido." }, { status: 400 });
  try {
    const env = getEnv();
    if (!env.ALEX_DB) return NextResponse.json({ error: "D1 não está configurada." }, { status: 503 });
    const store = createD1DevelopmentTaskStore(env.ALEX_DB, owner.secret);
    let current = await store.load(taskId, owner.ownerKey);
    if (!current) return NextResponse.json({ error: "Tarefa não encontrada ou expirada para esta sessão." }, { status: 404 });

    // Reconcile D1 with the authoritative Workflow instance when D1 is still running.
    if ((current.state.status === "running" || (current.state.status === "needs_approval" && Boolean(current.state.approvedCallId))) && env.ALEX_DEVELOPMENT_WORKFLOW) {
      try {
        const workflowId = current.state.approvedCallId
          ? await approvalWorkflowId(taskId, current.state.approvedCallId)
          : taskId;
        const instance = await env.ALEX_DEVELOPMENT_WORKFLOW.get(workflowId);
        const workflow = await instance.status();
        if (workflow.status === "errored" || workflow.status === "terminated" || workflow.status === "complete") {
          const failed = {
            ...current.state,
            status: "failed" as const,
            result: workflow.error?.message?.slice(0, 300) ||
              (workflow.status === "complete"
                ? "O Workflow terminou sem gravar um resultado final na tarefa."
                : "O Workflow terminou sem concluir a tarefa."),
            updatedAt: new Date().toISOString(),
          };
          await store.compareAndSwap(taskId, owner.ownerKey, current.version, failed);
          current = await store.load(taskId, owner.ownerKey) || { state: failed, version: current.version + 1 };
        }
      } catch {
        // Keep D1 state unchanged if Cloudflare status is temporarily unavailable.
      }
    }
    const state = current.state;
    const visibleStatus = state.status === "needs_approval" && state.approvedCallId ? "running" : state.status;
    return NextResponse.json({
      taskId: state.taskId,
      workflowMode: state.workflowMode || "development",
      status: visibleStatus,
      step: state.step,
      result: state.result || null,
      pendingApproval: visibleStatus === "needs_approval" ? state.pendingApproval || null : null,
      messages: state.messages.slice(-12),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao consultar a tarefa.";
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
