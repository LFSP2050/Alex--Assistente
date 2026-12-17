"use client";

import { FormEvent, useEffect, useState } from "react";
import FirecrawlSearch from "./components/FirecrawlSearch";
import AgentRegistry from "./components/AgentRegistry";
import BankingManager from "./components/BankingManager";

type Message={role:"user"|"assistant";content:string};
type CalendarEvent={id:string;summary?:string;start?:{dateTime?:string;date?:string};end?:{dateTime?:string;date?:string};};
type RescheduleAlert={taskId:string;title:string;previousDue:string;firstDetectedAt:string;lastDetectedAt:string;};

const areas=[
  ["◷","Agenda","Compromissos e turnos","Google Calendar"],
  ["✓","Tarefas","Prioridades e tarefas pendentes","Preparado para integrar"],
  ["€","Finanças","Saldos e movimentos bancários","Open Banking"],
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
  const [tasks,setTasks]=useState<any[]>([]);
  const [taskTitle,setTaskTitle]=useState("");
  const [taskCategory,setTaskCategory]=useState("simple");
  const [taskDue,setTaskDue]=useState("");
  const [taskBusy,setTaskBusy]=useState(false);
  const [sessionPersisted,setSessionPersisted]=useState<boolean|null>(null);
  const [todoistConnected,setTodoistConnected]=useState(false);
  const [todoistTasks,setTodoistTasks]=useState<any[]>([]);
  const [todoistTitle,setTodoistTitle]=useState("");
  const [todoistDue,setTodoistDue]=useState("");
  const [todoistBusy,setTodoistBusy]=useState(false);
  const [rescheduleAlerts,setRescheduleAlerts]=useState<RescheduleAlert[]>([]);
  const [pushSupported,setPushSupported]=useState(false);
  const [pushEnabled,setPushEnabled]=useState(false);
  const [pushBusy,setPushBusy]=useState(false);
  const [pushMessage,setPushMessage]=useState("");
  function decodeVapidKey(value:string){
    const padding="=".repeat((4-value.length%4)%4);
    const raw=window.atob((value+padding).replace(/-/g,"+").replace(/_/g,"/"));
    return Uint8Array.from(raw,c=>c.charCodeAt(0));
  }
  useEffect(()=>{
    const supported="serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setPushSupported(supported);
    if(supported) void navigator.serviceWorker.register("/sw.js").then(async registration=>{
      setPushEnabled(Boolean(await registration.pushManager.getSubscription()));
    }).catch(()=>setPushMessage("Não foi possível preparar as notificações neste navegador."));
  },[]);
  async function enablePush(){
    setPushBusy(true);setPushMessage("");
    try{
      if(!pushSupported)throw new Error("Este navegador não suporta notificações push.");
      const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone=(navigator as Navigator & {standalone?:boolean}).standalone || window.matchMedia("(display-mode: standalone)").matches;
      if(isIOS&&!standalone)throw new Error("No iPhone, adiciona primeiro o ALEX ao ecrã principal: Safari → Partilhar → Adicionar ao ecrã principal. Depois abre a aplicação pelo novo ícone.");
      const permission=await Notification.requestPermission();
      if(permission!=="granted")throw new Error("As notificações não foram autorizadas nas definições do iPhone.");
      const keyResponse=await fetch("/api/push/key",{cache:"no-store"});
      const keyData=await keyResponse.json();
      if(!keyResponse.ok)throw new Error(keyData.error||"As notificações ainda não estão configuradas no servidor.");
      const registration=await navigator.serviceWorker.register("/sw.js");
      const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeVapidKey(keyData.publicKey)});
      const saved=await fetch("/api/push/subscribe",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(subscription)});
      const savedData=await saved.json();
      if(!saved.ok)throw new Error(savedData.error||"Não foi possível guardar este iPhone.");
      setPushEnabled(true);setPushMessage("Este iPhone ficou ligado às notificações do ALEX.");
    }catch(err){setPushMessage(err instanceof Error?err.message:"Não foi possível ativar as notificações.");}
    finally{setPushBusy(false);}
  }
  async function sendPushTest(){
    setPushBusy(true);setPushMessage("");
    try{
      const response=await fetch("/api/push/test",{method:"POST"});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"Falha no envio.");
      setPushMessage("Notificação enviada. Verifica o ecrã do iPhone.");
    }catch(err){setPushMessage(err instanceof Error?err.message:"Não foi possível enviar a notificação.");}
    finally{setPushBusy(false);}
  }

  async function loadCalendar(){
    setCalendarBusy(true);
    try{
      const res=await fetch("/api/calendar",{cache:"no-store"});
      const data=await res.json();
      if(res.status===401){setConnected(false);setEvents([]);return;}
      if(!res.ok)throw new Error(data.error||"Não foi possível consultar o calendário.");
      setConnected(true);setEvents(data.events||[]);setCalendarError("");
      const persisted=await fetch("/api/auth/persist",{method:"POST"});
      if(!persisted.ok){const saved=await persisted.json().catch(()=>({}));setSessionPersisted(false);setCalendarError(saved.error||"A ligação Google ainda não ficou disponível para as tarefas automáticas.");}
      else {
        const status=await fetch("/api/auth/status",{cache:"no-store"});
        const saved=await status.json().catch(()=>({}));
        setSessionPersisted(status.ok && saved.persistent===true);
        if(!status.ok || saved.persistent!==true)setCalendarError(saved.error||"A ligação Google ainda não ficou guardada para as tarefas automáticas.");
      }
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao carregar calendário.");}
    finally{setCalendarBusy(false);}
  }
  async function loadTasks(){try{const res=await fetch("/api/tasks",{cache:"no-store"});const data=await res.json();if(res.ok)setTasks(data.tasks||[]);}catch{}}
  async function loadTodoist(){try{const status=await fetch("/api/todoist/status",{cache:"no-store"});if(!status.ok){setTodoistConnected(false);setTodoistTasks([]);setRescheduleAlerts([]);return;}const data=await fetch("/api/todoist/tasks",{cache:"no-store"});const result=await data.json();if(data.ok){setTodoistConnected(true);setTodoistTasks(result.tasks||[]);const alerts=await fetch("/api/todoist/reschedule-alerts",{cache:"no-store"});const alertData=await alerts.json().catch(()=>({}));if(alerts.ok)setRescheduleAlerts(alertData.alerts||[]);}}catch{setTodoistConnected(false);}}
  useEffect(()=>{void loadCalendar();void loadTasks();void loadTodoist();},[]);
  async function disconnectTodoist(){if(!window.confirm("Desligar o Todoist do ALEX neste espaço? A autorização na conta Todoist pode continuar ativa."))return;try{const res=await fetch("/api/auth/todoist/disconnect",{method:"POST"});const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível desligar o Todoist.");setTodoistConnected(false);setTodoistTasks([]);setRescheduleAlerts([]);setCalendarError(data.message||"Todoist desligado.");}catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao desligar Todoist.");}}

  async function createTodoistTask(e:FormEvent<HTMLFormElement>){e.preventDefault();setTodoistBusy(true);setCalendarError("");try{const res=await fetch("/api/todoist/tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({content:todoistTitle,dueString:todoistDue||undefined})});const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível criar a tarefa no Todoist.");setTodoistTitle("");setTodoistDue("");await loadTodoist();}catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao criar tarefa no Todoist.");}finally{setTodoistBusy(false);}}
  async function createTask(e:FormEvent<HTMLFormElement>){e.preventDefault();setTaskBusy(true);setCalendarError("");try{const res=await fetch("/api/tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:taskTitle,category:taskCategory,due:new Date(taskDue).toISOString()})});const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível criar a tarefa.");setTaskTitle("");setTaskDue("");await loadTasks();}catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao criar tarefa.");}finally{setTaskBusy(false);}}

  async function completeTask(taskId:string){
    setCalendarError("");
    try{
      const res=await fetch("/api/tasks/"+encodeURIComponent(taskId),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:"completed"})});
      const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível concluir a tarefa.");
      await loadTasks();
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao concluir tarefa.");}
  }

  async function send(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const text=input.trim();
    if(!text||busy)return;
    const next=[...messages,{role:"user" as const,content:text}];
    setMessages(next);setInput("");setError("");setBusy(true);
    try{
      let routingNote="";
      const shouldRouteToAgents=/\b(google calendar|calend[aá]rio|agenda|compromissos?|eventos?|turnos?|todoist|tarefas?|pesquis(?:a|ar|e)|procura(?:r)?(?:\s+(?:na|no)\s+(?:web|internet))?|na web|na internet|reagend(?:a|ar)|cria(?:r)?\s+(?:uma?\s+)?tarefa|adiciona(?:r)?\s+(?:uma?\s+)?tarefa|conclui(?:r)?\s+(?:uma?\s+)?tarefa|atualiza(?:r)?\s+(?:uma?\s+)?tarefa)\b/i.test(text);
      if(shouldRouteToAgents){
        try{
          const planResponse=await fetch("/api/orchestrator/plan",{
            method:"POST",
            headers:{"Content-Type":"application/json"},
            body:JSON.stringify({message:text}),
            cache:"no-store"
          });
          const planData=await planResponse.json().catch(()=>({}));
          if(planResponse.ok&&planData.plan){
            const plan=planData.plan;
            const agents=Array.isArray(plan.agents)?plan.agents.map((agent:any)=>agent.name).filter(Boolean):[];
            const steps=Array.isArray(plan.steps)?plan.steps:[];
            const executionLines:string[]=[];
            for(const step of steps){
              if(step.operation!=="read"||step.executionAvailable!==true||step.status!=="ready")continue;
              if(step.agentId==="firecrawl"&&!window.confirm("O ALEX pretende pesquisar na Web com Firecrawl. Esta ação pode consumir cerca de 2 créditos. Queres autorizar esta pesquisa agora?")){
                executionLines.push("Firecrawl: pesquisa cancelada; não foram consumidos créditos nesta etapa.");
                continue;
              }
              try{
                const executionResponse=await fetch("/api/orchestrator/execute",{
                  method:"POST",
                  headers:{"Content-Type":"application/json"},
                  body:JSON.stringify({
                    agentId:step.agentId,
                    operation:"read",
                    taskId:plan.taskId,
                    taskToken:step.agentId==="firecrawl"?plan.taskToken:undefined,
                    query:step.agentId==="firecrawl"?step.objective:undefined
                  }),
                  cache:"no-store"
                });
                const executionData=await executionResponse.json().catch(()=>({}));
                if(!executionResponse.ok)throw new Error(executionData.error||"Falha na execução.");
                if(step.agentId==="google-calendar"){
                  const events=Array.isArray(executionData.events)?executionData.events:[];
                  executionLines.push(`Google Calendar: ${events.length} evento(s) consultado(s).`);
                  for(const event of events.slice(0,8)){
                    const when=event.start?new Date(event.start).toLocaleString("pt-PT",{dateStyle:"medium",timeStyle:event.start.includes("T")?"short":undefined}):"sem data";
                    executionLines.push(`• ${event.summary} — ${when}`);
                  }
                }else if(step.agentId==="todoist"){
                  const tasks=Array.isArray(executionData.tasks)?executionData.tasks:[];
                  executionLines.push(`Todoist: ${tasks.length} tarefa(s) consultada(s).`);
                  for(const task of tasks.slice(0,8)){
                    executionLines.push(`• ${task.content}${task.due?` — prazo: ${task.due}`:""}${task.isCompleted?" (concluída)":""}`);
                  }
                }else if(step.agentId==="firecrawl"){
                  const results=Array.isArray(executionData.results)?executionData.results:[];
                  executionLines.push(`Firecrawl: ${results.length} resultado(s) de pesquisa; custo estimado ${executionData.credits?.estimated??"não indicado"} crédito(s).`);
                  for(const result of results.slice(0,5))executionLines.push(`• ${result.title}: ${result.url}`);
                }
              }catch(executionError){
                executionLines.push(`${step.agentName||step.agentId}: não foi possível executar a leitura — ${executionError instanceof Error?executionError.message:"erro desconhecido"}`);
              }
            }
            const stepLines=steps.map((step:any,index:number)=>
              `${index+1}. ${step.agentName}: ${step.objective} [${step.status}]`
            );
            routingNote=[
              "Encaminhamento interno do ALEX:",
              plan.summary||"Plano preparado.",
              agents.length?`Agentes selecionados: ${agents.join(", ")}.`:"Não foi selecionado nenhum agente.",
              ...stepLines,
              ...executionLines,
              plan.requiresConfirmation?"As operações de escrita continuam pendentes de confirmação e não foram executadas.":"",
              executionLines.some(line=>line.startsWith("Firecrawl: pesquisa cancelada"))?"A pesquisa externa não foi executada.":executionLines.length?"Estado: operações de leitura executadas; nenhuma alteração externa foi feita.":"Estado: apenas planeamento; não havia passos de leitura executáveis."
            ].filter(Boolean).join("\n");
          }else if(planResponse.status===401){
            routingNote="O encaminhamento automático não ficou disponível porque é necessária uma sessão Google ou Todoist válida. A conversa Gemini continua normalmente.";
          }else{
            routingNote=planData.error||"O planeador não conseguiu preparar o encaminhamento. A conversa Gemini continua normalmente.";
          }
        }catch{
          routingNote="O encaminhamento automático não ficou disponível nesta tentativa. A conversa Gemini continua normalmente.";
        }
      }
      const res=await fetch("/api/chat",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({messages:next})
      });
      const data=await res.json();
      if(!res.ok)throw new Error(data.error||"Não foi possível contactar o ALEX.");
      const finalReply=routingNote?`${data.reply}\n\n---\n${routingNote}`:data.reply;
      setMessages([...next,{role:"assistant",content:finalReply}]);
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

      <BankingManager />

      <section className="calendar integrations" id="integracoes">
        <div className="eyebrow">CENTRAL DE INTEGRAÇÕES</div>
        <div className="calendar-heading"><h2>Serviços e agentes</h2><span className="connected">Estado das ligações</span></div>
        <p className="footnote">Aqui podes acompanhar os serviços que o ALEX já utiliza e identificar as próximas integrações. Só são apresentados como ligados os serviços com ligação ativa nesta sessão.</p>
        <div className="integration-grid">
          <article className="integration-card">
            <div className="integration-top"><span className="integration-icon">G</span><span className={connected?"integration-status active":"integration-status pending"}>{connected?"Ligado":"Desligado"}</span></div>
            <h3>Google Calendar</h3><p>Agenda, turnos e compromissos.</p>
            {connected?<a href="#agenda" className="integration-action">Gerir ligação ↗</a>:<a href="/api/auth/google" className="integration-action">Ligar conta ↗</a>}
          </article>
          <article className="integration-card">
            <div className="integration-top"><span className="integration-icon">✓</span><span className={todoistConnected?"integration-status active":"integration-status pending"}>{todoistConnected?"Ligado":"Desligado"}</span></div>
            <h3>Todoist</h3><p>Tarefas, prioridades e prazos.</p>
            {todoistConnected?<a href="#todoist" className="integration-action">Ver tarefas ↗</a>:<a href="/api/auth/todoist" className="integration-action">Ligar conta ↗</a>}
          </article>
          <article className="integration-card">
            <div className="integration-top"><span className="integration-icon">✳</span><span className="integration-status active">Ligado</span></div>
            <h3>Gemini</h3><p>Motor de conversação do ALEX.</p><a href="#chat" className="integration-action">Abrir assistente ↗</a>
          </article>
          <article className="integration-card">
            <div className="integration-top"><span className="integration-icon">⌁</span><span className={pushEnabled?"integration-status active":"integration-status pending"}>{pushEnabled?"Ligado":"Por ativar"}</span></div>
            <h3>Notificações iPhone</h3><p>Alertas push e lembretes automáticos.</p><a href="#notificacoes" className="integration-action">Gerir notificações ↗</a>
          </article>
        </div>
        <div className="integration-next">
          <strong>Próximas integrações</strong>
          <div><span>Home Assistant</span><small>Automação da casa · por configurar</small></div>
          <div><span>Firecrawl / TinyFish</span><small>Pesquisa e execução web · por integrar</small></div>
          <div><span>Outros agentes de IA</span><small>Catálogo e encaminhamento de tarefas · fase seguinte</small></div>
        </div>
      </section>

      <AgentRegistry />

      <FirecrawlSearch />

      <section className="calendar tasks" id="todoist">
        <div className="eyebrow">FONTE PRINCIPAL DE TAREFAS</div>
        <div className="calendar-heading"><h2>Todoist</h2>{todoistConnected?<><span className="connected">● Todoist ligado</span><button type="button" className="secondary" onClick={()=>void disconnectTodoist()}>Desligar Todoist</button></>:<a className="connect" href="/api/auth/todoist">Ligar Todoist ↗</a>}</div>
        <p className="footnote">O Todoist é a base principal das tarefas. O ALEX cruza os prazos com o Google Calendar e, quando uma tarefa fica atrasada, procura um intervalo livre para a reagendar diretamente no Todoist — sem criar eventos duplicados.</p>
        {todoistConnected&&rescheduleAlerts.length>0&&<div className="no-slot-alert" role="alert">
          <div className="no-slot-heading"><strong>É necessária a tua decisão</strong><span>{rescheduleAlerts.length} tarefa(s) sem horário livre</span></div>
          <p>O ALEX não encontrou um intervalo disponível nos próximos 30 dias. As tarefas continuam no Todoist e os prazos não foram alterados.</p>
          {rescheduleAlerts.map(alert=><article className="no-slot-item" key={alert.taskId}>
            <div><h3>{alert.title}</h3><p>Prazo anterior: {alert.previousDue?new Date(alert.previousDue).toLocaleString("pt-PT",{dateStyle:"medium",timeStyle:alert.previousDue.includes("T")?"short":undefined}):"Não indicado"}</p></div>
            <a className="connect" href={"https://app.todoist.com/app/task/"+alert.taskId} target="_blank" rel="noreferrer">Escolher prazo no Todoist ↗</a>
          </article>)}
          <p className="no-slot-help">Define um novo prazo no Todoist ou liberta espaço na agenda. O ALEX voltará a verificar as tarefas automaticamente.</p>
        </div>}
        {todoistConnected&&<><form className="event-form" onSubmit={createTodoistTask}><input value={todoistTitle} onChange={e=>setTodoistTitle(e.target.value)} placeholder="Nova tarefa no Todoist" aria-label="Nova tarefa" required/><label>Quando (opcional)<input value={todoistDue} onChange={e=>setTodoistDue(e.target.value)} placeholder="ex.: amanhã às 10:00"/></label><button disabled={todoistBusy||!todoistTitle.trim()}>{todoistBusy?"A guardar…":"Adicionar ao Todoist +"}</button></form><div className="event-list">{todoistTasks.map(task=><article className="event" key={task.id}><div><h3>{task.content}</h3><p>{task.due?.datetime?new Date(task.due.datetime).toLocaleString("pt-PT",{dateStyle:"medium",timeStyle:"short"}):task.due?.date||task.dueDate||"Sem data"} · {task.priority===4?"Prioridade 1":task.priority===3?"Prioridade 2":task.priority===2?"Prioridade 3":"Prioridade normal"}</p></div><a className="connect" href={"https://app.todoist.com/app/task/"+task.id} target="_blank" rel="noreferrer">Abrir ↗</a></article>)}</div></>}
      </section>

      <section className="calendar tasks">
        <div className="eyebrow">GESTÃO INTELIGENTE</div>
        <div className="calendar-heading"><h2>Lembretes no calendário</h2><span className="connected">{tasks.length} lembretes ativos</span></div>
        <p className="footnote">Estes são blocos de lembrete criados anteriormente no Google Calendar. As novas tarefas passam a ser guardadas no Todoist.</p>
        {connected&&<p className={sessionPersisted===true?"connected":"pending"}>{sessionPersisted===true?"● Ligação segura guardada — tarefas automáticas ativas.":sessionPersisted===false?"○ Ligação ainda não guardada para execução automática.":"A confirmar armazenamento seguro da ligação…"}</p>}
        {connected?<form className="event-form" onSubmit={createTask}>
          <input value={taskTitle} onChange={e=>setTaskTitle(e.target.value)} placeholder="O que tens de fazer?" aria-label="Nome da tarefa" required/>
          <label>Categoria<select value={taskCategory} onChange={e=>setTaskCategory(e.target.value)}><option value="simple">Tarefa simples — 30 min antes</option><option value="important">Importante — 24 h e 2 h antes</option><option value="meeting">Consulta / reunião — 24 h e 1 h antes</option><option value="shift">Turno — 1 h antes</option></select></label>
          <label>Data e hora<input type="datetime-local" value={taskDue} onChange={e=>setTaskDue(e.target.value)} required/></label>
          <button disabled={taskBusy||!taskTitle.trim()||!taskDue}>{taskBusy?"A guardar…":"Adicionar tarefa +"}</button>
        </form>:<p className="footnote">Liga primeiro o Google Calendar para guardar tarefas.</p>}
        <div className="event-list">{tasks.map(task=><article className="event" key={task.id}><div><h3>{task.extendedProperties?.private?.originalTitle||task.summary}</h3><p>{eventDate(task)} · {task.extendedProperties?.private?.category||"Tarefa"}{task.extendedProperties?.private?.rescheduleCount?" · Reagendada automaticamente":""}</p></div><div className="event-actions"><button type="button" className="secondary" onClick={()=>void completeTask(task.id)}>Concluir</button><a className="connect" href={task.htmlLink} target="_blank" rel="noreferrer">Abrir ↗</a></div></article>)}</div>
        <p className="footnote">O ALEX verifica as tarefas do Todoist a cada 15 minutos. Se uma tarefa não recorrente ficar atrasada, procura o próximo intervalo livre entre as 08:00 e as 21:00 e atualiza o prazo no próprio Todoist. As tarefas recorrentes e os eventos existentes não são alterados.</p>
      </section>

      <section className="calendar" id="agenda">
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

      <section className="calendar push-panel" id="notificacoes">
        <div className="eyebrow">NOTIFICAÇÕES NO IPHONE</div>
        <div className="calendar-heading"><h2>Alertas do ALEX</h2><span className={pushEnabled?"connected":"pending"}>{pushEnabled?"● Notificações ativas":"○ Ainda não ativadas"}</span></div>
        <p className="footnote">Recebe alertas do ALEX mesmo quando não tens a aplicação aberta. No iPhone, é necessário adicionar primeiro o ALEX ao ecrã principal e abrir a aplicação através do respetivo ícone.</p>
        {!pushSupported&&<p className="pending">Este navegador não disponibiliza notificações push. No iPhone, utiliza o ALEX instalado no ecrã principal.</p>}
        <div className="push-actions">
          <button type="button" onClick={()=>void enablePush()} disabled={pushBusy||!pushSupported||pushEnabled}>{pushBusy?"A processar…":pushEnabled?"iPhone ligado":"Ativar notificações"}</button>
          <button type="button" className="secondary" onClick={()=>void sendPushTest()} disabled={pushBusy||!pushEnabled}>Enviar notificação de teste</button>
        </div>
        {pushMessage&&<p className={pushEnabled?"connected":"pending"} role="status">{pushMessage}</p>}
      </section>

      <section className="chat" id="chat">
        <div className="eyebrow">ASSISTENTE INTELIGENTE</div>
        <div className="chatTitle"><h2>Fala com o ALEX</h2><span>●　Gemini ligado</span></div>
        <div className="conversation">
          {messages.length===0?<div className="empty">Escreve uma mensagem para começares a conversar com o ALEX.</div>:messages.map((m,i)=><div className={"bubble "+m.role} key={i}><small>{m.role==="user"?"TU":"ALEX"}</small><p>{m.content}</p></div>)}
          {busy&&<p className="pending">ALEX está a pensar…</p>}{error&&<p className="error">{error}</p>}
        </div>
        <form onSubmit={send}><input value={input} onChange={e=>setInput(e.target.value)} placeholder="Escreve uma mensagem ao ALEX..." aria-label="Mensagem"/><button disabled={busy||!input.trim()}>{busy?"A enviar…":"Enviar ↗"}</button></form>
        <p className="footnote">O ALEX utiliza Gemini para conversar e prepara um encaminhamento automático dos pedidos para os agentes ativos. O plano é apresentado antes de qualquer execução; ações de escrita exigem confirmação.</p>
      </section>
    </section>
  </main>
}
