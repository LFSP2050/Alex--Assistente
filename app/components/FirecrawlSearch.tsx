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
    setBusy(true);
    setError("");
    setResults([]);
    setSearched(false);

    try {
      const planResponse = await fetch("/api/orchestrator/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: `Pesquisa na web com Firecrawl: ${query.trim()}` }),
      });
      const planData = await planResponse.json();
      if (!planResponse.ok) throw new Error(planData.error || "Não foi possível preparar a pesquisa.");

      const plan = planData.plan;
      if (!plan?.taskId || !plan?.taskToken || !Array.isArray(plan.agents) || !plan.agents.some((agent: { id: string }) => agent.id === "firecrawl")) {
        throw new Error(plan?.reason || "O ALEX não selecionou o agente Firecrawl para este pedido.");
      }

      if (!window.confirm("Esta pesquisa será feita pelo Firecrawl e pode consumir cerca de 2 créditos. Queres autorizar a execução agora?")) {
        setError("Pesquisa cancelada. Não foi feita qualquer chamada ao Firecrawl.");
        return;
      }

      const executeResponse = await fetch("/api/orchestrator/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: "firecrawl", operation: "read", taskId: plan.taskId, taskToken: plan.taskToken, query: query.trim() }),
      });
      const executeData = await executeResponse.json();
      if (!executeResponse.ok) throw new Error(executeData.error || "Não foi possível executar a pesquisa.");

      setResults(executeData.results || []);
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro de ligação ao ALEX.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="calendar" id="firecrawl">
    <div className="eyebrow">PESQUISA WEB</div>
    <div className="calendar-heading"><h2>Firecrawl</h2><span className="connected">● Executor protegido</span></div>
    <p className="footnote">O ALEX prepara a tarefa e executa uma pesquisa Firecrawl em modo de leitura. Cada tarefa permite uma única pesquisa, estimada em 2 créditos.</p>
    <form className="event-form" onSubmit={search}>
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="O que queres pesquisar na web?" aria-label="Pesquisa Firecrawl" minLength={3} maxLength={500} required />
      <button disabled={busy || query.trim().length < 3}>{busy ? "A pesquisar…" : "Pesquisar ↗"}</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {searched && results.length === 0 && <p className="empty">A pesquisa terminou, mas não foram encontrados resultados.</p>}
    {results.length > 0 && <div className="event-list">{results.map((result, index) => <article className="event" key={result.url + index}>
      <div><h3>{result.title}</h3>{result.description && <p>{result.description}</p>}<a className="connect" href={result.url} target="_blank" rel="noreferrer">Abrir fonte ↗</a></div>
    </article>)}</div>}
    <p className="footnote">Limite atual: 2 créditos estimados por tarefa, abaixo do teto de 25. Para aumentar o consumo por tarefa será necessária autorização explícita.</p>
  </section>;
}
