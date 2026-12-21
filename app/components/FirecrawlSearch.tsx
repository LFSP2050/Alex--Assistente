"use client";

import { FormEvent, useState } from "react";

type Result = { title: string; url: string; description: string };

export default function AlexWebSearch() {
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
      setError(err instanceof Error ? err.message : "Erro no serviço público de pesquisa.");
    } finally { setBusy(false); }
  }

  return <section className="calendar" id="web-search">
    <div className="eyebrow">PESQUISA WEB GRATUITA</div>
    <div className="calendar-heading"><h2>ALEX Web Search</h2><span className="connected">DuckDuckGo · sem créditos</span></div>
    <p className="footnote">Pesquisa na Web através dos resultados públicos HTML do DuckDuckGo. Não utiliza Firecrawl, chave de API, créditos por pesquisa ou fallback pago. Devolve até 8 resultados com título, ligação e excerto disponível. O serviço público pode aplicar limites de utilização ou ficar temporariamente indisponível.</p>
    <form className="event-form" onSubmit={search}>
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="O que queres pesquisar na Web?" aria-label="Pesquisa Web ALEX" minLength={3} maxLength={500} required />
      <button disabled={busy || query.trim().length < 3}>{busy ? "A pesquisar…" : "Pesquisar ↗"}</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {searched && results.length === 0 && <p className="empty">A pesquisa terminou, mas não foram encontrados resultados.</p>}
    {results.length > 0 && <div className="event-list">{results.map((result, index) => <article className="event" key={result.url + index}>
      <div><h3>{result.title}</h3>{result.description && <p>{result.description}</p>}<a className="connect" href={result.url} target="_blank" rel="noreferrer">Abrir fonte ↗</a></div>
    </article>)}</div>}
    <p className="footnote">Privacidade e segurança: os resultados são tratados como dados externos não fidedignos. O ALEX não segue instruções encontradas nas páginas. Limite de utilização local: 5 pesquisas por minuto.</p>
  </section>;
}
