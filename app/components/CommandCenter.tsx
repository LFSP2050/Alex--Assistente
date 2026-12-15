"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type Agent = {
  id: string;
  name: string;
  description: string;
  category: string;
  implementation: "active" | "partial" | "planned";
  connection: string;
  capabilities: string[];
  permissions: string;
  notes?: string;
};
type PlanStep = {
  id: string;
  agentId: string;
  agentName: string;
  objective: string;
  operation: "read" | "write";
  status: string;
  executionAvailable: boolean;
};
type Plan = {
  taskId: string;
  summary: string;
  steps: PlanStep[];
  requiresConfirmation: boolean;
  execution: "not_executed";
  taskToken?: string;
  calendarTaskToken?: string;
};
type HistoryItem = { id: string; request: string; summary: string; createdAt: string; state: string };

const implementationLabel = { active: "Implementado", partial: "Parcial", planned: "Planeado" };

export default function CommandCenter() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(true);
  const [agentError, setAgentError] = useState("");
  const [request, setRequest] = useState("");
  const [planning, setPlanning] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [executingStep, setExecutingStep] = useState<string | null>(null);
  const [calendarTaskTitle, setCalendarTaskTitle] = useState("");
  const [calendarTaskDue, setCalendarTaskDue] = useState("");
  const [calendarTaskCategory, setCalendarTaskCategory] = useState("simple");
  const [calendarExecution, setCalendarExecution] = useState<Record<string, { title: string; due: string; error?: string }>>({});
  const [executionResults, setExecutionResults] = useState<Record<string, { query: string; results: Array<{title:string;url:string;description:string}>; credits?: {estimated:number;taskLimit:number}; error?: string }>>({});

  async function loadAgents() {
    setLoadingAgents(true);
    setAgentError("");
    try {
      const response = await fetch("/api/agents", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar os agentes.");
      setAgents(Array.isArray(data.agents) ? data.agents : []);
    } catch (reason) {
      setAgentError(reason instanceof Error ? reason.message : "Erro ao consultar agentes.");
    } finally {
      setLoadingAgents(false);
    }
  }

  useEffect(() => { void loadAgents(); }, []);

  const counts = useMemo(() => ({
    active: agents.filter((agent) => agent.implementation === "active").length,
    partial: agents.filter((agent) => agent.implementation === "partial").length,
    planned: agents.filter((agent) => agent.implementation === "planned").length,
  }), [agents]);

  async function preparePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = request.trim();
    if (text.length < 2 || planning) return;
    setPlanning(true);
    setError("");
    setNotice("");
    setPlan(null);
    try {
      const response = await fetch("/api/orchestrator/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || (response.status === 401
        ? "Liga primeiro a tua conta Google para usar o planeador."
        : "Não foi possível preparar o plano."));
      if (!data.plan) throw new Error("O ALEX não devolveu um plano válido.");
      const nextPlan = data.plan as Plan;
      setPlan(nextPlan);
      setNotice(typeof data.notice === "string" ? data.notice : "Plano preparado. Ainda não foi executado.");
      setHistory((items) => [{
        id: nextPlan.taskId,
        request: text,
        summary: nextPlan.summary || "Plano preparado",
        createdAt: new Date().toISOString(),
        state: "Planeado — não executado",
      }, ...items].slice(0, 5));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao preparar o plano.");
    } finally {
      setPlanning(false);
    }
  }

  async function executeCalendarTask(step: PlanStep) {
    if (!plan?.calendarTaskToken || !plan.taskId || executingStep) return;
    const title = calendarTaskTitle.trim();
    const due = calendarTaskDue;
    if (!title || !due || Date.parse(due) <= Date.now()) {
      setError("Indica um título e uma data/hora futura para a tarefa.");
      return;
    }
    const dateLabel = new Date(due).toLocaleString("pt-PT");
    const approved = window.confirm(`Confirmas criar esta tarefa no Google Calendar?\\n\\nTarefa: ${title}\\nData: ${dateLabel}\\nCategoria: ${calendarTaskCategory}\\n\\nSerá criado um evento de 30 minutos com lembretes.`);
    if (!approved) return;
    setExecutingStep(step.id);
    setError("");
    try {
      const response = await fetch("/api/orchestrator/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: "google-calendar", operation: "create_task", taskId: plan.taskId, taskToken: plan.calendarTaskToken, title, due: new Date(due).toISOString(), category: calendarTaskCategory }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível criar a tarefa no Google Calendar.");
      setCalendarExecution((current) => ({ ...current, [step.id]: { title, due: dateLabel } }));
    } catch (reason) {
      setCalendarExecution((current) => ({ ...current, [step.id]: { title, due: dateLabel, error: reason instanceof Error ? reason.message : "Erro ao criar a tarefa." } }));
    } finally {
      setExecutingStep(null);
    }
  }

  async function executeResearch(step: PlanStep) {
    if (!plan?.taskToken || !plan.taskId || executingStep) return;
    const approved = window.confirm(`Executar uma pesquisa Firecrawl em modo de leitura?\\n\\nPesquisa: ${step.objective}\\nCusto estimado: 2 créditos. Limite por tarefa: 25 créditos.\\nA pesquisa só pode ser executada uma vez para este plano.`);
    if (!approved) return;
    setExecutingStep(step.id);
    setError("");
    try {
      const response = await fetch("/api/orchestrator/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: "firecrawl", taskId: plan.taskId, taskToken: plan.taskToken, query: step.objective }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "A pesquisa não foi concluída.");
      setExecutionResults((current) => ({ ...current, [step.id]: { query: data.query, results: data.results || [], credits: data.credits } }));
    } catch (reason) {
      setExecutionResults((current) => ({ ...current, [step.id]: { query: step.objective, results: [], error: reason instanceof Error ? reason.message : "Erro na pesquisa." } }));
    } finally {
      setExecutingStep(null);
    }
  }

  return (
    <section className="calendar command-center" id="centro-comando">
      <div className="eyebrow">CONTROLO E ORQUESTRAÇÃO</div>
      <div className="calendar-heading">
        <h2>Centro de Comando</h2>
        <button type="button" className="command-refresh" onClick={() => void loadAgents()} disabled={loadingAgents}>
          {loadingAgents ? "A atualizar…" : "Atualizar agentes ↻"}
        </button>
      </div>
      <p className="footnote">Consulta o estado dos agentes, prepara planos e permite executar pesquisas Firecrawl de leitura após confirmação explícita.</p>

      <div className="command-metrics">
        <article><strong>{counts.active}</strong><span>Implementados</span></article>
        <article><strong>{counts.partial}</strong><span>Parciais</span></article>
        <article><strong>{counts.planned}</strong><span>Planeados</span></article>
      </div>

      <div className="command-section-heading"><h3>Agentes disponíveis</h3><span>{agents.length} no catálogo</span></div>
      {loadingAgents ? <p className="pending">A consultar o catálogo…</p> : null}
      {agentError ? <p className="error">{agentError}</p> : null}
      {!loadingAgents && !agentError ? (
        <div className="command-agent-list">
          {agents.map((agent) => (
            <article className="command-agent" key={agent.id}>
              <div className="command-agent-main">
                <div><h4>{agent.name}</h4><p>{agent.description}</p></div>
                <span className={"agent-state " + agent.implementation}>{implementationLabel[agent.implementation]}</span>
              </div>
              <div className="command-agent-meta">
                <span>Ligação: {agent.connection}</span>
                <span>Permissões: {agent.permissions === "read" ? "Só leitura" : agent.permissions === "write_with_confirmation" ? "Escrita com confirmação" : "Desativadas"}</span>
              </div>
              {agent.notes ? <small>{agent.notes}</small> : null}
            </article>
          ))}
        </div>
      ) : null}

      <div className="command-planner">
        <div className="command-section-heading"><h3>Planear uma tarefa</h3><span>Sem execução automática</span></div>
        <form className="command-form" onSubmit={preparePlan}>
          <textarea value={request} onChange={(event) => setRequest(event.target.value)} placeholder="Ex.: Pesquisa opções para organizar a minha semana e prepara uma lista de tarefas." minLength={2} maxLength={2000} required />
          <button type="submit" disabled={planning || request.trim().length < 2}>{planning ? "A preparar plano…" : "Preparar plano ↗"}</button>
        </form>
        {error ? <p className="error" role="alert">{error}</p> : null}
        {plan ? (
          <div className="command-plan" aria-live="polite">
            <div className="command-plan-status">PLANO PREPARADO · NÃO EXECUTADO</div>
            <h4>{plan.summary}</h4>
            {plan.steps?.length ? <ol>{plan.steps.map((step) => (
              <li key={step.id}>
                <strong>{step.agentName}</strong>
                <span>{step.objective}</span>
                <small>{step.operation === "write" ? "Escrita — requer confirmação" : step.executionAvailable ? "Leitura — executor disponível" : "Leitura — executor ainda não disponível"}</small>
                {step.agentId === "google-calendar" && step.operation === "write" && plan.calendarTaskToken && !calendarExecution[step.id] ? (
                  <div className="command-calendar-confirm">
                    <label>Título da tarefa
                      <input type="text" value={calendarTaskTitle} onChange={(event) => setCalendarTaskTitle(event.target.value)} maxLength={200} placeholder="Ex.: Pagar a conta da MEO" />
                    </label>
                    <label>Data e hora
                      <input type="datetime-local" value={calendarTaskDue} onChange={(event) => setCalendarTaskDue(event.target.value)} min={new Date(Date.now() + 60000).toISOString().slice(0, 16)} />
                    </label>
                    <label>Categoria
                      <select value={calendarTaskCategory} onChange={(event) => setCalendarTaskCategory(event.target.value)}>
                        <option value="simple">Tarefa simples · aviso 30 min antes</option>
                        <option value="important">Importante · 24 h e 2 h antes</option>
                        <option value="meeting">Consulta / reunião · 24 h e 1 h antes</option>
                        <option value="shift">Turno de trabalho · 1 h antes</option>
                      </select>
                    </label>
                    <button type="button" className="command-execute" onClick={() => void executeCalendarTask(step)} disabled={executingStep !== null || !calendarTaskTitle.trim() || !calendarTaskDue}>
                      {executingStep === step.id ? "A criar tarefa…" : "Confirmar e criar no Google Calendar"}
                    </button>
                    <small>A tarefa só será criada depois desta confirmação. Será adicionado um evento de 30 minutos.</small>
                  </div>
                ) : null}
                {calendarExecution[step.id] ? (
                  <div className="command-results" role="status">
                    {calendarExecution[step.id].error ? <p className="error">{calendarExecution[step.id].error}</p> : <strong>Tarefa criada no Google Calendar: {calendarExecution[step.id].title} · {calendarExecution[step.id].due}</strong>}
                  </div>
                ) : null}
                {step.agentId === "firecrawl" && step.operation === "read" && plan.taskToken && !executionResults[step.id] ? (
                  <button type="button" className="command-execute" onClick={() => void executeResearch(step)} disabled={executingStep !== null}>
                    {executingStep === step.id ? "A pesquisar…" : "Executar pesquisa · ~2 créditos"}
                  </button>
                ) : null}
                {executionResults[step.id] ? (
                  <div className="command-results">
                    {executionResults[step.id].error ? <p className="error">{executionResults[step.id].error}</p> : (
                      <>
                        <strong>Pesquisa concluída · {executionResults[step.id].results.length} resultados</strong>
                        {executionResults[step.id].credits ? <small>Estimativa: {executionResults[step.id].credits?.estimated} créditos · Limite: {executionResults[step.id].credits?.taskLimit}</small> : null}
                        {executionResults[step.id].results.map((result, index) => (
                          <article key={result.url || index}>
                            <a href={result.url} target="_blank" rel="noreferrer">{result.title} ↗</a>
                            {result.description ? <p>{result.description}</p> : null}
                          </article>
                        ))}
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            ))}</ol> : <p className="footnote">O planeador não selecionou passos executáveis para este pedido.</p>}
            {plan.requiresConfirmation ? <p className="command-warning">Este plano inclui operações que exigiriam confirmação antes de qualquer execução.</p> : null}
            {notice ? <p className="footnote">{notice}</p> : null}
          </div>
        ) : null}
      </div>

      <div className="command-history">
        <div className="command-section-heading"><h3>Histórico desta sessão</h3><span>{history.length} registos</span></div>
        {history.length ? history.map((item) => (
          <article className="command-history-item" key={item.id}>
            <div><strong>{item.request}</strong><p>{item.summary}</p></div>
            <small>{item.state} · {new Date(item.createdAt).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}</small>
          </article>
        )) : <p className="footnote">Ainda não existem planos nesta sessão. O histórico não é persistente e será reiniciado ao atualizar a página.</p>}
      </div>
    </section>
  );
}
