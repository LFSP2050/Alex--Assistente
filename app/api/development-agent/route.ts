import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { createD1DevelopmentTaskStore } from "@/lib/development-task-store";
import { createCloudflareDevelopmentModel } from "@/lib/development-agent-cloudflare";
import { runDevelopmentAgent } from "@/lib/development-agent";
import { createDevelopmentRepoTools } from "@/lib/development-agent-tools";
import { createEvolutionPullRequest, getEvolutionPullRequestValidation, listEvolutionFiles, readEvolutionFile } from "@/lib/github-app-evolution";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BRANCH = "cloudflare/metricool-port";

function validateTaskId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

export async function GET(request: NextRequest) {
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const taskId = new URL(request.url).searchParams.get("taskId");
  if (!validateTaskId(taskId)) return NextResponse.json({ error: "Identificador de tarefa inválido." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  try {
    const authSecret = process.env.AUTH_SECRET;
    if (!authSecret || authSecret.length < 32) return NextResponse.json({ error: "A cifragem de tarefas não está configurada." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const context = getCloudflareContext();
    const env = context.env as unknown as { ALEX_DB?: Parameters<typeof createD1DevelopmentTaskStore>[0] };
    if (!env.ALEX_DB) return NextResponse.json({ error: "O agente de desenvolvimento só funciona no Worker Cloudflare com D1 ativo." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const existing = await createD1DevelopmentTaskStore(env.ALEX_DB, authSecret).load(taskId, session.sub);
    if (!existing) return NextResponse.json({ error: "Tarefa não encontrada ou expirada para esta sessão." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    const state = existing.state;
    return NextResponse.json({
      taskId: state.taskId, status: state.status, step: state.step, result: state.result || null,
      pendingApproval: state.pendingApproval || null, messages: state.messages.slice(-12), branch: BRANCH,
      capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"]
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno.";
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });

  const limited = await enforceDistributedRateLimit(request, "development-agent", 5, 60_000);
  if (limited) return limited;

  try {
    const body = await readBoundedJson(request, 12_000) as { taskId?: unknown; prompt?: unknown; resume?: unknown };
    if (!validateTaskId(body?.taskId) || typeof body?.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 8_000) {
      return NextResponse.json({ error: "Indica taskId (16–64 caracteres) e prompt (máximo 8.000 caracteres)." }, { status: 400 });
    }
    const authSecret = process.env.AUTH_SECRET;
    if (!authSecret || authSecret.length < 32) return NextResponse.json({ error: "A cifragem de tarefas não está configurada." }, { status: 503 });

    const context = getCloudflareContext();
    const env = context.env as unknown as {
      AI?: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
      ALEX_DB?: Parameters<typeof createD1DevelopmentTaskStore>[0];
    };
    if (!env.ALEX_DB) return NextResponse.json({ error: "O agente de desenvolvimento só funciona no Worker Cloudflare com D1 ativo." }, { status: 503 });
    const model = createCloudflareDevelopmentModel({ binding: env.AI, model: "@cf/zai-org/glm-4.7-flash" });
    const store = createD1DevelopmentTaskStore(env.ALEX_DB, authSecret);
    const existing = await store.load(body.taskId, session.sub);
    if (existing && existing.state.status !== "running" && body.resume !== true) {
      return NextResponse.json({
        taskId: existing.state.taskId,
        status: existing.state.status,
        step: existing.state.step,
        result: existing.state.result || null,
        pendingApproval: existing.state.pendingApproval || null,
        messages: existing.state.messages.slice(-12),
        branch: BRANCH,
        capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"],
      }, { headers: { "Cache-Control": "no-store" } });
    }
    const task = await runDevelopmentAgent({
      ownerId: session.sub,
      taskId: body.taskId,
      prompt: body.prompt.trim(),
      model,
      tools: createDevelopmentRepoTools({
        readFile: readEvolutionFile,
        listFiles: listEvolutionFiles,
        getPullRequestValidation: getEvolutionPullRequestValidation,
        createPullRequest: createEvolutionPullRequest,
      }),
      store,
      signal: request.signal,
    });
    return NextResponse.json({
      taskId: task.taskId,
      status: task.status,
      step: task.step,
      result: task.result || null,
      pendingApproval: task.pendingApproval || null,
      messages: task.messages.slice(-12),
      branch: BRANCH,
      capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno.";
    const status = message.includes("excede o tamanho permitido") ? 413
      : message.includes("concurrently") ? 409
      : message.includes("not configured") || message.includes("não está configurada") ? 503
      : 502;
    return NextResponse.json({ error: message.slice(0, 400) }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
export async function GET(request: NextRequest) {
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const taskId = new URL(request.url).searchParams.get("taskId");
  if (!validateTaskId(taskId)) return NextResponse.json({ error: "Identificador de tarefa inválido." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  try {
    const authSecret = process.env.AUTH_SECRET;
    if (!authSecret || authSecret.length < 32) return NextResponse.json({ error: "A cifragem de tarefas não está configurada." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const context = getCloudflareContext();
    const env = context.env as unknown as { ALEX_DB?: Parameters<typeof createD1DevelopmentTaskStore>[0] };
    if (!env.ALEX_DB) return NextResponse.json({ error: "O agente de desenvolvimento só funciona no Worker Cloudflare com D1 ativo." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const existing = await createD1DevelopmentTaskStore(env.ALEX_DB, authSecret).load(taskId, session.sub);
    if (!existing) return NextResponse.json({ error: "Tarefa não encontrada ou expirada para esta sessão." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    const state = existing.state;
    return NextResponse.json({
      taskId: state.taskId, status: state.status, step: state.step, result: state.result || null,
      pendingApproval: state.pendingApproval || null, messages: state.messages.slice(-12), branch: BRANCH,
      capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"]
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno.";
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });

  const limited = await enforceDistributedRateLimit(request, "development-agent", 5, 60_000);
  if (limited) return limited;

  try {
    const body = await readBoundedJson(request, 12_000) as { taskId?: unknown; prompt?: unknown; resume?: unknown };
    if (!validateTaskId(body?.taskId) || typeof body?.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 8_000) {
      return NextResponse.json({ error: "Indica taskId (16–64 caracteres) e prompt (máximo 8.000 caracteres)." }, { status: 400 });
    }
    const authSecret = process.env.AUTH_SECRET;
    if (!authSecret || authSecret.length < 32) return NextResponse.json({ error: "A cifragem de tarefas não está configurada." }, { status: 503 });

    const context = getCloudflareContext();
    const env = context.env as unknown as {
      AI?: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
      ALEX_DB?: Parameters<typeof createD1DevelopmentTaskStore>[0];
    };
    if (!env.ALEX_DB) return NextResponse.json({ error: "O agente de desenvolvimento só funciona no Worker Cloudflare com D1 ativo." }, { status: 503 });
    const model = createCloudflareDevelopmentModel({ binding: env.AI, model: "@cf/zai-org/glm-4.7-flash" });
    const store = createD1DevelopmentTaskStore(env.ALEX_DB, authSecret);
    const existing = await store.load(body.taskId, session.sub);
    if (existing && existing.state.status !== "running" && body.resume !== true) {
      return NextResponse.json({
        taskId: existing.state.taskId,
        status: existing.state.status,
        step: existing.state.step,
        result: existing.state.result || null,
        pendingApproval: existing.state.pendingApproval || null,
        messages: existing.state.messages.slice(-12),
        branch: BRANCH,
        capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"],
      }, { headers: { "Cache-Control": "no-store" } });
    }
    const task = await runDevelopmentAgent({
      ownerId: session.sub,
      taskId: body.taskId,
      prompt: body.prompt.trim(),
      model,
      tools: createDevelopmentRepoTools(),
      store,
      signal: request.signal,
    });
    return NextResponse.json({
      taskId: task.taskId,
      status: task.status,
      step: task.step,
      result: task.result || null,
      pendingApproval: task.pendingApproval || null,
      messages: task.messages.slice(-12),
      branch: BRANCH,
      capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno.";
    const status = message.includes("excede o tamanho permitido") ? 413
      : message.includes("concurrently") ? 409
      : message.includes("not configured") || message.includes("não está configurada") ? 503
      : 502;
    return NextResponse.json({ error: message.slice(0, 400) }, { status, headers: { "Cache-Control": "no-store" } });
  }
}

export async function GET(request: NextRequest) {
  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const taskId = new URL(request.url).searchParams.get("taskId");
  if (!validateTaskId(taskId)) return NextResponse.json({ error: "Identificador de tarefa inválido." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  try {
    const authSecret = process.env.AUTH_SECRET;
    if (!authSecret || authSecret.length < 32) return NextResponse.json({ error: "A cifragem de tarefas não está configurada." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const context = getCloudflareContext();
    const env = context.env as unknown as { ALEX_DB?: Parameters<typeof createD1DevelopmentTaskStore>[0] };
    if (!env.ALEX_DB) return NextResponse.json({ error: "O agente de desenvolvimento só funciona no Worker Cloudflare com D1 ativo." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const existing = await createD1DevelopmentTaskStore(env.ALEX_DB, authSecret).load(taskId, session.sub);
    if (!existing) return NextResponse.json({ error: "Tarefa não encontrada ou expirada para esta sessão." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    const state = existing.state;
    return NextResponse.json({
      taskId: state.taskId, status: state.status, step: state.step, result: state.result || null,
      pendingApproval: state.pendingApproval || null, messages: state.messages.slice(-12), branch: BRANCH,
      capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"]
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno.";
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const session = await getGoogleSessionOrPersistent(request).catch(() => null);
  if (!session) return NextResponse.json({ error: "Inicia sessão Google no ALEX para confirmar a identidade do proprietário." }, { status: 401, headers: { "Cache-Control": "no-store" } });

  const limited = await enforceDistributedRateLimit(request, "development-agent", 5, 60_000);
  if (limited) return limited;

  try {
    const body = await readBoundedJson(request, 12_000) as { taskId?: unknown; prompt?: unknown; resume?: unknown };
    if (!validateTaskId(body?.taskId) || typeof body?.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 8_000) {
      return NextResponse.json({ error: "Indica taskId (16–64 caracteres) e prompt (máximo 8.000 caracteres)." }, { status: 400 });
    }
    const authSecret = process.env.AUTH_SECRET;
    if (!authSecret || authSecret.length < 32) return NextResponse.json({ error: "A cifragem de tarefas não está configurada." }, { status: 503 });

    const context = getCloudflareContext();
    const env = context.env as unknown as {
      AI?: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
      ALEX_DB?: Parameters<typeof createD1DevelopmentTaskStore>[0];
    };
    if (!env.ALEX_DB) return NextResponse.json({ error: "O agente de desenvolvimento só funciona no Worker Cloudflare com D1 ativo." }, { status: 503 });
    const model = createCloudflareDevelopmentModel({ binding: env.AI, model: "@cf/zai-org/glm-4.7-flash" });
    const store = createD1DevelopmentTaskStore(env.ALEX_DB, authSecret);
    const existing = await store.load(body.taskId, session.sub);
    if (existing && existing.state.status !== "running" && body.resume !== true) {
      return NextResponse.json({
        taskId: existing.state.taskId,
        status: existing.state.status,
        step: existing.state.step,
        result: existing.state.result || null,
        pendingApproval: existing.state.pendingApproval || null,
        messages: existing.state.messages.slice(-12),
        branch: BRANCH,
        capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"],
      }, { headers: { "Cache-Control": "no-store" } });
    }
    const task = await runDevelopmentAgent({
      ownerId: session.sub,
      taskId: body.taskId,
      prompt: body.prompt.trim(),
      model,
      tools: createDevelopmentRepoTools(),
      store,
      signal: request.signal,
    });
    return NextResponse.json({
      taskId: task.taskId,
      status: task.status,
      step: task.step,
      result: task.result || null,
      pendingApproval: task.pendingApproval || null,
      messages: task.messages.slice(-12),
      branch: BRANCH,
      capabilities: ["repo.read_file", "repo.list_files", "repo.read_pull_request_checks", "repo.create_draft_pull_request"],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno.";
    const status = message.includes("excede o tamanho permitido") ? 413
      : message.includes("concurrently") ? 409
      : message.includes("not configured") || message.includes("não está configurada") ? 503
      : 502;
    return NextResponse.json({ error: message.slice(0, 400) }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
