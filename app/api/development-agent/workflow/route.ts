import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { createD1DevelopmentTaskStore, deriveDevelopmentOwnerKey } from "@/lib/development-task-store";
import type { DevelopmentTaskState } from "@/lib/development-agent";
import type { D1Database } from "@/lib/d1-private-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type WorkflowBinding = {
  create(args: { id: string; params: { taskId: string; ownerKey: string; prompt: string } }): Promise<unknown>;
};
type Env = {
  ALEX_DB?: D1Database;
  ALEX_DEVELOPMENT_WORKFLOW?: WorkflowBinding;
};

function validTaskId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

async function ownerContext(request: NextRequest) {
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session?.sub) return null;
  const secret = process.env.AUTH_SECRET;
  if (!secret || new TextEncoder().encode(secret).byteLength < 32) throw new Error("A cifragem de tarefas não está configurada.");
  return { ownerKey: await deriveDevelopmentOwnerKey(secret, session.sub), secret };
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
    const body = await readBoundedJson(request, 10_000) as { prompt?: unknown };
    if (typeof body?.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 8_000) {
      return NextResponse.json({ error: "Indica uma tarefa com até 8.000 caracteres." }, { status: 400 });
    }
    const env = getEnv();
    if (!env.ALEX_DB || !env.ALEX_DEVELOPMENT_WORKFLOW) {
      return NextResponse.json({ error: "O binding Cloudflare Workflow ou D1 não está configurado." }, { status: 503 });
    }

    const taskId = crypto.randomUUID().replaceAll("-", "");
    const store = createD1DevelopmentTaskStore(env.ALEX_DB, owner.secret);
    const initial: DevelopmentTaskState = {
      schemaVersion: 1,
      taskId,
      ownerId: owner.ownerKey,
      status: "running",
      step: 0,
      messages: [{ role: "user", content: body.prompt.trim() }],
      updatedAt: new Date().toISOString(),
    };
    if (!await store.create(initial)) {
      return NextResponse.json({ error: "Não foi possível reservar a tarefa." }, { status: 409 });
    }

    try {
      await env.ALEX_DEVELOPMENT_WORKFLOW.create({
        id: taskId,
        params: { taskId, ownerKey: owner.ownerKey, prompt: body.prompt.trim() },
      });
    } catch (error) {
      const current = await store.load(taskId, owner.ownerKey);
      if (current) {
        const failed = { ...current.state, status: "failed" as const, result: "Não foi possível iniciar a execução durável." };
        await store.compareAndSwap(taskId, owner.ownerKey, current.version, failed);
      }
      throw error;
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
    const current = await createD1DevelopmentTaskStore(env.ALEX_DB, owner.secret).load(taskId, owner.ownerKey);
    if (!current) return NextResponse.json({ error: "Tarefa não encontrada ou expirada para esta sessão." }, { status: 404 });
    const state = current.state;
    return NextResponse.json({
      taskId: state.taskId,
      status: state.status,
      step: state.step,
      result: state.result || null,
      pendingApproval: state.pendingApproval || null,
      messages: state.messages.slice(-12),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao consultar a tarefa.";
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
