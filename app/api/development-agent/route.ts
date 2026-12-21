import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { createD1DevelopmentTaskStore } from "@/lib/development-task-store";
import { createCloudflareDevelopmentModel } from "@/lib/development-agent-cloudflare";
import { runDevelopmentAgent, type DevelopmentTool } from "@/lib/development-agent";
import { createEvolutionPullRequest } from "@/lib/github-app-evolution";
import { validateEvolutionPatch, type PatchFile } from "@/lib/autoevolution-executor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REPOSITORY = "LFSP2050/Alex--Assistente";
const BRANCH = "cloudflare/metricool-port";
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

async function readEvolutionPullRequestValidation(branch: string) {
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const query = new URLSearchParams({ state: "open", head: "LFSP2050:" + branch, base: BRANCH, per_page: "10" });
  const prsResponse = await fetch(API + "/repos/" + REPOSITORY + "/pulls?" + query, { headers, cache: "no-store" });
  if (!prsResponse.ok) throw new Error("GitHub pull request lookup failed with HTTP " + prsResponse.status + ".");
  const prs = await prsResponse.json() as Array<{ number?: number; html_url?: string; head?: { sha?: string }; draft?: boolean }>;
  const pr = Array.isArray(prs) ? prs.find(item => Number.isSafeInteger(item.number) && typeof item.head?.sha === "string") : undefined;
  if (!pr || !pr.number || !pr.head?.sha) return { found: false, branch, base: BRANCH };
  const checksResponse = await fetch(API + "/repos/" + REPOSITORY + "/commits/" + encodeURIComponent(pr.head.sha) + "/check-runs", { headers, cache: "no-store" });
  if (!checksResponse.ok) throw new Error("GitHub check-run lookup failed with HTTP " + checksResponse.status + ".");
  const checks = await checksResponse.json() as { total_count?: number; check_runs?: Array<{ name?: string; status?: string; conclusion?: string; html_url?: string; check_suite?: { id?: number } }> };
  const workflowResponse = await fetch(API + "/repos/" + REPOSITORY + "/actions/runs?head_sha=" + encodeURIComponent(pr.head.sha) + "&per_page=20", { headers, cache: "no-store" });
  let workflowRuns: Array<Record<string, unknown>> = [];
  let actionsReadAvailable = workflowResponse.ok;
  if (workflowResponse.ok) {
    const workflowData = await workflowResponse.json() as { workflow_runs?: Array<{ id?: number; name?: string; status?: string; conclusion?: string; html_url?: string }> };
    for (const run of (Array.isArray(workflowData.workflow_runs) ? workflowData.workflow_runs : []).slice(0, 10)) {
      if (!Number.isSafeInteger(run.id)) continue;
      const jobsResponse = await fetch(API + "/repos/" + REPOSITORY + "/actions/runs/" + run.id + "/jobs?per_page=100", { headers, cache: "no-store" });
      if (!jobsResponse.ok) { actionsReadAvailable = false; continue; }
      const jobsData = await jobsResponse.json() as { jobs?: Array<{ name?: string; status?: string; conclusion?: string; html_url?: string; steps?: Array<{ name?: string; status?: string; conclusion?: string; number?: number }> }> };
      workflowRuns.push({
        name: run.name || "workflow", status: run.status || "unknown",
        conclusion: run.conclusion || null, url: run.html_url || null,
        jobs: (Array.isArray(jobsData.jobs) ? jobsData.jobs : []).map(job => ({
          name: job.name || "job", status: job.status || "unknown",
          conclusion: job.conclusion || null, url: job.html_url || null,
          steps: (Array.isArray(job.steps) ? job.steps : []).map(step => ({
            number: step.number, name: step.name || "step",
            status: step.status || "unknown", conclusion: step.conclusion || null
          }))
        }))
      });
    }
  }
  return {
    found: true, number: pr.number, url: pr.html_url || null, branch, base: BRANCH,
    draft: Boolean(pr.draft), headSha: pr.head.sha,
    totalChecks: Number(checks.total_count || 0),
    checks: (Array.isArray(checks.check_runs) ? checks.check_runs : []).map(check => ({
      name: check.name || "unnamed", status: check.status || "unknown",
      conclusion: check.conclusion || null, suiteId: check.check_suite?.id || null, url: check.html_url || null
    })),
    actionsReadAvailable, workflowRuns
  };
}

function repoTools(): DevelopmentTool[] {
  return [
    {
      name: "repo.read_file",
      access: "read",
      description: "Read one text file from the fixed ALEX development branch. Only app, lib, tests, docs and migrations paths are allowed.",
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
      async execute(input, context) {
        const path = String(input.path).split("/").map(encodeURIComponent).join("/");
        const url = API + "/repos/" + REPOSITORY + "/contents/" + path + "?ref=" + encodeURIComponent(BRANCH);
        const response = await fetch(url, {
          headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
          cache: "no-store",
          signal: context.signal
        });
        if (response.status === 404) return { error: "File not found on the configured development branch." };
        if (!response.ok) throw new Error("GitHub read failed with HTTP " + response.status + ".");
        const file = await response.json() as { type?: string; encoding?: string; size?: number; content?: string; path?: string };
        if (file.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string" ||
            typeof file.size !== "number" || file.size > MAX_FILE_BYTES) {
          return { error: "File is not a supported text file or exceeds the 48 KB limit." };
        }
        const decoded = atob(file.content.replace(/\s/g, ""));
        const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return { path: file.path, branch: BRANCH, content: text };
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
      async execute(_input, context) {
        const response = await fetch(API + "/repos/" + REPOSITORY + "/git/trees/" + BRANCH + "?recursive=1", {
          headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
          cache: "no-store",
          signal: context.signal
        });
        if (!response.ok) throw new Error("GitHub tree read failed with HTTP " + response.status + ".");
        const tree = await response.json() as { truncated?: boolean; tree?: Array<{ path?: string; type?: string }> };
        const files = (Array.isArray(tree.tree) ? tree.tree : [])
          .filter(item => item.type === "blob" && typeof item.path === "string" && validateRepoPath(item.path))
          .slice(0, 100)
          .map(item => item.path);
        return { branch: BRANCH, files, truncated: Boolean(tree.truncated) || files.length === 100 };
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
        return readEvolutionPullRequestValidation(branch);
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
        const pr = await createEvolutionPullRequest(context.taskId, branch, input.files as PatchFile[]);
        return { pullRequest: pr.url, number: pr.number, branch, base: BRANCH, draft: true, merged: false, deployed: false };
      }
    }
  ];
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
