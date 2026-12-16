import { createHash, randomUUID } from "node:crypto";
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
 * A Firecrawl task is deliberately one search request. The API search cost is
 * 2 credits per 10 results; this implementation fixes the result limit at 10,
 * so one task can consume at most 2 credits (well below the 25-credit ceiling).
 *
 * The reservation is a private, create-only Blob object written before the
 * upstream call. A storage error blocks the search. No mutable counter or
 * eventually-consistent read/modify/write is used as an aggregate budget.
 */
export async function reserveFirecrawlSearchWithStore(
  owner: string,
  createOnly: (path: string, value: string) => Promise<void>,
): Promise<{ reserved: true; reservedCredits: 2; taskLimit: 25 }> {
  if (!owner || owner.length > 512) throw new Error("Proprietário inválido para a reserva Firecrawl.");
  const scope = environmentScope();
  const ownerHash = createHash("sha256").update(owner).digest("hex");
  const taskId = randomUUID();
  const path = "alex/private/firecrawl/search-reservations/" + scope + "/" + ownerHash + "/" + taskId + ".json";
  await createOnly(path, JSON.stringify({
    taskId,
    ownerHash,
    reservedCredits: FIRECRAWL_SEARCH_CREDIT_RESERVE,
    taskCreditLimit: FIRECRAWL_TASK_CREDIT_LIMIT,
    createdAt: new Date().toISOString(),
  }));
  return { reserved: true, reservedCredits: FIRECRAWL_SEARCH_CREDIT_RESERVE, taskLimit: FIRECRAWL_TASK_CREDIT_LIMIT };
}

export async function reserveFirecrawlSearch(owner: string) {
  return reserveFirecrawlSearchWithStore(owner, async (path, value) => {
    await put(path, value, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });
  });
}
