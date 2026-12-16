"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import "./jarvis.css";

type Message = { role: "user" | "assistant"; content: string; agent?: string };
type SpeechRecognitionLike = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((event: any) => void) | null; onerror: (() => void) | null;
  onend: (() => void) | null; start: () => void; stop: () => void;
};

export default function JarvisPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [error, setError] = useState("");
  const [apiDiagnostic, setApiDiagnostic] = useState("");
  const recognition = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => () => {
    recognition.current?.stop();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  function startListening() {
    const w = window as any;
    const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Recognition) {
      setError("O reconhecimento de voz não está disponível neste navegador. Podes continuar por texto.");
      return;
    }
    setError("");
    const instance: SpeechRecognitionLike = new Recognition();
    instance.lang = "pt-PT";
    instance.interimResults = false;
    instance.continuous = false;
    instance.onresult = (event) => {
      const transcript = Array.from(event.results as ArrayLike<any>)
        .map((result: any) => result[0]?.transcript || "").join(" ").trim();
      if (transcript) setInput((current) => current ? current + " " + transcript : transcript);
    };
    instance.onerror = () => { setListening(false); setError("Não foi possível captar a voz. Verifica a permissão do microfone."); };
    instance.onend = () => setListening(false);
    recognition.current = instance;
    try { instance.start(); setListening(true); }
    catch { setListening(false); setError("O microfone já está a ser utilizado. Tenta novamente."); }
  }

  function speak(text: string) {
    if (!voiceEnabled || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "pt-PT";
    utterance.rate = 1;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }

  async function runSafeCommand(command: string) {
    if (busy) return;
    const next = [...messages, { role: "user" as const, content: command }];
    setMessages(next); setBusy(true); setError("");
    try {
      const response = await fetch("/api/commands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível executar o comando.");
      let reply = data.message || "";
      if (data.command === "agents") {
        reply = (data.agents || []).map((agent: any) =>
          agent.name + ": " + agent.implementation + " · " + agent.connection + " · permissões: " + agent.permissions
        ).join("\n");
      } else if (data.command === "status") {
        reply = "Catálogo ALEX: " + data.summary.total + " agentes; " + data.summary.active + " ativos; " + data.summary.partial + " parciais; " + data.summary.planned + " planeados.\n\n" +
          (data.agents || []).map((agent: any) => agent.name + " — " + agent.implementation).join("\n");
      } else if (data.status === "not_enabled") {
        reply = data.message;
      }
      const result = reply || "Comando concluído.";
      setMessages([...next, { role: "assistant", content: result }]);
      speak(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro de ligação.");
    } finally { setBusy(false); }
  }

  async function send(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next); setInput(""); setBusy(true); setError("");
    try {
      const response = await fetch("/api/orchestrate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, messages: next }),
      });
      const diagnostic = response.headers.get("X-ALEX-Orchestrate");
      setApiDiagnostic(diagnostic === "POST-RECEIVED-V1" ? "POST /api/orchestrate recebido pelo servidor" : "Marcador de diagnóstico não recebido");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível contactar o ALEX.");
      const reply = String(data.reply || "Não recebi uma resposta válida.");
      setMessages([...next, { role: "assistant", content: reply, agent: typeof data.agent === "string" ? data.agent : "ALEX" }]);
      speak(reply);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro de ligação.");
    } finally { setBusy(false); }
  }

  return (
    <main className="jarvis-shell">
      <header className="jarvis-topbar">
        <a className="jarvis-brand" href="/">ALEX <span>J.A.R.V.I.S. MODE</span></a>
        <div className="jarvis-status"><i /> SISTEMA ONLINE</div>
      </header>
      <div className="jarvis-layout">
        <aside className="jarvis-side">
          <div className="jarvis-side-label">INTERFACE</div>
          <a className="selected" href="#console">◉　Consola</a>
          <a href="/#agenda">◷　Agenda</a>
          <a href="/#todoist">✓　Tarefas</a>
          <a href="/#integracoes">⌘　Integrações</a>
          <div className="jarvis-side-foot"><span>CORE VERSION</span><strong>0.1.0 / PREVIEW</strong></div>
        </aside>
        <section className="jarvis-main" id="console">
          <div className="jarvis-heading">
            <div><div className="jarvis-kicker">INTERFACE DE COMANDO E CONTROLO</div><h1>À tua disposição.</h1><p>Conversação por voz e texto · Português (Portugal)</p></div>
            <a className="back-link" href="/">Painel clássico ↗</a>
          </div>
          <section className="reactor-panel">
            <div className="reactor-grid" />
            <div className={"reactor-core " + (listening ? "is-listening " : "") + (speaking ? "is-speaking" : "")}>
              <div className="reactor-ring ring-one" /><div className="reactor-ring ring-two" />
              <div className="reactor-center"><span>A</span><small>{listening ? "A OUVIR" : speaking ? "A RESPONDER" : busy ? "A PROCESSAR" : "ALEX"}</small></div>
            </div>
            <div className="reactor-caption"><span className="pulse-dot" /> {listening ? "Microfone ativo" : speaking ? "Resposta de voz ativa" : busy ? "A processar pedido" : "Sistema pronto para receber comandos"}</div>
          </section>
          <div className="jarvis-controls">
            <button type="button" className={listening ? "control-button active" : "control-button"} onClick={() => listening ? recognition.current?.stop() : startListening()} disabled={busy}>
              <span>🎙</span>{listening ? "Parar de ouvir" : "Falar com ALEX"}
            </button>
            <button type="button" className={voiceEnabled ? "control-button secondary active-toggle" : "control-button secondary"} onClick={() => { setVoiceEnabled(!voiceEnabled); if (voiceEnabled) window.speechSynthesis?.cancel(); }}>
              <span>◖</span> Voz {voiceEnabled ? "ativa" : "desativada"}
            </button>
            <button type="button" className="control-button secondary" onClick={() => { setMessages([]); setError(""); window.speechSynthesis?.cancel(); }}>
              <span>↺</span> Limpar conversa
            </button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("agentes")} disabled={busy}>Agentes</button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("estado do sistema")} disabled={busy}>Estado do sistema</button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("ajuda")} disabled={busy}>Ajuda</button>
          </div>
          <section className="jarvis-chat">
            <div className="chat-heading"><div><div className="jarvis-kicker">CANAL SEGURO</div><h2>Conversa com ALEX</h2></div><span>ENCRIPTAÇÃO DA SESSÃO A CARGO DO SERVIDOR</span></div>
            <div className="jarvis-messages" aria-live="polite">
              {messages.length === 0 ? <div className="jarvis-empty"><span>◈</span><strong>Consola preparada</strong><p>Escreve uma mensagem ou utiliza o microfone para começar.</p></div> : messages.map((message, index) => (
                <article className={"jarvis-message " + message.role} key={index}><small>{message.role === "user" ? "UTILIZADOR" : message.agent ? "ALEX · " + message.agent : "ALEX"}</small><p>{message.content}</p></article>
              ))}
              {busy && <div className="jarvis-thinking"><i /> ALEX está a processar…</div>}
            </div>
            {apiDiagnostic && <p className="jarvis-error" role="status">{apiDiagnostic}</p>}
            {error && <p className="jarvis-error" role="alert">{error}</p>}
            <form className="jarvis-composer" onSubmit={send}>
              <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="Escreve um comando para o ALEX…" aria-label="Mensagem para o ALEX" />
              <button type="submit" disabled={busy || !input.trim()}>ENVIAR ↗</button>
            </form>
          </section>
          <div className="jarvis-notice"><strong>Autonomia elevada, com limites de segurança.</strong> Esta versão permite conversar por voz e texto, pesquisar na Web e consultar a agenda. Ainda não executa alterações em tarefas ou eventos, ações financeiras nem comandos em dispositivos; essas capacidades serão ligadas gradualmente, com permissões específicas e confirmação para operações sensíveis.</div>
        </section>
      </div>
    </main>
  );
}
