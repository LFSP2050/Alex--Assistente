export type FirecrawlSearchResult = {
  title: string;
  url: string;
  description: string;
};

export async function searchFirecrawl(query: string) {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (!apiKey) throw new Error("Firecrawl ainda não está configurado no servidor.");

  const normalized = query.trim();
  if (normalized.length < 3 || normalized.length > 500) {
    throw new Error("A pesquisa deve ter entre 3 e 500 caracteres.");
  }

  // One web search (up to 10 results) costs an estimated 2 credits.
  // No scraping is enabled; this stays below the 25-credit task ceiling.
  const upstream = await fetch("https://api.firecrawl.dev/v2/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ query: normalized, limit: 10, sources: ["web"] }),
    cache: "no-store",
  });

  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    throw new Error(data?.error || data?.message || "O Firecrawl não conseguiu concluir a pesquisa.");
  }

  const rawResults = Array.isArray(data?.data?.web)
    ? data.data.web
    : Array.isArray(data?.data)
      ? data.data
      : [];

  const results: FirecrawlSearchResult[] = rawResults
    .slice(0, 10)
    .map((item: any) => ({
      title: typeof item.title === "string" ? item.title : "Resultado sem título",
      url: typeof item.url === "string" ? item.url : "",
      description: typeof item.description === "string"
        ? item.description
        : typeof item.snippet === "string"
          ? item.snippet
          : "",
    }))
    .filter((item: FirecrawlSearchResult) => item.url);

  return { results, creditsEstimate: 2, resultCount: rawResults.length };
}
