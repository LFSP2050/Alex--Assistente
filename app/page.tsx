"use client";

import { FormEvent, useEffect, useState } from "react";

type Message={role:"user"|"assistant";content:string};
type CalendarEvent={id:string;summary?:string;start?:{dateTime?:string;date?:string};end?:{dateTime?:string;date?:string};};

const areas=[
  ["◷","Agenda","Compromissos e turnos","Google Calendar"],
  ["✓","Tarefas","Prioridades e tarefas pendentes","Preparado para integrar"],
  ["€","Finanças","Visão financeira pessoal","Ligação por configurar"],
  ["⌂","Casa","Rotinas e automação doméstica","Em preparação"],
  ["✳","Agentes IA","Ferramentas e agentes conectados","Estrutura inicial"],
  ["⚙","Definições","Integrações e preferências","Em preparação"]
];

function toLocalInput(value?:string){
  if(!value)return "";
  const d=new Date(value);
  if(Number.isNaN(d.getTime()))return "";
  const pad=(n:number)=>String(n).padStart(2,"0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function eventDate(event:CalendarEvent){
  const value=event.start?.dateTime||event.start?.date;
  return value?new Date(value).toLocaleString("pt-PT",{dateStyle:"medium",timeStyle:event.start?.dateTime?"short":undefined}):"Data não indicada";
}

export default function Home(){
  const [messages,setMessages]=useState<Message[]>([]);
  const [input,setInput]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [connected,setConnected]=useState(false);
  const [events,setEvents]=useState<CalendarEvent[]>([]);
  const [calendarBusy,setCalendarBusy]=useState(true);
  const [calendarError,setCalendarError]=useState("");
  const [summary,setSummary]=useState("");
  const [start,setStart]=useState("");
  const [end,setEnd]=useState("");
  const [editing,setEditing]=useState<string|null>(null);
  const [editSummary,setEditSummary]=useState("");
  const [editStart,setEditStart]=useState("");
  const [editEnd,setEditEnd]=useState("");

  async function loadCalendar(){
    setCalendarBusy(true);
    try{
      const res=await fetch("/api/calendar",{cache:"no-store"});
      const data=await res.json();
      if(res.status===401){setConnected(false);setEvents([]);return;}
      if(!res.ok)throw new Error(data.error||"Não foi possível consultar o calendário.");
      setConnected(true);setEvents(data.events||[]);setCalendarError("");
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao carregar calendário.");}
    finally{setCalendarBusy(false);}
  }
  useEffect(()=>{void loadCalendar();},[]);

  async function send(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const text=input.trim();
    if(!text||busy)return;
    const next=[...messages,{role:"user" as const,content:text}];
    setMessages(next);setInput("");setError("");setBusy(true);
    try{
      const res=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({messages:next})});
      const data=await res.json();
      if(!res.ok)throw new Error(data.error||"Não foi possível contactar o ALEX.");
      setMessages([...next,{role:"assistant",content:data.reply}]);
    }catch(err){setError(err instanceof Error?err.message:"Erro de ligação.");}
    finally{setBusy(false);}
  }

  async function createEvent(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setCalendarError("");
    try{
      const res=await fetch("/api/calendar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({summary,start:new Date(start).toISOString(),end:new Date(end).toISOString()})});
      const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível criar o evento.");
      setSummary("");setStart("");setEnd("");await loadCalendar();
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao criar evento.");}
  }

  function beginEdit(event:CalendarEvent){
    setEditing(event.id);setEditSummary(event.summary||"");
    setEditStart(toLocalInput(event.start?.dateTime||event.start?.date));
    setEditEnd(toLocalInput(event.end?.dateTime||event.end?.date));
  }
  async function saveEdit(eventId:string){
    setCalendarError("");
    try{
      const res=await fetch("/api/calendar/"+encodeURIComponent(eventId),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({summary:editSummary,start:editStart?new Date(editStart).toISOString():undefined,end:editEnd?new Date(editEnd).toISOString():undefined})});
      const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível editar o evento.");
      setEditing(null);await loadCalendar();
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao editar evento.");}
  }
  async function deleteEvent(eventId:string){
    setCalendarError("");
    try{
      const res=await fetch("/api/calendar/"+encodeURIComponent(eventId),{method:"DELETE"});
      const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||"Não foi possível eliminar o evento.");
      setEvents(current=>current.filter(event=>event.id!==eventId));
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao eliminar evento.");}
  }
  async function disconnect(){
    await fetch("/api/auth/disconnect",{method:"POST"});
    setConnected(false);setEvents([]);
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
      <header><span className="eyebrow">PAINEL PESSOAL</span><p className="online">● SISTEMA ONLINE</p></header>
      <div className="hero">
        <span className="eyebrow">O TEU ASSISTENTE INTELIGENTE</span>
        <h1>Bom dia.</h1><p>O teu centro de controlo pessoal está pronto.</p>
        <strong className="number">ALEX<br/>01</strong>
      </div>
      <div className="cards">
        {areas.map(a=><article className="card" key={a[1]}><b>{a[0]}</b><h3>{a[1]}</h3><p>{a[2]}</p><small>•　{a[3]}</small></article>)}
      </div>

      <section className="calendar">
        <div className="eyebrow">INTEGRAÇÃO GOOGLE</div>
        <div className="calendar-heading"><h2>Agenda</h2>{connected?<span className="connected">● Google ligado</span>:<a className="connect" href="/api/auth/google">Ligar Google Calendar ↗</a>}</div>
        {!connected?<p className="footnote">Liga a tua conta Google para consultar, criar, editar e eliminar eventos diretamente no ALEX.</p>:<>
          <div className="calendar-toolbar"><p>Eventos do teu calendário principal</p><button type="button" className="secondary" onClick={()=>void loadCalendar()}>Atualizar</button><button type="button" className="secondary" onClick={()=>void disconnect()}>Desligar Google</button></div>
          <form className="event-form" onSubmit={createEvent}>
            <input value={summary} onChange={e=>setSummary(e.target.value)} placeholder="Título do evento" aria-label="Título do evento" required/>
            <label>Início<input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)} required/></label>
            <label>Fim<input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)} required/></label>
            <button disabled={!summary.trim()||!start||!end}>Criar evento +</button>
          </form>
          {calendarBusy?<p className="pending">A carregar eventos…</p>:events.length===0?<p className="empty calendar-empty">Não existem eventos futuros neste calendário.</p>:<div className="event-list">
            {events.map(event=><article className="event" key={event.id}>
              {editing===event.id?<div className="edit-event">
                <input value={editSummary} onChange={e=>setEditSummary(e.target.value)} aria-label="Editar título"/>
                <label>Início<input type="datetime-local" value={editStart} onChange={e=>setEditStart(e.target.value)}/></label>
                <label>Fim<input type="datetime-local" value={editEnd} onChange={e=>setEditEnd(e.target.value)}/></label>
                <div className="event-actions"><button type="button" onClick={()=>void saveEdit(event.id)}>Guardar</button><button type="button" className="secondary" onClick={()=>setEditing(null)}>Cancelar</button></div>
              </div>:<>
                <div><h3>{event.summary||"(Sem título)"}</h3><p>{eventDate(event)}</p></div>
                <div className="event-actions"><button type="button" className="secondary" onClick={()=>beginEdit(event)}>Editar</button><button type="button" className="danger" onClick={()=>void deleteEvent(event.id)}>Eliminar</button></div>
              </>}
            </article>)}
          </div>}
          <p className="footnote">As alterações feitas aqui são aplicadas diretamente ao Google Calendar.</p>
        </>}
        {calendarError&&<p className="error">{calendarError}</p>}
      </section>

      <section className="chat">
        <div className="eyebrow">ASSISTENTE INTELIGENTE</div>
        <div className="chatTitle"><h2>Fala com o ALEX</h2><span>●　Gemini ligado</span></div>
        <div className="conversation">
          {messages.length===0?<div className="empty">Escreve uma mensagem para começares a conversar com o ALEX.</div>:messages.map((m,i)=><div className={"bubble "+m.role} key={i}><small>{m.role==="user"?"TU":"ALEX"}</small><p>{m.content}</p></div>)}
          {busy&&<p className="pending">ALEX está a pensar…</p>}{error&&<p className="error">{error}</p>}
        </div>
        <form onSubmit={send}><input value={input} onChange={e=>setInput(e.target.value)} placeholder="Escreve uma mensagem ao ALEX..." aria-label="Mensagem"/><button disabled={busy||!input.trim()}>{busy?"A enviar…":"Enviar ↗"}</button></form>
        <p className="footnote">O ALEX utiliza Gemini. A integração Google Calendar permite gerir os eventos do calendário principal.</p>
      </section>
    </section>
  </main>
}
