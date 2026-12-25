"use client";

import { useEffect, useState } from "react";
import { readDevelopmentAgentResponse, type DevelopmentAgentResponse } from "@/lib/development-agent-response";

const POLL_INTERVAL_MS = 2500;

export default function DevelopmentAgentPage() {
  const [prompt, setPrompt] = useState("");
  const [taskId, setTaskId] = useState("");
  const [result, setResult] = useState<DevelopmentAgentResponse | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedTaskId = params.get("taskId");
    const savedTaskId = localStorage.getItem("alex-development-task-id");
    const savedPrompt = localStorage.getItem("alex-development-task-prompt");
    const id = requestedTaskId || savedTaskId;
    if (id && /^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      setTaskId(id);
      localStorage.setItem("alex-development-task-id", id);
      void (async () => {
        try {
          let data: DevelopmentAgentResponse;
          let durable = false;
          try {
            data = await readDevelopmentAgentResponse(
              await fetch(`/api/development-agent/workflow?taskId=${encodeURIComponent(id)}`, { cache: "no-store" })
            );
            durable = true;
          } catch {
            // Recover tasks created by the previous synchronous endpoint.
            data = await readDevelopmentAgentResponse(
              await fetch(`/api/development-agent?taskId=${encodeURIComponent(id)}`, { cache: "no-store" })
            );
          }
          setResult({ ...data, durable });
          const recoveredPrompt = data.messages?.find(message => message.role === "user")?.content || savedPrompt || "";
          if (recoveredPrompt) {
            setPrompt(recoveredPrompt);
            localStorage.setItem("alex-development-task-prompt", recoveredPrompt);
          }
        } catch (error) {
          setResult({ taskId: id, status: "failed", error: error instanceof Error ? error.message : "Não foi possível recuperar a tarefa." });
        }
      })();
    }
    if (savedPrompt) setPrompt(savedPrompt);
  }, []);

  useEffect(() => {
    if (!taskId || result?.status !== "running" || result.durable !== true) return;
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const response = await fetch(`/api/development-agent/workflow?taskId=${encodeURIComponent(taskId)}`, {
          cache: "no-store",
          headers: { "Cache-Control": "no-store" }
        });
        const data = await readDevelopmentAgentResponse(response);
        if (!cancelled) setResult({ ...data, durable: true });
      } catch (error) {
        if (!cancelled) {
          setResult(previous => previous ? {
            ...previous,
            error: error instanceof Error ? error.message : "Falha temporária ao consultar o estado."
          } : previous);
        }
      } finally {
        if (!cancelled) timeout = setTimeout(poll, POLL_INTERVAL_MS);
      }
    };
    timeout = setTimeout(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, [taskId, result?.status, result?.durable]);

  async function run(newTask: boolean) {
    const clean = prompt.trim();
    if (!clean || busy) return;
    setBusy(true);
    setResult(null);
    if (newTask) {
      setTaskId("");
      localStorage.removeItem("alex-development-task-id");
    }
    localStorage.setItem("alex-development-task-prompt", clean);
    try {
      const response = await fetch("/api/development-agent/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: clean }),
        cache: "no-store"
      });
      const data = await readDevelopmentAgentResponse(response);
      if (!data.taskId) throw new Error("O servidor aceitou o pedido sem devolver o identificador da tarefa.");
      setTaskId(data.taskId);
      localStorage.setItem("alex-development-task-id", data.taskId);
      setResult({ ...data, status: data.status === "accepted" || data.status === "starting" ? "running" : data.status, durable: data.durable === true || data.status === "starting" });
    } catch (error) {
      setResult({ status: "failed", error: error instanceof Error ? error.message : "Erro de ligação." });
    } finally {
      setBusy(false);
    }
  }

  async function approvePendingOperation() {
    if (!taskId || !result?.pendingApproval?.callId || busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/development-agent/workflow/approval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, callId: result.pendingApproval.callId }),
        cache: "no-store"
      });
      const data = await readDevelopmentAgentResponse(response);
      setResult(previous => previous ? {
        ...previous,
        status: data.status === "accepted" || data.status === "starting" ? "running" : data.status,
        durable: data.durable === true || data.status === "starting",
        pendingApproval: null,
        error: data.error
      } : previous);
    } catch (error) {
      setResult(previous => previous ? {
        ...previous,
        error: error instanceof Error ? error.message : "Não foi possível registar a aprovação."
      } : previous);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ width: "100%", maxWidth: 860, minWidth: 0, margin: "0 auto", padding: "32px 18px", color: "var(--foreground, #f5f5f5)", overflowWrap: "anywhere" }}>
      <a href="/" style={{ color: "inherit", opacity: 0.75 }}>← Voltar ao ALEX</a>
      <header style={{ display: "block", width: "100%", minWidth: 0, margin: "24px 0", paddingBottom: 22, borderBottom: "1px solid #444" }}>
        <p style={{ fontSize: 12, letterSpacing: 2, opacity: 0.65 }}>ALEX · LABORATÓRIO</p>
        <h1 style={{ fontSize: "clamp(26px, 7vw, 30px)", lineHeight: 1.2, overflowWrap: "break-word", fontWeight: 650, margin: "8px 0" }}>Agente de desenvolvimento</h1>
        <p style={{ opacity: 0.75, lineHeight: 1.6, maxWidth: 720, margin: 0 }}>
          As novas tarefas são executadas por Cloudflare Workflow, com checkpoints independentes e estado cifrado em D1.
          Podes fechar o Safari e consultar o progresso quando regressares. As alterações propostas ficam numa branch isolada e numa Pull Request Draft; não há merge nem publicação automática.
        </p>
      </header>

      <section style={{ border: "1px solid #444", borderRadius: 16, padding: 18, background: "rgba(127,127,127,0.06)" }}>
        <label htmlFor="development-prompt" style={{ display: "block", fontWeight: 600, marginBottom: 10 }}>O que queres que o ALEX analise ou desenvolva?</label>
        <textarea
          id="development-prompt"
          value={prompt}
          onChange={event => setPrompt(event.target.value)}
          maxLength={8000}
          rows={6}
          placeholder="Ex.: Analisa a arquitetura atual do orquestrador e implementa o próximo passo seguro para a execução autónoma."
          style={{ width: "100%", resize: "vertical", borderRadius: 10, padding: 12, color: "inherit", background: "rgba(0,0,0,0.2)", border: "1px solid #666", font: "inherit", lineHeight: 1.5 }}
        />
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
          <button type="button" disabled={busy || !prompt.trim()} onClick={() => run(true)} style={{ border: 0, borderRadius: 10, padding: "11px 16px", fontWeight: 650, cursor: busy ? "wait" : "pointer", opacity: busy || !prompt.trim() ? 0.5 : 1 }}>
            {busy ? "A iniciar…" : "Iniciar tarefa durável"}
          </button>
          {taskId && result?.status === "failed" && (
            <button type="button" disabled={busy} onClick={() => run(false)} style={{ border: "1px solid #777", borderRadius: 10, padding: "11px 16px", background: "transparent", color: "inherit" }}>
              Criar nova tentativa
            </button>
          )}
          {taskId && result && result.status !== "running" && (
            <button type="button" disabled={busy} onClick={() => { setTaskId(""); setResult(null); localStorage.removeItem("alex-development-task-id"); localStorage.removeItem("alex-development-task-prompt"); }} style={{ border: "1px solid #777", borderRadius: 10, padding: "11px 16px", background: "transparent", color: "inherit" }}>
              Limpar e preparar nova tarefa
            </button>
          )}
        </div>
      </section>

      {result && (
        <section aria-live="polite" style={{ marginTop: 20, border: "1px solid #555", borderRadius: 16, padding: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <strong>Estado: {result.status || "erro"}</strong>
            <span style={{ opacity: 0.7, fontSize: 13 }}>Passo {result.step ?? 0} · {result.branch || "Workflow Cloudflare"}</span>
          </div>
          {result.error && <p role="alert" style={{ color: "#ff9b9b", whiteSpace: "pre-wrap" }}>{result.error}</p>}
          {result.status === "running" && result.durable && <p style={{ opacity: 0.75 }}>Execução no servidor ativa. O estado é atualizado automaticamente.</p>}
          {result.status === "needs_approval" && (
            <div style={{ margin: "14px 0", padding: 14, border: "1px solid #a77b32", borderRadius: 12 }}>
              <p style={{ marginTop: 0, lineHeight: 1.5 }}>A operação <strong>{result.pendingApproval?.tool || "protegida"}</strong> exige a tua aprovação explícita. {result.pendingApproval?.reason || "O ALEX não a executará sem autorização."}</p>
              <button type="button" disabled={busy || !result.pendingApproval?.callId} onClick={() => void approvePendingOperation()} style={{ border: 0, borderRadius: 10, padding: "11px 16px", fontWeight: 650, cursor: busy ? "wait" : "pointer", opacity: busy || !result.pendingApproval?.callId ? 0.5 : 1 }}>
                {busy ? "A registar aprovação…" : "Aprovar e continuar"}
              </button>
            </div>
          )}
          {result.result && <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.65 }}>{result.result}</p>}
          {result.messages?.length ? (
            <div style={{ marginTop: 16 }}>
              <h2 style={{ fontSize: 16 }}>Registo da tarefa</h2>
              {result.messages.map((message, index) => (
                <article key={index} style={{ borderTop: "1px solid #555", padding: "12px 0", whiteSpace: "pre-wrap", lineHeight: 1.55 }}>
                  <strong>{message.role === "assistant" ? "ALEX" : message.role === "tool" ? "Ferramenta" : "Pedido"}</strong>
                  {message.content && <p>{message.content}</p>}
                  {message.toolCalls?.map((call, callIndex) => <p key={callIndex} style={{ opacity: 0.7 }}>Ferramenta solicitada: {call.name}</p>)}
                </article>
              ))}
            </div>
          ) : null}
          {result.taskId && <p style={{ fontSize: 12, opacity: 0.6, overflowWrap: "anywhere" }}>ID da tarefa: {result.taskId}</p>}
        </section>
      )}
      <p style={{ marginTop: 22, fontSize: 12, opacity: 0.6, lineHeight: 1.6 }}>
        Acesso reservado à sessão Google do proprietário. O agente só pode consultar o repositório e propor alterações isoladas. Não pode fazer merge, publicar deployments, alterar segredos ou permissões.
      </p>
    </main>
  );
}
