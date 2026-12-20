import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, seal, unseal } from "@/lib/google-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";
import { validateEvolutionPatch, type PatchFile } from "@/lib/autoevolution-executor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY = 300_000;

type ExecutionRequest = {
  id: string;
  proposalId: string;
  status: "queued";
  createdAt: string;
  branch: string;
  patch: PatchFile[];
  validation: { fileCount: number; totalBytes: number };
  execution: "not_started";
  policy: "isolated_branch_only";
};

function prefix(owner: string) {
  return "autoevolution:execution:" + createHash("sha256").update(owner).digest("hex") + ":";
}
function respondError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
async function ownerId(request: NextRequest) {
  try { return (await getGoogleSessionOrPersistent(request))?.sub || null; } catch { return null; }
}

/** Stores a validated candidate patch as a queued execution request. No code is written to GitHub or run by this endpoint. */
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
    const body = await readBoundedJson(request, MAX_BODY) as { proposalId?: unknown; patch?: unknown };
    if (typeof body?.proposalId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(body.proposalId)) return respondError("Identificador de proposta inválido.", 400);
    const validation = validateEvolutionPatch(body.patch);
    if (!validation.valid) return respondError(validation.reason, 400);

    const proposalRecords = await store.listPrefix("autoevolution:proposal:" + createHash("sha256").update(owner).digest("hex") + ":", 50, undefined, true);
    let proposalFound = false;
    for (const record of proposalRecords) {
      try {
        const envelope = JSON.parse(record.value) as { sealed?: string };
        const proposal = typeof envelope.sealed === "string" ? unseal<{ id?: string; status?: string; execution?: string }>(envelope.sealed) : null;
        if (proposal?.id === body.proposalId && proposal.status === "proposed" && proposal.execution === "not_started") { proposalFound = true; break; }
      } catch { /* malformed records are ignored */ }
    }
    if (!proposalFound) return respondError("Proposta não encontrada, já processada ou não pertence ao proprietário.", 404);

    const id = randomBytes(18).toString("base64url");
    const createdAt = new Date().toISOString();
    const execution: ExecutionRequest = {
      id, proposalId: body.proposalId, status: "queued", createdAt,
      branch: "alex/evolution/" + id,
      patch: body.patch as PatchFile[],
      validation: { fileCount: validation.fileCount, totalBytes: validation.totalBytes },
      execution: "not_started",
      policy: "isolated_branch_only",
    };
    const key = prefix(owner) + createdAt + ":" + id;
    const created = await store.createOnly(key, JSON.stringify({ sealed: seal(execution) }));
    if (!created) return respondError("Não foi possível reservar a execução.", 503);
    const readback = await store.read(key);
    if (!readback) return respondError("Não foi possível verificar a execução guardada.", 503);
    return NextResponse.json({
      queued: true,
      execution: { id, proposalId: body.proposalId, status: "queued", branch: execution.branch, validation: execution.validation, execution: "not_started", policy: execution.policy },
      message: "Pedido validado e colocado em fila. Ainda não foi criada uma branch, aplicado código ou executado qualquer teste.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return respondError("Não foi possível registar a execução em segurança.", 503);
  }
}

/** Lists the authenticated owner's queued execution requests without exposing patch content. */
export async function GET(request: NextRequest) {
  const limited = await enforceDistributedRateLimit(request, "autoevolution-execution-list", 10, 60_000);
  if (limited) return limited;
  const owner = await ownerId(request);
  if (!owner) return respondError("É necessária a sessão autenticada do proprietário.", 401);
  const store = getD1PrivateStore();
  if (!store) return respondError("O executor só está disponível no Worker Cloudflare.", 503);
  try {
    const records = await store.listPrefix(prefix(owner), 50, undefined, true);
    const executions = records.flatMap(record => {
      try {
        const envelope = JSON.parse(record.value) as { sealed?: string };
        const job = typeof envelope.sealed === "string" ? unseal<ExecutionRequest>(envelope.sealed) : null;
        if (!job || job.execution !== "not_started" || job.policy !== "isolated_branch_only") return [];
        return [{ id: job.id, proposalId: job.proposalId, status: job.status, branch: job.branch, createdAt: job.createdAt, validation: job.validation }];
      } catch { return []; }
    });
    return NextResponse.json({ executions, count: executions.length }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return respondError("Não foi possível consultar a fila de execuções.", 503);
  }
}
