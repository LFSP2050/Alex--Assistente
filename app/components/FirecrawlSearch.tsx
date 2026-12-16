"use client";

import { FormEvent, useState } from "react";

type Result = { title: string; url: string; description: string };

export default function FirecrawlSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);

  async function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || query.trim().length < 3) return;
    setBusy(true); setError(""); setResults([]); setSearched(false);
    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ query: query.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível pesquisar.");
      setResults(data.results || []); setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro de ligação ao Firecrawl.");
    } finally { setBusy(false); }
  }

  return <section className="calendar" id="firecrawl">
    <div className="eyebrow">PESQUISA WEB</div>
    <div className="calendar-heading"><h2>Firecrawl</h2><span className="connected">Estado da ligação não verificado</span></div>
    <p className="footnote">Pesquisa na web através do Firecrawl. A chave de servidor está prevista na configuração, mas a validade e a conectividade só ficam confirmadas após um teste real. Cada pesquisa devolve até 10 resultados e custa 2 créditos por cada 10 resultados. Cada tarefa executa uma única pesquisa, pelo que fica limitada a 2 créditos, abaixo do teto de 25. Não recolhe o conteúdo integral das páginas.</p>
    <form className="event-form" onSubmit={search}>
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="O que queres pesquisar na web?" aria-label="Pesquisa Firecrawl" minLength={3} maxLength={500} required />
      <button disabled={busy || query.trim().length < 3}>{busy ? "A pesquisar…" : "Pesquisar ↗"}</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {searched && results.length === 0 && <p className="empty">A pesquisa terminou, mas não foram encontrados resultados.</p>}
    {results.length > 0 && <div className="event-list">{results.map((result, index) => <article className="event" key={result.url + index}>
      <div><h3>{result.title}</h3>{result.description && <p>{result.description}</p>}<a className="connect" href={result.url} target="_blank" rel="noreferrer">Abrir fonte ↗</a></div>
    </article>)}</div>}
    <p className="footnote">Limite de segurança: cada tarefa de pesquisa executa uma única chamada, reservando 2 créditos antes de contactar o Firecrawl. O teto de 25 créditos por tarefa não pode ser atingido neste modo.</p>
  </section>;
}
