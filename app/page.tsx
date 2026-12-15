"use client";

import { FormEvent, useState } from "react";

type Message={role:"user"|"assistant";content:string};

const areas=[
  ["◷","Agenda","Compromissos e turnos","Ligação por configurar"],
  ["✓","Tarefas","Prioridades e tarefas pendentes","Preparado para integrar"],
  ["€","Finanças","Visão financeira pessoal","Ligação por configurar"],
  ["⌂","Casa","Rotinas e automação doméstica","Em preparação"],
  ["✳","Agentes IA","Ferramentas e agentes conectados","Estrutura inicial"],
  ["⚙","Definições","Integrações e preferências","Em preparação"]
];

export default function Home(){
  const [messages,setMessages]=useState<Message[]>([]);
  const [input,setInput]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");

  async function send(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const text=input.trim();
    if(!text||busy)return;
    const next=[...messages,{role:"user" as const,content:text}];
    setMessages(next);
    setInput("");
    setError("");
    setBusy(true);
    try{
      const res=await fetch("/api/chat",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({messages:next})
      });
      const data=await res.json();
      if(!res.ok)throw new Error(data.error||"Não foi possível contactar o ALEX.");
      setMessages([...next,{role:"assistant",content:data.reply}]);
    }catch(err){
      setError(err instanceof Error?err.message:"Erro de ligação.");
    }finally{
      setBusy(false);
    }
  }

  return <main className="shell">
    <aside className="sidebar">
      <div className="brand"><b>A</b><span>ALEX<small>ASSISTENTE PESSOAL</small></span></div>
      <p className="eyebrow">CENTRO DE CONTROLO</p>
      {["Visão geral","Agenda","Tarefas","Finanças","Casa","Agentes IA"].map((x,i)=>
        <div className={"nav "+(!i?"active":"")} key={x}>{["▣","◷","✓","€","⌂","✳"][i]}　{x}</div>
      )}
    </aside>
    <section className="content">
      <header>
        <span className="eyebrow">PAINEL PESSOAL</span>
        <p className="online">● SISTEMA ONLINE</p>
      </header>
      <div className="hero">
        <span className="eyebrow">O TEU ASSISTENTE INTELIGENTE</span>
        <h1>Bom dia.</h1>
        <p>O teu centro de controlo pessoal está pronto.</p>
        <strong className="number">ALEX<br/>01</strong>
      </div>
      <div className="cards">
        {areas.map(a=>
          <article className="card" key={a[1]}>
            <b>{a[0]}</b>
            <h3>{a[1]}</h3>
            <p>{a[2]}</p>
            <small>•　{a[3]}</small>
          </article>
        )}
      </div>
      <section className="chat">
        <div className="eyebrow">ASSISTENTE INTELIGENTE</div>
        <div className="chatTitle">
          <h2>Fala com o ALEX</h2>
          <span>●　Gemini ligado</span>
        </div>
        <div className="conversation">
          {messages.length===0
            ?<div className="empty">Escreve uma mensagem para começares a conversar com o ALEX.</div>
            :messages.map((m,i)=>
              <div className={"bubble "+m.role} key={i}>
                <small>{m.role==="user"?"TU":"ALEX"}</small>
                <p>{m.content}</p>
              </div>
            )}
          {busy&&<p className="pending">ALEX está a pensar…</p>}
          {error&&<p className="error">{error}</p>}
        </div>
        <form onSubmit={send}>
          <input value={input} onChange={e=>setInput(e.target.value)} placeholder="Escreve uma mensagem ao ALEX..." aria-label="Mensagem"/>
          <button disabled={busy||!input.trim()}>{busy?"A enviar…":"Enviar ↗"}</button>
        </form>
        <p className="footnote">O ALEX utiliza Gemini. As integrações com calendário, finanças e agentes serão ligadas por etapas.</p>
      </section>
    </section>
  </main>
}