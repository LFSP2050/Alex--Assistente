import { createHash } from "node:crypto";
import { put } from "@vercel/blob";

export const FIRECRAWL_SEARCH_CREDIT_RESERVE = 2;
export const FIRECRAWL_TASK_CREDIT_LIMIT = 25;

function environmentScope() {
  const environment = process.env.VERCEL_ENV;
  if (environment !== "preview" && environment !== "production") {
    throw new Error("O orçamento Firecrawl só pode ser reservado em Preview ou Produção.");
  }
  return environment;
}

/**
 * Each task is one search request (max 10 results = 2 credits).
 * A stable owner-scoped idempotency key gives the reservation a deterministic
 * immutable pathname. Replays collide with the create-only write and fail
 * closed before a second upstream Firecrawl request can run.
 */
export async function reserveFirecrawlSearchWithStore(
  owner: string,
  idempotencyKey: string,
  createOnly: (path: string, value: string) => Promise<void>,
): Promise<{ reserved: true; reservedCredits: 2; taskLimit: 25 }> {
  if (!owner || owner.length > 512) throw new Error("Proprietário inválido para a reserva Firecrawl.");
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    throw new Error("Chave de idempotência Firecrawl inválida.");
  }
  const scope = environmentScope();
  const ownerHash = createHash("sha256").update(owner).digest("hex");
  const taskHash = createHash("sha256").update(idempotencyKey).digest("hex");
  const path = "alex/private/firecrawl/search-reservations/" + scope + "/" + ownerHash + "/" + taskHash + ".json";
  await createOnly(path, JSON.stringify({
    ownerHash,
    taskHash,
    reservedCredits: FIRECRAWL_SEARCH_CREDIT_RESERVE,
    taskCreditLimit: FIRECRAWL_TASK_CREDIT_LIMIT,
    createdAt: new Date().toISOString(),
  }));
  return { reserved: true, reservedCredits: FIRECRAWL_SEARCH_CREDIT_RESERVE, taskLimit: FIRECRAWL_TASK_CREDIT_LIMIT };
}

export async function reserveFirecrawlSearch(owner: string, idempotencyKey: string) {
  return reserveFirecrawlSearchWithStore(owner, idempotencyKey, async (path, value) => {
    await put(path, value, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });
  });
}
