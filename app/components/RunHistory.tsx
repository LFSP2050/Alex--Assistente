"use client";

import { useCallback, useEffect, useState } from "react";

type Run = {
  runId: string;
  capabilityId: string;
  agent: string;
  status: "running" | "completed" | "failed" | "interrupted" | "reserved" | "reservation_uncertain";
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  httpStatus?: number;
};

const statusLabel = {
  running: "Em execução",
  completed: "Concluída",
  failed: "Falhou",
  interrupted: "Interrompida",
  reserved: "A aguardar início",
  reservation_uncertain: "Reserva sem início confirmado",
};

export default function RunHistory() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [error, setError] = useState("");

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/orchestrate/runs?limit=20", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        setConnected(false);
        setRuns([]);
        return;
      }
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar o histórico.");
      setConnected(true);
      setRuns(Array.isArray(data.runs) ? data.runs : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao consultar o histórico.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadRuns(); }, [loadRuns]);

  return (
    <section className="calendar" id="historico">
      <div className="eyebrow">AUDITORIA DO JARVIS</div>
      <div className="calendar-heading">
        <h2>Histórico de execuções</h2>
        <button type="button" className="connect" onClick={() => void loadRuns()} disabled={loading}>
          {loading ? "A atualizar…" : "Atualizar"}
        </button>
      </div>
      <p className="footnote">Registo privado das capacidades utilizadas, estado e duração. O histórico não guarda mensagens, respostas privadas nem credenciais.</p>
      {connected === false ? <p className="pending">Liga uma conta Google ou Todoist para consultar o teu histórico.</p> : null}
      {loading && runs.length === 0 && connected !== false ? <p className="pending">A carregar execuções…</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      {connected && !loading && runs.length === 0 ? <p className="empty">Ainda não existem execuções registadas nesta conta.</p> : null}
      {runs.length > 0 ? (
        <div className="event-list">
          {runs.map((run) => (
            <article className="event" key={run.runId}>
              <div>
                <h3>{run.capabilityId}</h3>
                <p>{run.agent} · {new Date(run.startedAt).toLocaleString("pt-PT", { dateStyle: "medium", timeStyle: "short" })}</p>
                {run.durationMs !== undefined ? <small>{run.durationMs} ms · HTTP {run.httpStatus ?? "—"}</small> : null}
                {run.status === "interrupted" ? <small>Execução iniciada sem resultado final. Confirma o serviço antes de repetir.</small> : null}
                {run.status === "reserved" ? <small>Reserva criada; ainda não há evento de início visível.</small> : null}
                {run.status === "reservation_uncertain" ? <small>Reserva antiga sem evento de início visível. O resultado é incerto; confirma antes de repetir.</small> : null}
              </div>
              <span className={"agent-state " + (run.status === "completed" ? "active" : run.status === "failed" || run.status === "interrupted" || run.status === "reservation_uncertain" ? "planned" : "partial")}>
                {statusLabel[run.status]}
              </span>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
