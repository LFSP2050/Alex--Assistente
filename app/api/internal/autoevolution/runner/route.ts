import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, readBoundedJson } from "@/lib/api-security";
import { getPersistentGoogleSession, isAllowedOwnerEmail, unseal, seal } from "@/lib/google-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { verifyGitHubActionsOidc } from "@/lib/github-oidc";
import { canTransitionEvolutionJob, type EvolutionJobStatus, type PatchFile } from "@/lib/autoevolution-executor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REPOSITORY = "LFSP2050/Alex--Assistente";
const REF = "refs/heads/cloudflare/metricool-port";
const WORKFLOW_REF = REPOSITORY + "/.github/workflows/alex-evolution-runner.yml@" + REF;
const AUDIENCE = "alex-autoevolution-runner";
const MAX_BODY = 4_096;

type ExecutionRequest = {
  id: string;
  proposalId: string;
  status: EvolutionJobStatus;
  createdAt: string;
  branch: string;
  patch: PatchFile[];
  validation: { fileCount: number; totalBytes: number };
  execution: "not_started" | "claimed" | "tests_passed" | "failed";
  policy: "isolated_branch_only";
  claimedAt?: string;
  patchSha256?: string;
  runnerRunId?: string;
  completedAt?: string;
  failureCode?: string;
};

function ownerPrefix(owner: string) {
  return "autoevolution:execution:" + createHash("sha256").update(owner).digest("hex") + ":";
}
function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
function publicJob(job: ExecutionRequest) {
  return {
    id: job.id, proposalId: job.proposalId, status: job.status, branch: job.branch,
    createdAt: job.createdAt, validation: job.validation, execution: job.execution,
    policy: job.policy, claimedAt: job.claimedAt, patchSha256: job.patchSha256,
  };
}

async function authenticateRunner(request: NextRequest) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(authorization);
  if (!match) throw new Error("unauthorized");
  const claims = await verifyGitHubActionsOidc(match[1], {
    audience: AUDIENCE,
    repository: REPOSITORY,
    ref: REF,
    workflowRef: WORKFLOW_REF,
    allowedEvents: ["workflow_dispatch"],
  });
  const session = await getPersistentGoogleSession();
  if (!session || !isAllowedOwnerEmail(session.email) || typeof session.sub !== "string" || !session.sub) {
    throw new Error("owner_session_unavailable");
  }
  return { claims, owner: session.sub };
}

/**
 * Private GitHub Actions bridge. OIDC authenticates one exact workflow on one
 * isolated branch. The owner is resolved from the encrypted D1 session; no
 * browser cookie or client-supplied owner identifier is accepted.
 *
 * This endpoint only claims a queued patch and records its test result. It
 * cannot deploy, merge, publish, change secrets, or touch production.
 */
export async function POST(request: NextRequest) {
  const store = getD1PrivateStore();
  if (!store) return jsonError("Runner indisponível fora do Worker Cloudflare.", 503);
  const limited = await enforceDistributedRateLimit(request, "autoevolution-runner-oidc", 6, 60_000);
  if (limited) return limited;

  let auth: Awaited<ReturnType<typeof authenticateRunner>>;
  try {
    auth = await authenticateRunner(request);
  } catch {
    return jsonError("Identidade do runner ou sessão persistente do proprietário inválida.", 401);
  }

  let body: { action?: unknown; executionId?: unknown; outcome?: unknown; patchSha256?: unknown; runId?: unknown };
  try {
    body = await readBoundedJson(request, MAX_BODY) as typeof body;
  } catch {
    return jsonError("Corpo JSON inválido ou demasiado grande.", 400);
  }
  if (!body || (body.action !== "claim" && body.action !== "result")) {
    return jsonError("Ação do runner inválida.", 400);
  }

  const prefix = ownerPrefix(auth.owner);
  if (body.action === "claim") {
    if (request.method !== "POST") return jsonError("Método não permitido.", 405);
    try {
      const records = await store.listPrefix(prefix, 50, undefined, false);
      for (const record of records) {
        let job: ExecutionRequest | null = null;
        try {
          const envelope = JSON.parse(record.value) as { sealed?: string };
          job = typeof envelope.sealed === "string" ? unseal<ExecutionRequest>(envelope.sealed) : null;
        } catch { continue; }
        if (!job || job.status !== "queued" || job.execution !== "not_started" || job.policy !== "isolated_branch_only") continue;
        const patchSha256 = createHash("sha256").update(JSON.stringify(job.patch)).digest("hex");
        const claimed: ExecutionRequest = {
          ...job, status: "validating", execution: "claimed",
          claimedAt: new Date().toISOString(), patchSha256,
          runnerRunId: typeof auth.claims.jti === "string" ? auth.claims.jti : undefined,
        };
        const updated = await store.compareAndSwap(record.key, record.version, JSON.stringify({ sealed: seal(claimed) }));
        if (!updated) continue;
        return NextResponse.json({
          claimed: true,
          execution: publicJob(claimed),
          patch: claimed.patch,
        }, { headers: { "Cache-Control": "no-store" } });
      }
      return NextResponse.json({ claimed: false, message: "Não existem execuções pendentes." }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return jsonError("Não foi possível reclamar a fila em segurança.", 503);
    }
  }

  if (typeof body.executionId !== "string" || !/^[A-Za-z0-9_-]{20,40}$/.test(body.executionId) ||
      typeof body.patchSha256 !== "string" || !/^[a-f0-9]{64}$/.test(body.patchSha256) ||
      (body.outcome !== "tests_passed" && body.outcome !== "failed") ||
      (body.runId !== undefined && (typeof body.runId !== "string" || !/^[0-9]{1,24}$/.test(body.runId)))) {
    return jsonError("Resultado do runner inválido.", 400);
  }

  try {
    const key = prefix + body.executionId;
    const record = await store.read(key);
    if (!record) return jsonError("Execução não encontrada.", 404);
    const envelope = JSON.parse(record.value) as { sealed?: string };
    const job = typeof envelope.sealed === "string" ? unseal<ExecutionRequest>(envelope.sealed) : null;
    if (!job || job.id !== body.executionId || job.status !== "validating" ||
        job.execution !== "claimed" || job.patchSha256 !== body.patchSha256) {
      return jsonError("Execução não está reclamada ou o digest não corresponde.", 409);
    }
    const nextStatus: EvolutionJobStatus = body.outcome;
    if (!canTransitionEvolutionJob(job.status, nextStatus)) return jsonError("Transição de estado não permitida.", 409);
    const updatedJob: ExecutionRequest = {
      ...job,
      status: nextStatus,
      execution: body.outcome === "tests_passed" ? "tests_passed" : "failed",
      completedAt: new Date().toISOString(),
      ...(body.runId ? { runnerRunId: body.runId } : {}),
      ...(body.outcome === "failed" ? { failureCode: "runner_validation_failed" } : {}),
    };
    const saved = await store.compareAndSwap(key, record.version, JSON.stringify({ sealed: seal(updatedJob) }));
    if (!saved) return jsonError("A execução foi atualizada em simultâneo; volta a consultar o estado.", 409);
    return NextResponse.json({ updated: true, execution: publicJob(updatedJob) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError("Não foi possível registar o resultado do runner.", 503);
  }
}
