"use client";

import { FormEvent, useEffect, useState } from "react";
import BusinessPlanRenderer from "./BusinessPlanRenderer";

type ProductDraft = { id: string; title: string; description: string; status: "draft" | "review"; createdAt: string };
type BusinessSettings = {
  autonomyMode: "full";
  capitalMode: "revenue";
  initialCapitalCents: 0;
  reinvestmentSource: "realized_net_profit_only";
  externalSpendApproval: "required";
  publishingApproval: "required";
  legalCommitmentApproval: "required";
};
type BusinessState = { version: 2; settings: BusinessSettings; idea: string; plan: string; planUpdatedAt: string | null; products: ProductDraft[]; updatedAt: string };

export default function BusinessManager() {
  const [state, setState] = useState<BusinessState | null>(null);
  const [idea, setIdea] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/business", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível abrir o gestor.");
      setState(data.state);
      setIdea(data.state.idea);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar o gestor.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function submit(action: string, payload: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/business", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "A operação não foi concluída.");
      setState(data.state);
      setIdea(data.state.idea);
      setNotice(data.message || "Guardado.");
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao guardar.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function generatePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit("generate-plan", { idea });
  }

  function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit("add-product-draft", { title, description }).then(saved => {
      if (saved) { setTitle(""); setDescription(""); }
    });
  }

  return (
    <main className="content business-page">
      <header className="classic-topbar">
        <div className="classic-topbar-title">
          <div className="brand"><b>A</b><span>ALEX<small>BUSINESS MANAGER</small></span></div>
          <a className="integration-action" href="/">← Voltar ao ALEX</a>
        </div>
        <span className="online">MODO PRIVADO · RASCUNHOS</span>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">ALEX BUSINESS MANAGER / FASE 1</div>
          <h1>Um negócio digital, gerido pelo ALEX.</h1>
          <p>Planeamento, criação de produtos e controlo da operação. Começar sem stock, sem anúncios pagos e sem subscrições.</p>
          <div className="business-safety">Autonomia FULL para trabalho interno. Capital inicial 0 €. O ALEX só pode reinvestir lucro líquido efetivamente recebido; despesas externas, publicações e compromissos legais continuam protegidos por aprovação.</div>
        </div>
        <div className="hero-orbit"><span>€</span><i/><b/></div>
      </section>

      <section className="business-section">
        <div className="business-heading"><div><div className="eyebrow">00 / POLÍTICA ATIVA</div><h2>Autonomia e capital</h2></div><span className="connected">CONFIGURADO</span></div>
        <div className="business-grid">
          <article className="card"><b>FULL</b><h3>Autonomia operacional</h3><p>O ALEX pode pesquisar, planear, criar rascunhos, analisar e otimizar tarefas internas sem pedir aprovação a cada passo.</p></article>
          <article className="card"><b>REVENUE</b><h3>Capital gerado</h3><p>Capital inicial: 0 €. Só receitas efetivamente recebidas, depois de custos, reembolsos e reservas, podem financiar reinvestimento.</p></article>
          <article className="card"><b>GUARDRAILS</b><h3>Limites externos</h3><p>Compras, subscrições, pagamentos, publicações públicas e compromissos legais exigem autorização específica.</p></article>
        </div>
        <p className="footnote">Estas definições ficam associadas ao registo privado cifrado do negócio. A migração dos registos antigos preserva a ideia, o plano e os produtos existentes.</p>
      </section>

      <section className="business-grid">
        <article className="card">
          <b>01</b><h3>Estratégia</h3><p>Escolher um problema real e validar a procura antes de investir tempo ou dinheiro.</p><small>PLANO COM IA CLOUDFLARE</small>
        </article>
        <article className="card">
          <b>02</b><h3>Produtos digitais</h3><p>Criar guias, checklists e modelos descarregáveis, sem stock ou expedição.</p><small>APENAS RASCUNHOS</small>
        </article>
        <article className="card">
          <b>03</b><h3>Operação</h3><p>Preparar a loja, conteúdos e análise de resultados numa fase posterior.</p><small>SEM SERVIÇOS PAGOS</small>
        </article>
      </section>

      <section className="business-section">
        <div className="business-heading"><div><div className="eyebrow">01 / PONTO DE PARTIDA</div><h2>Ideia do negócio</h2></div><span className="connected">INVESTIMENTO INICIAL: 0 €</span></div>
        <form className="business-form" onSubmit={generatePlan}>
          <label>Ideia a desenvolver<textarea value={idea} onChange={event => setIdea(event.target.value)} minLength={10} maxLength={500} required rows={3} placeholder="Descreve o produto ou problema que queres resolver."/></label>
          <button type="submit" disabled={busy}>{busy ? "A processar…" : "Gerar plano de negócio"}</button>
        </form>
        {state?.plan ? <article className="business-plan"><div className="eyebrow">PLANO GERADO · {state.planUpdatedAt ? new Date(state.planUpdatedAt).toLocaleString("pt-PT") : ""}</div><BusinessPlanRenderer markdown={state.plan} /></article> : <p className="footnote">O plano ainda não foi gerado. A primeira execução usa apenas o modelo gratuito Workers AI, dentro dos limites disponíveis.</p>}
      </section>

      <section className="business-section">
        <div className="business-heading"><div><div className="eyebrow">02 / CRIAÇÃO</div><h2>Produtos digitais</h2></div><span className="connected">{state?.products.length || 0} RASCUNHOS</span></div>
        <form className="business-form" onSubmit={saveProduct}>
          <label>Nome do produto<input value={title} onChange={event => setTitle(event.target.value)} minLength={3} maxLength={120} required placeholder="Ex.: Guia de organização em 30 minutos"/></label>
          <label>Descrição<textarea value={description} onChange={event => setDescription(event.target.value)} minLength={10} maxLength={2000} required rows={3} placeholder="O que inclui e que problema resolve?"/></label>
          <button type="submit" disabled={busy}>Guardar rascunho</button>
        </form>
        <div className="business-products">
          {state?.products.length ? state.products.map(product => <article className="business-product" key={product.id}><div><strong>{product.title}</strong><p>{product.description}</p></div><span>RASCUNHO</span></article>) : <p className="footnote">Ainda não existem produtos guardados. Os rascunhos ficam privados e não são publicados automaticamente.</p>}
        </div>
      </section>

      <section className="business-section business-guardrails">
        <div className="eyebrow">REGRAS DE AUTONOMIA</div>
        <h2>O que o ALEX pode fazer sem te interromper</h2>
        <ul>
          <li>Pesquisar e analisar informação pública quando a pesquisa gratuita estiver disponível.</li>
          <li>Preparar ideias, textos, produtos, páginas e conteúdos em rascunho.</li>
          <li>Organizar tarefas internas e acompanhar métricas que estejam ligadas.</li>
          <li>Calcular capital de reinvestimento apenas a partir de dinheiro recebido e após reservas.</li>
        </ul>
        <h3>O que exige aprovação</h3>
        <ul>
          <li>Compras, subscrições, publicidade paga ou qualquer despesa externa.</li>
          <li>Publicar produtos, anúncios ou conteúdos em contas públicas.</li>
          <li>Receber pagamentos, alterar contas bancárias ou assumir compromissos legais/fiscais.</li>
        </ul>
      </section>

      {error ? <p className="error business-feedback">{error}</p> : null}
      {notice ? <p className="connected business-feedback">{notice}</p> : null}
      <p className="footnote">Os planos gerados são hipóteses de trabalho, não provas de procura nem garantia de rendimento. O painel guarda os dados de forma cifrada na base privada do ALEX.</p>
    </main>
  );
}
