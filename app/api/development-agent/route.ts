import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { createD1DevelopmentTaskStore } from "@/lib/development-task-store";
import { createCloudflareDevelopmentModel } from "@/lib/development-agent-cloudflare";
import { runDevelopmentAgent, type DevelopmentTool } from "@/lib/development-agent";
import { createEvolutionPullRequest, getEvolutionPullRequestValidation, listEvolutionFiles, readEvolutionFile } from "@/lib/github-app-evolution";
import { validateEvolutionPatch, type PatchFile } from "@/lib/autoevolution-executor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REPOSITORY = "LFSP2050/Alex--Assistente";
const BRANCH = "cloudflare/metricool-port";
const WRITE_BASE = BRANCH;
const API = "https://api.github.com";
const MAX_FILE_BYTES = 48_000;
const ALLOWED_ROOTS = new Set(["app", "lib", "tests", "docs", "migrations"]);

function validateTaskId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(value);
}
function validateRepoPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 240 ||
      value.startsWith("/") || value.includes("\\") || value.includes("..") ||
      value.includes("%") || value.includes(":") || value.includes("\0")) return false;
  const parts = value.split("/");
  return parts.length >= 2 && ALLOWED_ROOTS.has(parts[0]) &&
    parts.every(part => /^[A-Za-z0-9._-]+$/.test(part)) &&
    !parts.some(part => part.startsWith(".") || part.toLowerCase().includes("secret") || part.toLowerCase().includes("credential"));
}
function repoTools(): DevelopmentTool[] {
  return [
    {
      name: "repo.read_file",
      access: "read",
      description: "Read one text file from the fixed isolated ALEX development branch. Only app, lib, tests, docs and migrations paths are allowed.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { path: { type: "string", minLength: 1, maxLength: 240 } },
        required: ["path"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Expected an object." };
        const value = input as Record<string, unknown>;
        if (Object.keys(value).length !== 1 || !validateRepoPath(value.path)) return { ok: false, reason: "Path outside the permitted repository roots." };
        return { ok: true, value: { path: value.path } };
      },
      async execute(input, _context) {
        try { return await readEvolutionFile(String(input.path), BRANCH); }
        catch (error) {
          if (error instanceof Error && error.message.includes("GitHub API 404:")) return { error: "File not found on the configured development branch." };
          throw error;
        }
      }
    },
    {
      name: "repo.list_files",
      access: "read",
      description: "List up to 100 tracked files in the fixed ALEX development branch, limited to app, lib, tests, docs and migrations.",
      inputSchema: { type: "object", additionalProperties: false, properties: {}, required: [] },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length) return { ok: false, reason: "This tool takes no arguments." };
        return { ok: true, value: {} };
      },
      async execute(_input, _context) {
        return listEvolutionFiles(BRANCH);
      }
    },
    {
      name: "repo.read_pull_request_checks",
      access: "read",
      description: "Read check conclusions, GitHub Actions workflow runs, job statuses and individual step results for this task's own isolated Draft pull request. If Actions read permission is unavailable, report that limitation; never infer missing logs or tests.",
      inputSchema: { type: "object", additionalProperties: false, properties: {}, required: [] },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length) return { ok: false, reason: "This tool takes no arguments." };
        return { ok: true, value: {} };
      },
      async execute(_input, context) {
        const branch = "alex/evolution/" + context.taskId;
        return getEvolutionPullRequestValidation(branch, WRITE_BASE);
      }
    },
    {
      name: "repo.create_draft_pull_request",
      access: "isolated_write",
      description: "Apply one bounded batch of source changes to a new isolated branch and open a Draft pull request against the current development-agent branch. Never merges or deploys.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          files: {
            type: "array", minItems: 1, maxItems: 20,
            items: {
              type: "object", additionalProperties: false,
              properties: {
                path: { type: "string", minLength: 1, maxLength: 180 },
                operation: { type: "string", enum: ["add", "update"] },
                content: { type: "string", maxLength: 65536 }
              },
              required: ["path", "operation", "content"]
            }
          }
        },
        required: ["files"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Expected a patch object." };
        const value = input as Record<string, unknown>;
        if (Object.keys(value).length !== 1 || !Array.isArray(value.files)) return { ok: false, reason: "Expected only a files array." };
        const files = value.files as PatchFile[];
        if (files.some(file => !file || typeof file !== "object" || Array.isArray(file) ||
            Object.keys(file).sort().join(",") !== "content,operation,path")) {
          return { ok: false, reason: "Each patch file must contain only path, operation and content." };
        }
        const validation = validateEvolutionPatch(files);
        if (!validation.valid) return { ok: false, reason: validation.reason };
        return { ok: true, value: { files } };
      },
      async execute(input, context) {
        if (!/^[A-Za-z0-9_-]{20,40}$/.test(context.taskId)) throw new Error("Task ID cannot be used as an isolated branch identity.");
        const branch = "alex/evolution/" + context.taskId;
        const pr = await createEvolutionPullRequest(context.taskId, branch, input.files as PatchFile[], WRITE_BASE);
        return { pullRequest: pr.url, number: pr.number, branch, base: WRITE_BASE, draft: true, merged: false, deployed: false };
      }
    }
  ];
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
      tools: repoTools(),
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
