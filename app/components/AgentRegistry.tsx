"use client";

import { useEffect, useState } from "react";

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

const implementationLabel = {
  active: "Implementado",
  partial: "Parcial",
  planned: "Planeado"
};

export default function AgentRegistry() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/agents", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível carregar os agentes.");
        setAgents(data.agents || []);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Erro ao carregar agentes."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <section className="calendar" id="agentes">
      <div className="eyebrow">ORQUESTRAÇÃO CENTRAL</div>
      <div className="calendar-heading">
        <h2>Registo de agentes</h2>
        <span className="connected">{agents.length} agentes registados</span>
      </div>
      <p className="footnote">
        Catálogo central das capacidades e do estado de implementação. Estar registado não significa que um agente esteja ligado a uma conta ou autorizado a executar ações.
      </p>
      {loading ? <p className="pending">A carregar agentes…</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {!loading && !error ? (
        <div className="agent-grid">
          {agents.map((agent) => (
            <article className="agent-card" key={agent.id}>
              <div className="agent-card-top">
                <span className="agent-category">{agent.category}</span>
                <span className={"agent-state " + agent.implementation}>{implementationLabel[agent.implementation]}</span>
              </div>
              <h3>{agent.name}</h3>
              <p>{agent.description}</p>
              <div className="agent-capabilities">
                {agent.capabilities.map((capability) => <span key={capability}>{capability}</span>)}
              </div>
              <small>Ligação: {agent.connection} · Permissões: {agent.permissions}</small>
              {agent.notes ? <small>{agent.notes}</small> : null}
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
