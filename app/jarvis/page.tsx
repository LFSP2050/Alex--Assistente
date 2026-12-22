"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import "./jarvis.css";

type Message = { role: "user" | "assistant"; content: string; agent?: string };
type DevResult = { taskId?: string; status?: string; step?: number; branch?: string; result?: string; error?: string; pendingApproval?: unknown; messages?: Array<{role:string;content?:string;toolCalls?:Array<{name:string}>}> };
type SpeechRecognitionLike = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((event: any) => void) | null; onerror: (() => void) | null;
  onend: (() => void) | null; start: () => void; stop: () => void;
};

export default function JarvisPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [mode,setMode]=useState<"chat"|"development">("chat");
  const [devTaskId,setDevTaskId]=useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [error, setError] = useState("");
  const [voiceNotice, setVoiceNotice] = useState("Voz natural · Português (Portugal) · ativação manual");
  const [portugueseVoice, setPortugueseVoice] = useState<SpeechSynthesisVoice | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingIdempotency = useRef<{ message: string; key: string } | null>(null);

  useEffect(() => {
    const params=new URLSearchParams(window.location.search);
    const id=params.get("taskId")||localStorage.getItem("alex-development-task-id")||"";
    if(id && /^[A-Za-z0-9_-]{16,64}$/.test(id)){
      setDevTaskId(id);
      void fetch(`/api/development-agent?taskId=${encodeURIComponent(id)}`,{cache:"no-store"})
        .then(async response=>{const data:DevResult=await response.json();if(!response.ok)throw new Error(data.error||"Não foi possível recuperar a tarefa.");setMode("development");setMessages(current=>[...current,{role:"assistant",agent:"ALEX · Desenvolvimento",content:`Tarefa recuperada · estado: ${data.status||"desconhecido"} · passo: ${data.step??0}\n${data.result||data.error||"Podes continuar a partir daqui."}`}]);})
        .catch(error=>setMessages(current=>[...current,{role:"assistant",agent:"ALEX · Desenvolvimento",content:error instanceof Error?error.message:"Falha ao recuperar tarefa."}]));
    }
  },[]);

  useEffect(() => {
    const loadVoice = () => {
      const voices = window.speechSynthesis?.getVoices() || [];
      const preferred = voices.find((voice) => voice.lang.toLowerCase() === "pt-pt")
        || voices.find((voice) => voice.lang.toLowerCase().startsWith("pt"));
      setPortugueseVoice(preferred || null);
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

  function speak(text: string) {
    if (!voiceEnabled || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "pt-PT";
    if (portugueseVoice) utterance.voice = portugueseVoice;
    utterance.rate = 1;
    utterance.pitch = 1;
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
    const text=input.trim();
    if(!text||busy)return;
    const next=[...messages,{role:"user" as const,content:text}];
    setMessages(next);setInput("");setBusy(true);setError("");
    try{
      if(mode==="development"){
        const taskId=devTaskId||crypto.randomUUID().replace(/-/g,"");
        const response=await fetch("/api/development-agent",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({taskId,prompt:text,resume:Boolean(devTaskId)}),cache:"no-store"});
        const data:DevResult=await response.json();
        if(!response.ok)throw new Error(data.error||"Não foi possível executar o desenvolvimento.");
        setDevTaskId(taskId);localStorage.setItem("alex-development-task-id",taskId);
        const summary=["Desenvolvimento ALEX · "+(data.status||"estado desconhecido"),"Passo: "+(data.step??0)+" · Branch: "+(data.branch||"não indicada"),data.result||"",data.pendingApproval?"A tarefa aguarda uma aprovação.":"",data.error?"Erro: "+data.error:""].filter(Boolean).join("\n");
        setMessages([...next,{role:"assistant",agent:"ALEX · Desenvolvimento",content:summary}]);speak(summary);
      }else{
        const pending=pendingIdempotency.current;
        const idempotencyKey=pending?.message===text?pending.key:crypto.randomUUID();
        pendingIdempotency.current={message:text,key:idempotencyKey};
        const response=await fetch("/api/orchestrate",{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":idempotencyKey},body:JSON.stringify({message:text,messages:next})});
        const data=await response.json();if(!response.ok)throw new Error(data.error||"Não foi possível contactar o ALEX.");
        pendingIdempotency.current=null;
        const reply=String(data.reply||"Não recebi uma resposta válida.");
        setMessages([...next,{role:"assistant",content:reply,agent:typeof data.agent==="string"?data.agent:"ALEX"}]);speak(reply);
      }
    }catch(cause){setError(cause instanceof Error?cause.message:"Erro de ligação.");}
    finally{setBusy(false);}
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
            <div><div className="jarvis-kicker">CENTRO DE COMANDO</div><h1>ALEX</h1><p>Uma conversa para tudo · Português (Portugal)</p></div>
            <a className="back-link" href="/">Painel clássico ↗</a>
          </div>
          <section className="reactor-panel compact-reactor">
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
            <button type="button" className="control-button secondary" onClick={() => { setMessages([]); setError(""); window.speechSynthesis?.cancel(); }}>
              <span>↺</span> Limpar conversa
            </button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("agentes")} disabled={busy}>Agentes</button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("estado do sistema")} disabled={busy}>Estado do sistema</button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("ajuda")} disabled={busy}>Ajuda</button>
          </div>
          <p className="jarvis-voice-notice" role="status">{voiceNotice}</p>
          <section className="jarvis-chat">
            <div className="chat-heading"><div><div className="jarvis-kicker">CANAL ÚNICO</div><h2>{mode==="development"?"Desenvolvimento ALEX":"Conversa com ALEX"}</h2><div className="mode-switcher"><button type="button" className={mode==="chat"?"mode-choice active":"mode-choice"} onClick={()=>setMode("chat")}>Assistente</button><button type="button" className={mode==="development"?"mode-choice active":"mode-choice"} onClick={()=>setMode("development")}>Desenvolver ALEX</button>{mode==="development"&&<button type="button" className="mode-choice reset" onClick={()=>{setDevTaskId("");localStorage.removeItem("alex-development-task-id");}}>Nova tarefa</button>}</div></div><span>SESSÃO PROTEGIDA PELO SERVIDOR</span></div>
            <div className="jarvis-messages" aria-live="polite">
              {messages.length === 0 ? <div className="jarvis-empty"><span>◈</span><strong>Consola preparada</strong><p>Escolhe Assistente ou Desenvolver ALEX e escreve aqui. As respostas e o progresso ficam nesta conversa.</p></div> : messages.map((message, index) => (
                <article className={"jarvis-message " + message.role} key={index}><small>{message.role === "user" ? "UTILIZADOR" : message.agent ? "ALEX · " + message.agent : "ALEX"}</small><p>{message.content}</p></article>
              ))}
              {busy && <div className="jarvis-thinking"><i /> ALEX está a processar…</div>}
            </div>
            {error && <p className="jarvis-error" role="alert">{error}</p>}
            <form className="jarvis-composer" onSubmit={send}>
              <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} placeholder={mode==="development"?"Descreve o que queres criar, corrigir ou melhorar no ALEX…":"Escreve ou dita uma mensagem para o ALEX…"} aria-label="Mensagem para o ALEX" />
              <button type="submit" disabled={busy || !input.trim()}>ENVIAR ↗</button>
            </form>
          </section>
          <div className="jarvis-notice"><strong>Voz com custos controlados.</strong> O áudio é captado pelo navegador quando a função está disponível; no Safari do iPhone, se o reconhecimento direto não estiver disponível, utiliza o microfone de ditado do teclado. As respostas são lidas pela voz do dispositivo. O texto segue pela sessão autenticada e pelas proteções já existentes do ALEX. Não é ativado nenhum serviço de voz pago.</div>
        </section>
      </div>
    </main>
  );
}
