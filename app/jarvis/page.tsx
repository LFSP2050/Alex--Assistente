"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import "./jarvis.css";

type Message = { role: "user" | "assistant"; content: string; agent?: string };
// [deploy-isolated-metricool] Publish iOS default voice fallback to isolated Cloudflare staging.
function choosePortugueseVoice(voices: SpeechSynthesisVoice[]) {
  const portuguese = voices.filter((voice) => voice.lang.toLowerCase() === "pt-pt");
  // Only pin Joaquim when Safari explicitly exposes it. Otherwise leave
  // utterance.voice unset so iOS can apply its system-selected default voice.
  return portuguese.find((voice) => /joaquim/i.test(voice.name)) || null;
}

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
  const [voiceNotice, setVoiceNotice] = useState("Voz natural · Português (Portugal) · ativação manual");
  const [portugueseVoice, setPortugueseVoice] = useState<SpeechSynthesisVoice | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingIdempotency = useRef<{ message: string; key: string } | null>(null);

  useEffect(() => {
    const loadVoice = () => {
      const voices = window.speechSynthesis?.getVoices() || [];
      const preferred = choosePortugueseVoice(voices);
      setPortugueseVoice(preferred || null);
      const availablePortuguese = [...new Set(voices
        .filter((voice) => voice.lang.toLowerCase() === "pt-pt")
        .map((voice) => voice.name))];
      setVoiceNotice("Vozes pt-PT expostas pelo Safari: " + (availablePortuguese.length ? availablePortuguese.join(", ") : "nenhuma") +
        (preferred ? " · Joaquim selecionável" : " · Joaquim não exposto; será usada a voz predefinida do iPhone"));
    };
    loadVoice();
    window.speechSynthesis?.addEventListener?.("voiceschanged", loadVoice);
    return () => {
      recognition.current?.stop();
      window.speechSynthesis?.cancel();
      window.speechSynthesis?.removeEventListener?.("voiceschanged", loadVoice);
    };
  }, []);

  function startListening() {
    const w = window as any;
    const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
    setError("");
    window.speechSynthesis?.cancel();
    setSpeaking(false);

    if (!Recognition) {
      setVoiceNotice("Ditado por voz: toca no campo de mensagem e usa o microfone do teclado do iPhone. Depois carrega em Enviar.");
      inputRef.current?.focus();
      return;
    }

    const instance: SpeechRecognitionLike = new Recognition();
    instance.lang = "pt-PT";
    instance.interimResults = false;
    instance.continuous = false;
    instance.onresult = (event) => {
      const transcript = Array.from(event.results as ArrayLike<any>)
        .map((result: any) => result[0]?.transcript || "").join(" ").trim();
      if (transcript) {
        setInput((current) => current ? current + " " + transcript : transcript);
        setVoiceNotice("Ditado captado · confirma o texto e carrega em Enviar.");
      }
    };
    instance.onerror = () => {
      setListening(false);
      setVoiceNotice("Não foi possível captar diretamente. Usa o microfone do teclado do iPhone.");
      setError("Verifica a permissão do microfone ou utiliza o ditado do teclado.");
    };
    instance.onend = () => setListening(false);
    recognition.current = instance;
    try {
      instance.start();
      setListening(true);
      setVoiceNotice("A ouvir em português de Portugal…");
    } catch {
      setListening(false);
      setError("O microfone já está a ser utilizado. Tenta novamente.");
    }
  }

  function speak(text: string, force = false) {
    if ((!voiceEnabled && !force) || !("speechSynthesis" in window) || !text.trim()) {
      setSpeaking(false);
      setVoiceNotice("A leitura de voz não está disponível neste navegador.");
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text.trim());
    utteranceRef.current = utterance;
    utterance.lang = "pt-PT";
    utterance.rate = 0.88;
    utterance.pitch = 1;
    const availableVoices = synth.getVoices();
    const preferred = choosePortugueseVoice(availableVoices) || portugueseVoice;
    if (preferred) utterance.voice = preferred;
    setSpeaking(false);
    setVoiceNotice(preferred
      ? "A iniciar leitura com " + preferred.name + "…"
      : "A iniciar leitura com a voz predefinida do iPhone (sem substituir a escolha das Definições)…");
    utterance.onstart = () => {
      setSpeaking(true);
      setVoiceNotice("ALEX está a ler · " + (preferred?.name || "voz predefinida"));
    };
    utterance.onend = () => {
      setSpeaking(false);
      setVoiceNotice("Leitura concluída · voz utilizada: " + (preferred?.name || "voz predefinida do iPhone") + ".");
      utteranceRef.current = null;
    };
    utterance.onerror = (event) => {
      setSpeaking(false);
      setVoiceNotice("Falha de áudio do navegador: " + String(event.error || "erro desconhecido") + ". A síntese foi chamada, mas não reproduziu.");
      utteranceRef.current = null;
    };
    synth.resume();
    synth.speak(utterance);
    synth.resume();
  }  async function runSafeCommand(command: string) {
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
          agent.name + ": implementação " + agent.implementation + " · ligação prevista: " + agent.connection + " · conectividade não verificada · permissões: " + agent.permissions
        ).join("\n");
      } else if (data.command === "status") {
        reply = "Catálogo ALEX (estado de implementação, não de ligação): " + data.summary.total + " agentes; " + data.summary.active + " com implementação ativa; " + data.summary.partial + " parciais; " + data.summary.planned + " planeados.\n" +
          String(data.statusNote || "A conectividade real dos serviços não foi verificada.") + "\n\n" +
          (data.agents || []).map((agent: any) => agent.name + " — implementação " + agent.implementation + " · conectividade não verificada").join("\n");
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
    const pending = pendingIdempotency.current;
    const idempotencyKey = pending?.message === text ? pending.key : crypto.randomUUID();
    pendingIdempotency.current = { message: text, key: idempotencyKey };
    setMessages(next); setInput(""); setBusy(true); setError("");
    try {
      // Use the shared multi-agent planner before the single-intent JARVIS dispatcher.
      // This lets one request coordinate multiple read-only providers safely.
      const planningResponse = await fetch("/api/orchestrator/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: text }),
      });
      const planningData = await planningResponse.json().catch(() => ({}));
      if (!planningResponse.ok || !Array.isArray(planningData.steps)) {
        throw new Error(planningData.error || "O motor central não conseguiu validar o plano.");
      }
      const steps = planningData.steps as Array<{ agent?: string; capability?: string; action?: string; requiresUserConfirmation?: boolean }>;
      if (steps.some((step) => step.requiresUserConfirmation || (step.action !== "read" && steps.length > 1))) {
        const summary = "Plano ALEX (" + steps.length + " passos):\\n" +
          steps.map((step, index) => (index + 1) + ". " + String(step.agent || "ALEX") + " — " + String(step.capability || "capacidade") + (step.action === "read" ? " [leitura]" : " [confirmação necessária]")).join("\\n") +
          "\\n\\nNão executei ações que exigem confirmação.";
        pendingIdempotency.current = null;
        setMessages([...next, { role: "assistant", content: summary, agent: "ALEX Planner" }]);
        speak(summary);
        return;
      }
      if (steps.length > 1) {
        if (steps.some((step) => step.action !== "read")) {
          throw new Error("O plano contém operações que não são apenas de leitura.");
        }
        const executionResponse = await fetch("/api/orchestrator/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
          body: JSON.stringify({ goal: text, idempotencyKey }),
        });
        const executionData = await executionResponse.json().catch(() => ({}));
        if (!executionResponse.ok || executionData.status !== "completed" || !Array.isArray(executionData.results)) {
          throw new Error(executionData.error || executionData.message || "A execução multiagente não foi concluída.");
        }
        const details = executionData.results.map((item: any, index: number) => {
          const payload = item?.result?.payload ?? item?.result ?? {};
          let detail = "";
          if (item.intent === "calendar") {
            const events = Array.isArray(payload.events) ? payload.events : [];
            detail = events.length
              ? events.map((event: any) => "• " + String(event.title || "(Sem título)") + (event.start ? " — " + new Date(event.start).toLocaleString("pt-PT", { dateStyle: "medium", timeStyle: event.start.includes("T") ? "short" : undefined }) : "")).join("\n")
              : "Não existem eventos na agenda no período consultado.";
          } else if (item.intent === "tasks") {
            const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
            detail = tasks.length
              ? tasks.map((task: any) => "• " + String(task.content || "(Sem título)") + (task.due ? " — prazo: " + String(task.due) : "") + (task.priority ? " — prioridade " + String(5 - Number(task.priority)) : "")).join("\n")
              : "Não existem tarefas pendentes no Todoist.";
          } else if (typeof payload.reply === "string") {
            detail = payload.reply;
          } else if (typeof payload.message === "string") {
            detail = payload.message;
          } else {
            detail = "Consulta concluída; não foram devolvidos dados para apresentar.";
          }
          return "Passo " + (index + 1) + " — " + String(item.intent || "agente") + "\n" + detail;
        }).join("\n\n");
        const reply = "Execução multiagente concluída (somente leitura):\n\n" + details;
        pendingIdempotency.current = null;
        setMessages([...next, { role: "assistant", content: reply, agent: "ALEX Multi-Agent" }]);
        speak(reply);
        return;
      }
      const response = await fetch("/api/orchestrate", {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ message: text, messages: next }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível contactar o ALEX.");
      pendingIdempotency.current = null;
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
        <div className="jarvis-status"><i /> INTERFACE JARVIS</div>
      </header>
      <div className="jarvis-layout">
        <aside className="jarvis-side">
          <div className="jarvis-side-label">INTERFACE</div>
          <a className="selected" href="#console">◉　Consola</a>
          <a href="/#agenda">◷　Agenda</a>
          <a href="/#todoist">✓　Tarefas</a>
          <a href="/#integracoes">⌘　Integrações</a>
          <a href="/#historico">≡　Histórico de execuções</a>
          <div className="jarvis-side-foot"><span>CORE VERSION</span><strong>0.1.0 / PREVIEW</strong></div>
        </aside>
        <section className="jarvis-main" id="console">
          <div className="jarvis-heading">
            <div><div className="jarvis-kicker">INTERFACE DE COMANDO E CONTROLO</div><h1>À tua disposição.</h1><p>Voz natural e texto · Português (Portugal)</p></div>
            <a className="back-link" href="/">Painel clássico ↗</a>
          </div>
          <section className="reactor-panel">
            <div className="reactor-grid" />
            <div className={"reactor-core " + (listening ? "is-listening " : "") + (speaking ? "is-speaking" : "")}>
              <div className="reactor-ring ring-one" /><div className="reactor-ring ring-two" />
              <div className="reactor-center"><span>A</span><small>{listening ? "A OUVIR" : speaking ? "A RESPONDER" : busy ? "A PROCESSAR" : "ALEX"}</small></div>
            </div>
            <div className="reactor-caption"><span className="pulse-dot" /> {listening ? "Microfone ativo" : speaking ? "Resposta de voz ativa" : busy ? "A processar pedido" : "Interface pronta · conectividade dos serviços não verificada"}</div>
          </section>
          <div className="jarvis-controls">
            <button type="button" className={listening ? "control-button active" : "control-button"} onClick={() => listening ? recognition.current?.stop() : startListening()} disabled={busy}>
              <span>🎙</span>{listening ? "Parar de ouvir" : "Falar com ALEX"}
            </button>
            <button type="button" className={voiceEnabled ? "control-button secondary active-toggle" : "control-button secondary"} onClick={() => { setVoiceEnabled(!voiceEnabled); if (voiceEnabled) window.speechSynthesis?.cancel(); }}>
              <span>◖</span> Voz {voiceEnabled ? "ativa" : "desativada"}
            </button>
            <button type="button" className="control-button secondary" onClick={() => { const latest = [...messages].reverse().find((message) => message.role === "assistant"); if (latest) { setVoiceEnabled(true); speak(latest.content, true); } }} disabled={!messages.some((message) => message.role === "assistant")}>
              <span>🔊</span> Ouvir última resposta
            </button>
            <button type="button" className="control-button secondary" onClick={() => { setMessages([]); setError(""); window.speechSynthesis?.cancel(); }}>
              <span>↺</span> Limpar conversa
            </button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("agentes")} disabled={busy}>Agentes</button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("estado do sistema")} disabled={busy}>Estado do sistema</button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("ajuda")} disabled={busy}>Ajuda</button>
          </div>
          <p className="jarvis-voice-notice" role="status">{voiceNotice}</p>
          <section className="jarvis-chat">
            <div className="chat-heading"><div><div className="jarvis-kicker">CANAL SEGURO</div><h2>Conversa com ALEX</h2></div><span>SESSÃO PROTEGIDA PELO SERVIDOR</span></div>
            <div className="jarvis-messages" aria-live="polite">
              {messages.length === 0 ? <div className="jarvis-empty"><span>◈</span><strong>Consola preparada</strong><p>Carrega no botão de voz ou escreve uma mensagem para começar.</p></div> : messages.map((message, index) => (
                <article className={"jarvis-message " + message.role} key={index}><small>{message.role === "user" ? "UTILIZADOR" : message.agent ? "ALEX · " + message.agent : "ALEX"}</small><p>{message.content}</p></article>
              ))}
              {busy && <div className="jarvis-thinking"><i /> ALEX está a processar…</div>}
            </div>
            {error && <p className="jarvis-error" role="alert">{error}</p>}
            <form className="jarvis-composer" onSubmit={send}>
              <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Escreve ou dita uma mensagem para o ALEX…" aria-label="Mensagem para o ALEX" />
              <button type="submit" disabled={busy || !input.trim()}>ENVIAR ↗</button>
            </form>
          </section>
          <div className="jarvis-notice"><strong>Voz com custos controlados.</strong> O áudio é captado pelo navegador quando a função está disponível; no Safari do iPhone, se o reconhecimento direto não estiver disponível, utiliza o microfone de ditado do teclado. As respostas são lidas pela voz do dispositivo. O texto segue pela sessão autenticada e pelas proteções já existentes do ALEX. Não é ativado nenhum serviço de voz pago.</div>
        </section>
      </div>
    </main>
  );
}
