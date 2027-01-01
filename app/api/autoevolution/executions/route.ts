import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, seal, unseal } from "@/lib/google-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { validateEvolutionPatch, type PatchFile } from "@/lib/autoevolution-executor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY = 300_000;

type ExecutionRequest = {
  id: string; proposalId: string; status: "queued"; createdAt: string; branch: string;
  patch: PatchFile[]; validation: { fileCount: number; totalBytes: number };
  execution: "not_started"; policy: "isolated_branch_only";
};
function ownerPrefix(owner: string) { return "autoevolution:execution:" + createHash("sha256").update(owner).digest("hex") + ":"; }
function proposalPrefix(owner: string) { return "autoevolution:proposal:" + createHash("sha256").update(owner).digest("hex") + ":"; }
function respondError(message: string, status: number) { return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } }); }
async function ownerId(request: NextRequest) { try { return (await getGoogleSessionOrPersistent(request))?.sub || null; } catch { return null; } }
function publicJob(job: ExecutionRequest) {
  return { id: job.id, proposalId: job.proposalId, status: job.status, branch: job.branch, createdAt: job.createdAt, validation: job.validation, execution: job.execution, policy: job.policy };
}

/** Stores a validated candidate patch. It does not write to GitHub or execute code. */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "autoevolution-execution-create", 3, 60_000);
  if (limited) return limited;
  const owner = await ownerId(request);
  if (!owner) return respondError("É necessária a sessão autenticada do proprietário.", 401);
  const store = getD1PrivateStore();
  if (!store) return respondError("O executor só está disponível no Worker Cloudflare.", 503);

  try {
    const idempotencyKey = request.headers.get("idempotency-key") || "";
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) return respondError("Envia um cabeçalho Idempotency-Key único (16–128 caracteres).", 400);
    const body = await readBoundedJson(request, MAX_BODY) as { proposalId?: unknown; patch?: unknown };
    if (typeof body?.proposalId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(body.proposalId)) return respondError("Identificador de proposta inválido.", 400);
    const validation = validateEvolutionPatch(body.patch);
    if (!validation.valid) return respondError(validation.reason, 400);

    const id = createHash("sha256").update(owner + "\0" + idempotencyKey).digest("base64url").slice(0, 32);
    const key = ownerPrefix(owner) + id;
    const existing = await store.read(key);
    if (existing) {
      const envelope = JSON.parse(existing.value) as { sealed?: string };
      const prior = typeof envelope.sealed === "string" ? unseal<ExecutionRequest>(envelope.sealed) : null;
      if (!prior || prior.proposalId !== body.proposalId) return respondError("A chave de idempotência já foi usada noutro pedido.", 409);
      return NextResponse.json({ queued: true, execution: publicJob(prior), idempotentReplay: true }, { headers: { "Cache-Control": "no-store" } });
    }

    const proposalRecords = await store.listPrefix(proposalPrefix(owner), 50, undefined, true);
    let proposalRecord: typeof proposalRecords[number] | null = null;
    type ProposalRecord = { id?: string; status?: string; execution?: string; executionId?: string };
    let proposal: ProposalRecord | null = null;
    for (const record of proposalRecords) {
      try {
        const envelope = JSON.parse(record.value) as { sealed?: string };
        const candidate: ProposalRecord | null = typeof envelope.sealed === "string" ? unseal<ProposalRecord>(envelope.sealed) : null;
        if (candidate?.id === body.proposalId) { proposalRecord = record; proposal = candidate; break; }
      } catch { /* malformed records are ignored */ }
    }
    if (!proposalRecord || !proposal || proposal.status !== "proposed" || proposal.execution !== "not_started") {
      return respondError("Proposta não encontrada, já processada ou não pertence ao proprietário.", 404);
    }

    const createdAt = new Date().toISOString();
    const execution: ExecutionRequest = {
      id, proposalId: body.proposalId, status: "queued", createdAt, branch: "alex/evolution/" + id,
      patch: body.patch as PatchFile[], validation: { fileCount: validation.fileCount, totalBytes: validation.totalBytes },
      execution: "not_started", policy: "isolated_branch_only",
    };
    const created = await store.createOnly(key, JSON.stringify({ sealed: seal(execution) }));
    if (!created) {
      const replay = await store.read(key);
      if (replay) {
        const prior = unseal<ExecutionRequest>((JSON.parse(replay.value) as { sealed: string }).sealed);
        if (prior?.proposalId === body.proposalId) return NextResponse.json({ queued: true, execution: publicJob(prior), idempotentReplay: true }, { headers: { "Cache-Control": "no-store" } });
      }
      return respondError("Não foi possível reservar a execução.", 409);
    }

    const claimed = await store.compareAndSwap(proposalRecord.key, proposalRecord.version, JSON.stringify({
      sealed: seal({ ...proposal, execution: "queued", executionId: id }),
    }));
    if (!claimed) {
      await store.delete(key).catch(() => false);
      return respondError("A proposta já foi reclamada por outra execução. Repete com uma nova proposta.", 409);
    }
    const readback = await store.read(key);
    if (!readback) return respondError("Não foi possível verificar a execução guardada.", 503);
    return NextResponse.json({
      queued: true, execution: publicJob(execution),
      message: "Pedido validado e colocado em fila. Ainda não foi criada uma branch, aplicado código ou executado qualquer teste.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return respondError("Não foi possível registar a execução em segurança.", 503);
  }
}

/** Lists the authenticated owner's execution requests without exposing patch content. */
export async function GET(request: NextRequest) {
  const limited = await enforceDistributedRateLimit(request, "autoevolution-execution-list", 10, 60_000);
  if (limited) return limited;
  const owner = await ownerId(request);
  if (!owner) return respondError("É necessária a sessão autenticada do proprietário.", 401);
  const store = getD1PrivateStore();
  if (!store) return respondError("O executor só está disponível no Worker Cloudflare.", 503);
  try {
    const records = await store.listPrefix(ownerPrefix(owner), 50, undefined, true);
    const executions = records.flatMap(record => {
      try {
        const envelope = JSON.parse(record.value) as { sealed?: string };
        const job = typeof envelope.sealed === "string" ? unseal<ExecutionRequest>(envelope.sealed) : null;
        return job && job.execution === "not_started" && job.policy === "isolated_branch_only" ? [publicJob(job)] : [];
      } catch { return []; }
    });
    return NextResponse.json({ executions, count: executions.length }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return respondError("Não foi possível consultar a fila de execuções.", 503);
  }
}
