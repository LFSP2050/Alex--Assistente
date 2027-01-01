import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSessionOrPersistent, seal, unseal } from "@/lib/google-auth";
import { getD1PrivateStore } from "@/lib/d1-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Proposal = {
  id: string;
  goal: string;
  status: "proposed";
  execution: "not_started";
  createdAt: string;
  policy: "read_only";
};

const MAX_GOAL = 1200;
const SECRET_PATTERN = /(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|palavra[- ]?passe)\s*[:=])/i;

function ownerPrefix(owner: string) {
  const hash = createHash("sha256").update(owner).digest("hex");
  return "autoevolution:proposal:" + hash + ":";
}

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function authenticatedOwner(request: NextRequest) {
  try {
    const session = await getGoogleSessionOrPersistent(request);
    return session?.sub || null;
  } catch {
    return null;
  }
}

/** Creates an encrypted, owner-scoped proposal. This endpoint never executes code or actions. */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "autoevolution-proposal-write", 5, 60_000);
  if (limited) return limited;

  const owner = await authenticatedOwner(request);
  if (!owner) return error("Liga a conta Google do proprietário para criar propostas de autoevolução.", 401);

  const store = getD1PrivateStore();
  if (!store) return error("O registo persistente de propostas só está disponível no Worker Cloudflare.", 503);

  try {
    const body = await readBoundedJson(request, 4_000) as { goal?: unknown };
    const goal = typeof body?.goal === "string" ? body.goal.trim() : "";
    if (!goal || goal.length > MAX_GOAL) return error("A proposta deve conter um objetivo até 1.200 caracteres.", 400);
    if (SECRET_PATTERN.test(goal)) return error("Remove credenciais e segredos antes de guardar a proposta.", 400);

    const createdAt = new Date().toISOString();
    const id = randomBytes(18).toString("base64url");
    const proposal: Proposal = { id, goal, status: "proposed", execution: "not_started", createdAt, policy: "read_only" };
    const key = ownerPrefix(owner) + createdAt + ":" + id;
    const created = await store.createOnly(key, JSON.stringify({ sealed: seal(proposal) }));
    if (!created) return error("Não foi possível reservar um identificador único para a proposta.", 503);

    const verified = await store.read(key);
    if (!verified) return error("A gravação da proposta não pôde ser verificada.", 503);
    return NextResponse.json({ saved: true, proposal }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error("Não foi possível guardar a proposta em segurança.", 503);
  }
}

/** Lists only the authenticated owner's encrypted proposals; never executes them. */
export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "autoevolution-proposal-read", 20, 60_000);
  if (limited) return limited;

  const owner = await authenticatedOwner(request);
  if (!owner) return error("Liga a conta Google do proprietário para consultar propostas.", 401);
  const store = getD1PrivateStore();
  if (!store) return error("O registo persistente de propostas só está disponível no Worker Cloudflare.", 503);

  try {
    const records = await store.listPrefix(ownerPrefix(owner), 50, undefined, true);
    const proposals = records.flatMap(record => {
      try {
        const envelope = JSON.parse(record.value) as { sealed?: string };
        if (typeof envelope?.sealed !== "string") return [];
        const proposal = unseal<Proposal>(envelope.sealed);
        if (!proposal || proposal.status !== "proposed" || proposal.execution !== "not_started" ||
            proposal.policy !== "read_only" || typeof proposal.goal !== "string" ||
            typeof proposal.id !== "string" || typeof proposal.createdAt !== "string") return [];
        return [proposal];
      } catch {
        return [];
      }
    });
    return NextResponse.json({ proposals, count: proposals.length }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error("Não foi possível consultar as propostas.", 503);
  }
}
