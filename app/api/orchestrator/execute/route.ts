import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { createAgentPlan } from "@/lib/agent-planner";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { getTodoistSession, getTodoistSessionOrPersistent } from "@/lib/todoist-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { createOrLoadExecutionJob, saveExecutionJob } from "@/lib/orchestrator-executor-store";
import { startNextExecutionStep, completeExecutionStep, failExecutionStep, recordExecutionResult, commandForExecutionStep, type ExecutionJob } from "@/lib/orchestrator-executor";
import { POST as dispatchCommand } from "@/app/api/commands/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COMMANDS: Record<string, string> = {
  calendar: "consulta a minha agenda",
  tasks: "mostra as minhas tarefas",
  metricool: "mostra o estado da Metricool",
  business: "mostra o meu negócio",
  learning: "mostra a minha memória",
  agents: "agentes",
  status: "estado do sistema",
  help: "ajuda",
};

function responseError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Runs one owner-scoped, sequential, read-only job through the existing
 * command dispatcher. The dispatcher remains the source of truth for provider
 * authentication, permissions, rate limits and data shaping.
 */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const limited = await enforceDistributedRateLimit(request, "orchestrator-execute", 5, 60_000);
  if (limited) return limited;

  const db = getD1PrivateStore();
  if (!db) return responseError("O executor persistente só está disponível no ambiente Cloudflare.", 503);

  const google = await getGoogleSessionOrPersistent(request);
  const todoistBrowser = getTodoistSession(request);
  const todoist = todoistBrowser ? await getTodoistSessionOrPersistent(request) : null;
  if (!google && !todoist) return responseError("Sessão do proprietário não autorizada.", 401);

  let body: { goal?: unknown; idempotencyKey?: unknown };
  try { body = await readBoundedJson(request, 4_000) as typeof body; }
  catch { return responseError("Corpo do pedido inválido ou demasiado grande.", 400); }

  if (typeof body?.goal !== "string" || !body.goal.trim() || body.goal.length > 2_000) {
    return responseError("Indica um objetivo entre 1 e 2.000 caracteres.", 400);
  }
  if (typeof body.idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(body.idempotencyKey)) {
    return responseError("É necessária uma chave de idempotência válida (8–128 caracteres).", 400);
  }

  const ownerId = google?.sub ?? todoist?.owner_email?.toLowerCase();
  if (typeof ownerId !== "string" || !ownerId.trim()) {
    return responseError("Não foi possível identificar a conta proprietária da sessão.", 401);
  }

  const plan = createAgentPlan(body.goal);
  if (plan.status !== "ready" || plan.steps.length === 0) {
    return NextResponse.json({ status: "needs_clarification", plan, executed: false }, { status: 422, headers: { "Cache-Control": "no-store" } });
  }

  let stored: Awaited<ReturnType<typeof createOrLoadExecutionJob>>;
  try {
    stored = await createOrLoadExecutionJob(db, plan, ownerId, body.idempotencyKey);
  } catch {
    return responseError("Não foi possível criar ou validar o trabalho persistente.", 409);
  }

  let job: ExecutionJob = stored.job;
  let version = stored.version;
  if (!stored.created) {
    return NextResponse.json({
      status: job.status,
      executed: false,
      replay: true,
      job: { id: job.id, status: job.status, steps: job.steps },
      results: job.results ?? [],
      message: "Esta chave já foi utilizada. O trabalho não será repetido automaticamente.",
    }, { headers: { "Cache-Control": "no-store" } });
  }


  try {
    while (job.steps.some(step => step.status === "pending")) {
      const next = job.steps.find(step => step.status === "pending")!;
      const command = commandForExecutionStep(next.intent, body.goal);
      if (!command || next.action !== "read" || next.requiresUserConfirmation) {
        job = {
          ...job,
          steps: job.steps.map(step => step.id === next.id ? { ...step, status: "blocked", errorCode: "not_allowlisted" } : step),
          status: "blocked",
          updatedAt: new Date().toISOString(),
        };
        const saved = await saveExecutionJob(db, job, version);
        job = saved.job; version = saved.version;
        break;
      }

      job = startNextExecutionStep(job);
      let saved = await saveExecutionJob(db, job, version);
      job = saved.job; version = saved.version;

      const dispatched = await dispatchCommand(new NextRequest(request.url, {
        method: "POST",
        headers: new Headers({
          cookie: request.headers.get("cookie") || "",
          origin: new URL(request.url).origin,
          "content-type": "application/json",
        }),
        body: JSON.stringify({ command }),
      }));
      const payload = await dispatched.json().catch(() => ({ error: "Resposta do agente inválida." }));
      if (!dispatched.ok || payload?.executed !== true || payload?.status !== "completed") {
        const errorCode = dispatched.status === 401 ? "integration_auth_required" : dispatched.status === 429 ? "rate_limited" : "agent_read_failed";
        job = failExecutionStep(job, next.id, errorCode);
        saved = await saveExecutionJob(db, job, version);
        job = saved.job; version = saved.version;
        return NextResponse.json({
          status: job.status, executed: (job.results ?? []).length > 0, job: { id: job.id, status: job.status, steps: job.steps },
          results: job.results ?? [], error: payload?.error || payload?.message || "A leitura do agente falhou; não foi repetida.",
        }, { status: dispatched.status === 401 ? 401 : 502, headers: { "Cache-Control": "no-store" } });
      }

      job = recordExecutionResult(job, next.id, next.intent, payload);
      job = completeExecutionStep(job, next.id);
      saved = await saveExecutionJob(db, job, version);
      job = saved.job; version = saved.version;
    }
  } catch {
    return responseError("O trabalho ficou guardado para auditoria, mas ocorreu uma falha. Não repitas com uma nova chave sem verificar o estado.", 500);
  }

  return NextResponse.json({
    status: job.status,
    executed: (job.results ?? []).length > 0,
    replay: false,
    job: { id: job.id, status: job.status, steps: job.steps },
    results: job.results ?? [],
    policy: "read_only",
    message: job.status === "completed" ? "Todas as consultas autorizadas foram concluídas." : "O trabalho foi bloqueado antes de executar ações não permitidas.",
  }, { headers: { "Cache-Control": "no-store" } });
}
