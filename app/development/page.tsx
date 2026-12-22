"use client";

import { useEffect, useState } from "react";

type AgentResponse = {
  taskId?: string;
  status?: "running" | "completed" | "needs_approval" | "failed";
  step?: number;
  result?: string | null;
  error?: string;
  branch?: string;
  capabilities?: string[];
  messages?: Array<{ role: string; content: string; toolCalls?: Array<{ name: string; input: unknown }> }>;
};

export default function DevelopmentAgentPage() {
  const [prompt, setPrompt] = useState("");
  const [taskId, setTaskId] = useState("");
  const [result, setResult] = useState<AgentResponse | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const savedTaskId = sessionStorage.getItem("alex-development-task-id");
    const savedPrompt = sessionStorage.getItem("alex-development-task-prompt");
    if (savedTaskId && /^[A-Za-z0-9_-]{16,64}$/.test(savedTaskId)) setTaskId(savedTaskId);
    if (savedPrompt) setPrompt(savedPrompt);
  }, []);

  async function run(newTask: boolean) {
    const clean = prompt.trim();
    if (!clean || busy) return;
    const id = newTask || !taskId ? crypto.randomUUID().replace(/-/g, "") : taskId;
    setBusy(true);
    setResult(null);
    setTaskId(id);
    sessionStorage.setItem("alex-development-task-id", id);
    sessionStorage.setItem("alex-development-task-prompt", clean);
    try {
      const response = await fetch("/api/development-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: id, prompt: clean, resume: !newTask }),
        cache: "no-store"
      });
      const data = await response.json() as AgentResponse;
      if (!response.ok) throw new Error(data.error || "O agente não conseguiu concluir o pedido.");
      setResult(data);
    } catch (error) {
      setResult({ taskId: id, status: "failed", error: error instanceof Error ? error.message : "Erro de ligação." });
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
          O ALEX pode analisar o código, consultar ficheiros, propor alterações numa branch isolada através de uma Pull Request Draft e acompanhar os checks dessa PR. O runner GitHub-hosted executa build e testes fixos num ambiente efémero, sem secrets e sem permissões de escrita.
          O agente não faz merge nem publica deployments. A execução é limitada e a integração GitHub App tem de estar configurada para criar PRs.
        </p>
      </header>

      <section style={{ border: "1px solid #444", borderRadius: 16, padding: 18, background: "rgba(127,127,127,0.06)" }}>
        <label htmlFor="development-prompt" style={{ display: "block", fontWeight: 600, marginBottom: 10 }}>O que queres que o ALEX analise?</label>
        <textarea
          id="development-prompt"
          value={prompt}
          onChange={event => setPrompt(event.target.value)}
          maxLength={8000}
          rows={6}
          placeholder="Ex.: Analisa a arquitetura atual do orquestrador e identifica o próximo passo seguro para permitir alterações de código em branches isoladas."
          style={{ width: "100%", resize: "vertical", borderRadius: 10, padding: 12, color: "inherit", background: "rgba(0,0,0,0.2)", border: "1px solid #666", font: "inherit", lineHeight: 1.5 }}
        />
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
          <button type="button" disabled={busy || !prompt.trim()} onClick={() => run(true)} style={{ border: 0, borderRadius: 10, padding: "11px 16px", fontWeight: 650, cursor: busy ? "wait" : "pointer", opacity: busy || !prompt.trim() ? 0.5 : 1 }}>
            {busy ? "A analisar…" : "Iniciar análise"}
          </button>
          {taskId && (!result || result.status !== "needs_approval") && (
            <button type="button" disabled={busy} onClick={() => run(false)} style={{ border: "1px solid #777", borderRadius: 10, padding: "11px 16px", background: "transparent", color: "inherit" }}>
              Retomar / continuar tarefa
            </button>
          )}
          {taskId && result && result.status !== "running" && (
            <button type="button" disabled={busy} onClick={() => { setTaskId(""); setResult(null); sessionStorage.removeItem("alex-development-task-id"); sessionStorage.removeItem("alex-development-task-prompt"); }} style={{ border: "1px solid #777", borderRadius: 10, padding: "11px 16px", background: "transparent", color: "inherit" }}>
              Limpar e preparar nova tarefa
            </button>
          )}
        </div>
      </section>

      {result && (
        <section aria-live="polite" style={{ marginTop: 20, border: "1px solid #555", borderRadius: 16, padding: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <strong>Estado: {result.status || "erro"}</strong>
            <span style={{ opacity: 0.7, fontSize: 13 }}>Passo {result.step ?? 0} · {result.branch || "branch não confirmada"}</span>
          </div>
          {result.error && <p role="alert" style={{ color: "#ff9b9b", whiteSpace: "pre-wrap" }}>{result.error}</p>}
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
        Acesso reservado à sessão Google do proprietário. O agente não pode alterar branches, segredos, permissões ou produção.
      </p>
    </main>
  );
}
