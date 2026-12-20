"use client";

import { FormEvent, useEffect, useState } from "react";
import FirecrawlSearch from "./components/FirecrawlSearch";
import AgentRegistry from "./components/AgentRegistry";
import RunHistory from "./components/RunHistory";
import MetricoolManager from "./components/MetricoolManager";
import VoiceControls from "./components/VoiceControls";
import { createExecutionPlan, parseCalendarEventCommand, parseTodoistCompleteCommand, parseTodoistTaskCommand } from "@/lib/orchestrator-core";

type Message={role:"user"|"assistant";content:string};
type CalendarEvent={id:string;summary?:string;start?:{dateTime?:string;date?:string};end?:{dateTime?:string;date?:string};};
type RescheduleAlert={taskId:string;title:string;previousDue:string;firstDetectedAt:string;lastDetectedAt:string;};
async function prepareConfirmedAction(action: string, payload: Record<string, unknown>): Promise<string | null> {
  const response = await fetch("/api/actions/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Não foi possível preparar a confirmação.");
  if (!window.confirm(String(data.summary || "Confirmas esta ação?"))) return null;
  return typeof data.confirmationToken === "string" ? data.confirmationToken : null;
}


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

function formatCommandReply(data:any):string{
  if(typeof data.message==="string")return data.message;
  if(Array.isArray(data.memories)){
    if(!data.memories.length)return "Memória de aprendizagem: ainda não existem aprendizagens confirmadas guardadas.";
    return "Memória de aprendizagem ("+String(data.count??data.memories.length)+"):\n"+data.memories.map((item:any)=>"• ["+String(item.type||"aprendizagem")+"] "+String(item.title||"Sem título")+" — "+String(item.detail||"")).join("\n");
  }
  if(data.business){
    const business=data.business;
    const details=["ALEX Business Manager:", "Ideia: "+(business.idea||"Não definida"), "Plano: "+(business.plan?"Disponível":"Ainda não criado"), "Produtos guardados: "+String(business.totalProducts??0)];
    if(business.plan)details.push("\nPlano atual:\n"+String(business.plan).slice(0,6000));
    if(Array.isArray(business.products)&&business.products.length)details.push("\nProdutos:\n"+business.products.map((item:any)=>"• "+String(item.title||"Sem título")+" — "+String(item.status||"rascunho")).join("\n"));
    return details.join("\n");
  }
  if(data.brand||Array.isArray(data.posts)){
    const networks=Array.isArray(data.brand?.networks)?data.brand.networks.join(", "):"Não identificadas";
    const details=["Metricool:", "Marca: "+(data.brand?.name||"Não encontrada"), "Redes ligadas: "+networks];
    if(Array.isArray(data.posts))details.push("Publicações agendadas:",data.posts.length?data.posts.map((post:any)=>"• "+String(post.text||post.title||post.caption||"Publicação")+(post.date||post.publicationDate?" — "+String(post.date||post.publicationDate):"")).join("\n"):"Não há publicações devolvidas no período.");
    else if(data.posts!==undefined)details.push("Publicações agendadas:",JSON.stringify(data.posts).slice(0,5000));
    return details.join("\n");
  }
  if(Array.isArray(data.events)||Array.isArray(data.tasks)){
    const sections:string[]=[];
    if(Array.isArray(data.events)){
      sections.push("Agenda:");
      sections.push(data.events.length?data.events.map((event:any)=>{
        const start=event.start?new Date(event.start).toLocaleString("pt-PT",{dateStyle:"medium",timeStyle:String(event.start).includes("T")?"short":undefined}):"Data não indicada";
        return "• "+(event.title||"(Sem título)")+" — "+start+(event.location?" — "+event.location:"");
      }).join("\n"):"Não há eventos no período consultado.");
    }
    if(Array.isArray(data.tasks)){
      sections.push("Tarefas:");
      sections.push(data.tasks.length?data.tasks.map((task:any)=>{
        const due=task.due?new Date(task.due).toLocaleString("pt-PT",{dateStyle:"medium",timeStyle:String(task.due).includes("T")?"short":undefined}):"Sem prazo";
        return "• "+(task.content||"(Sem título)")+" — "+due;
      }).join("\n"):"Não há tarefas devolvidas pelo Todoist.");
    }
    return sections.join("\n\n");
  }
  if(data.summary)return "Estado do ALEX:\n"+Object.entries(data.summary).map(([key,value])=>key+": "+String(value)).join("\n");
  if(Array.isArray(data.agents))return "Agentes ALEX:\n"+data.agents.map((agent:any)=>"• "+agent.name+" — "+agent.implementation).join("\n");
  return "Consulta concluída.";
}

export default function Home(){
  const [messages,setMessages]=useState<Message[]>([]);
  const [input,setInput]=useState("");
  const [busy,setBusy]=useState(false);
  const [learningIndex,setLearningIndex]=useState<number|null>(null);
  const [learningType,setLearningType]=useState<"correction"|"preference"|"success"|"failure">("correction");
  const [learningDetail,setLearningDetail]=useState("");
  const [learningBusy,setLearningBusy]=useState(false);
  const [learningNotice,setLearningNotice]=useState("");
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
  const [metricoolConnected,setMetricoolConnected]=useState<boolean|null>(null);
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
  async function recoverPushStore(){
    if(!window.confirm("ALEX: vou arquivar integralmente o registo push antigo na D1 e reinicializar as subscrições. A cópia antiga será preservada. Depois terás de voltar a ativar as notificações neste iPhone. Continuar?"))return;
    setPushBusy(true);setPushMessage("");
    try{
      const response=await fetch("/api/push/recover",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirm:"ARCHIVE_AND_RESET_PUSH"})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"Não foi possível recuperar o armazenamento push.");
      if(data.reset!==true)throw new Error("O servidor não confirmou o reset. Estado: "+String(data.reason||"desconhecido"));
      setPushEnabled(false);
      setPushMessage("Armazenamento reinicializado e registo antigo arquivado (versão "+String(data.originalVersion)+"). Ativa novamente as notificações neste iPhone.");
    }catch(err){setPushMessage(err instanceof Error?err.message:"Falha na recuperação do armazenamento push.");}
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
  async function createTodoistTask(e:FormEvent<HTMLFormElement>){e.preventDefault();setTodoistBusy(true);setCalendarError("");try{const payload={content:todoistTitle,...(todoistDue?{dueString:todoistDue}:{})};const confirmationToken=await prepareConfirmedAction("todoist.create",payload);if(!confirmationToken)return;const res=await fetch("/api/todoist/tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,confirmationToken})});const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível criar a tarefa no Todoist.");setTodoistTitle("");setTodoistDue("");await loadTodoist();}catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao criar tarefa no Todoist.");}finally{setTodoistBusy(false);}}
  async function createTask(e:FormEvent<HTMLFormElement>){e.preventDefault();setTaskBusy(true);setCalendarError("");try{const payload={title:taskTitle,category:taskCategory,due:new Date(taskDue).toISOString()};const confirmationToken=await prepareConfirmedAction("task.create",payload);if(!confirmationToken)return;const res=await fetch("/api/tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,confirmationToken})});const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível criar a tarefa.");setTaskTitle("");setTaskDue("");await loadTasks();}catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao criar tarefa.");}finally{setTaskBusy(false);}}

  async function completeTask(taskId:string){
    setCalendarError("");
    try{
      const confirmationToken=await prepareConfirmedAction("task.complete",{taskId,status:"completed"});if(!confirmationToken)return;const res=await fetch("/api/tasks/"+encodeURIComponent(taskId),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:"completed",confirmationToken})});
      const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível concluir a tarefa.");
      await loadTasks();
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao concluir tarefa.");}
  }

  async function saveLearning(index:number){
    const message=messages[index];
    if(!message||message.role!=="assistant"||!learningDetail.trim()||learningBusy)return;
    setLearningBusy(true);setLearningNotice("");
    try{
      const response=await fetch("/api/learning",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({type:learningType,title:message.content.slice(0,180),detail:learningDetail.trim(),source:"chat_feedback"})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"Não foi possível guardar a aprendizagem.");
      setLearningNotice("Aprendizagem guardada e verificada.");setLearningIndex(null);setLearningDetail("");
    }catch(err){setLearningNotice(err instanceof Error?err.message:"Erro ao guardar aprendizagem.");}
    finally{setLearningBusy(false);}
  }

  async function send(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const text=input.trim();
    if(!text||busy)return;
    const next=[...messages,{role:"user" as const,content:text}];
    setMessages(next);setInput("");setError("");setBusy(true);
    try{
      const browserUrlMatch=text.match(/https?:\/\/[^\s<>"'`]+/i);
      const browserUrl=browserUrlMatch?.[0].replace(/[),.;!?]+$/,"");
      // [deploy-isolated-metricool] Any explicit public URL is routed to Browser Run; never silently fall back to the chat model.
      if(browserUrl){
        const browserResponse=await fetch("/api/browser/read",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:browserUrl})});
        const browserData=await browserResponse.json().catch(()=>({}));
        if(!browserResponse.ok)throw new Error(browserData.error||"Não foi possível consultar a página através do Browser Run.");
        const pageText=typeof browserData.text==="string"?browserData.text.slice(0,12000):"";
        const foundLinks=Array.isArray(browserData.links)?browserData.links.slice(0,12).map((link:any)=>"• "+String(link.text||"Ligação")+": "+String(link.url||"")).join("\n"):"";
        const reply=["Página consultada: "+String(browserData.title||"Sem título"),"URL: "+String(browserData.url||browserUrl),"Estado HTTP: "+String(browserData.status??"não indicado"),"Modo: leitura apenas","",pageText||"Não foi possível extrair texto visível.",foundLinks?"\nLigações encontradas:\n"+foundLinks:""].join("\n");
        setMessages([...next,{role:"assistant",content:reply}]);
        return;
      }
      const calendarDraft=parseCalendarEventCommand(text);
      if(calendarDraft){
        const confirmationToken=await prepareConfirmedAction("calendar.create",calendarDraft);
        if(!confirmationToken){
          setMessages([...next,{role:"assistant",content:"Criação cancelada. Não foi criado nenhum evento."}]);
          return;
        }
        const eventResponse=await fetch("/api/calendar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...calendarDraft,confirmationToken})});
        const eventData=await eventResponse.json();
        if(!eventResponse.ok)throw new Error(eventData.error||"Não foi possível criar o evento no Google Calendar.");
        const savedEvent=eventData.event||{};
        const startValue=savedEvent.start?.dateTime||calendarDraft.start;
        const endValue=savedEvent.end?.dateTime||calendarDraft.end;
        const startLabel=new Date(startValue).toLocaleString("pt-PT",{dateStyle:"medium",timeStyle:"short"});
        const endLabel=new Date(endValue).toLocaleString("pt-PT",{dateStyle:"medium",timeStyle:"short"});
        setMessages([...next,{role:"assistant",content:"Evento criado no Google Calendar: "+String(savedEvent.summary||calendarDraft.summary)+"\nInício: "+startLabel+"\nFim: "+endLabel}]);
        await loadCalendar();
        return;
      }
      const todoistCompleteDraft=parseTodoistCompleteCommand(text);
      if(todoistCompleteDraft){
        const listResponse=await fetch("/api/todoist/tasks",{cache:"no-store"});
        const listData=await listResponse.json();
        if(!listResponse.ok)throw new Error(listData.error||"Não foi possível consultar as tarefas do Todoist.");
        const currentTasks=Array.isArray(listData.tasks)?listData.tasks:[];
        setTodoistTasks(currentTasks);
        const wanted=todoistCompleteDraft.content.toLocaleLowerCase("pt-PT");
        const matches=currentTasks.filter((task:any)=>task.id!==undefined&&task.id!==null&&typeof task.content==="string"&&task.content.trim().toLocaleLowerCase("pt-PT")===wanted);
        if(matches.length===0){
          setMessages([...next,{role:"assistant",content:"Não encontrei uma tarefa ativa com esse título no Todoist. Não alterei nenhuma tarefa."}]);
          return;
        }
        if(matches.length>1){
          setMessages([...next,{role:"assistant",content:"Encontrei várias tarefas com esse mesmo título no Todoist. Não alterei nenhuma; usa um título mais específico."}]);
          return;
        }
        const target=matches[0];
        const payload={taskId:String(target.id),content:String(target.content)};
        const confirmationToken=await prepareConfirmedAction("todoist.complete",payload);
        if(!confirmationToken){
          setMessages([...next,{role:"assistant",content:"Conclusão cancelada. A tarefa continua por concluir."}]);
          return;
        }
        const completeResponse=await fetch("/api/todoist/tasks/complete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,confirmationToken})});
        const completeData=await completeResponse.json();
        if(!completeResponse.ok)throw new Error(completeData.error||"Não foi possível concluir a tarefa no Todoist.");
        setMessages([...next,{role:"assistant",content:"Tarefa concluída no Todoist: "+String(completeData.content||payload.content)}]);
        await loadTodoist();
        return;
      }
      const todoistDraft=parseTodoistTaskCommand(text);
      if(todoistDraft){
        const confirmationToken=await prepareConfirmedAction("todoist.create",todoistDraft);
        if(!confirmationToken){
          setMessages([...next,{role:"assistant",content:"Criação cancelada. Não foi criada nenhuma tarefa."}]);
          return;
        }
        const taskResponse=await fetch("/api/todoist/tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...todoistDraft,confirmationToken})});
        const taskData=await taskResponse.json();
        if(!taskResponse.ok)throw new Error(taskData.error||"Não foi possível criar a tarefa no Todoist.");
        const savedTask=taskData.task||{};
        const due=savedTask.due?.string||savedTask.due?.date||todoistDraft.dueString;
        const reply="Tarefa criada no Todoist: "+String(savedTask.content||todoistDraft.content)+(due?"\nPrazo: "+String(due):"")+(todoistDraft.priority?"\nPrioridade: "+todoistDraft.priority.toUpperCase():"");
        setMessages([...next,{role:"assistant",content:reply}]);
        await loadTodoist();
        return;
      }
      // Integration diagnostics use the dedicated read-only chat handler.
      // Do not send a multi-provider diagnostic through the sequential orchestrator:
      // one disconnected provider must not prevent the remaining checks from running.
      const normalizedDiagnostic=text.normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase();
      const isIntegrationDiagnostic=/\\b(diagnostico|verifica.*ligac|testa.*ligac)\\b/.test(normalizedDiagnostic)
        && /calendar|agenda|todoist|tarefas|metricool/.test(normalizedDiagnostic);
      if(isIntegrationDiagnostic){
        const diagnosticResponse=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({messages:next})});
        const diagnosticData=await diagnosticResponse.json().catch(()=>({}));
        if(!diagnosticResponse.ok)throw new Error(diagnosticData.error||"Não foi possível executar o diagnóstico das integrações.");
        if(typeof diagnosticData.reply!=="string")throw new Error("O diagnóstico não devolveu um resultado válido.");
        setMessages([...next,{role:"assistant",content:diagnosticData.reply}]);
        return;
      }
      const plan=createExecutionPlan(text);
      let planSummary="";
      try{
        const planningResponse=await fetch("/api/orchestrator/plan",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({goal:text})});
        const planningData=await planningResponse.json().catch(()=>({}));
        if(!planningResponse.ok||!Array.isArray(planningData.steps)){
          setMessages([...next,{role:"assistant",content:"Não consegui validar o plano com o motor central. Por segurança, não executei o pedido. Tenta novamente quando a ligação estiver disponível."}]);
          return;
        }
        const steps=planningData.steps as Array<{agent?:string;capability?:string;action?:string;reason?:string;requiresUserConfirmation?:boolean;dependsOn?:string[]}>;
        planSummary="Plano ALEX ("+steps.length+" passo"+(steps.length===1?"":"s")+"):\n"+steps.map((step,index)=>(index+1)+". "+String(step.agent||"ALEX")+" — "+String(step.capability||"capacidade")+(step.action==="confirm"?" [requer confirmação]":step.action==="read"?" [leitura]":" [preparação]")+"\n   "+String(step.reason||"")).join("\n")+"\nPolítica: apenas capacidades autorizadas; escritas desativadas.";
        if(steps.some(step=>step.requiresUserConfirmation)){
          setMessages([...next,{role:"assistant",content:planSummary+"\n\nEste plano requer confirmação ou envolve uma operação que ainda não está autorizada. Não executei nenhuma ação."}]);
          return;
        }
        if(steps.length>1){
          if(steps.some(step=>step.action!=="read")){
            setMessages([...next,{role:"assistant",content:planSummary+"\n\nO plano contém passos que não são apenas de leitura. A execução foi bloqueada."}]);
            return;
          }
          const executionResponse=await fetch("/api/orchestrator/execute",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({goal:text,idempotencyKey:crypto.randomUUID()})});
          const executionData=await executionResponse.json().catch(()=>({}));
          if(!executionResponse.ok||executionData.status!=="completed"||!Array.isArray(executionData.results)){
            setMessages([...next,{role:"assistant",content:planSummary+"\n\n"+String(executionData.error||executionData.message||"Não foi possível concluir o trabalho multiagente. Nenhuma escrita foi autorizada.")}]);
            return;
          }
          const details=executionData.results.map((item:any,index:number)=>"Passo "+(index+1)+" — "+String(item.intent||"agente")+"\n"+formatCommandReply(item.result)).join("\n\n");
          setMessages([...next,{role:"assistant",content:planSummary+"\n\nExecução multiagente concluída (somente leitura):\n\n"+details}]);
          return;
        }
      }catch{
        setMessages([...next,{role:"assistant",content:"O motor central não respondeu. Por segurança, não executei o pedido."}]);
        return;
      }
      const dispatchable=["calendar.read","todoist.read","metricool.read","business.read","learning.read","agents.list","system.status","help.show"].includes(plan.capability);
      if(dispatchable){
        const commandRes=await fetch("/api/commands",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({command:text})});
        const commandData=await commandRes.json();
        if(!commandRes.ok)throw new Error(commandData.error||"Não foi possível executar a consulta.");
        if(commandData.status==="completed"){
          const reply=(planSummary?planSummary+"\n\n":"")+formatCommandReply(commandData);
          setMessages([...next,{role:"assistant",content:reply}]);
          return;
        }
      }
      const res=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({messages:next})});
      const data=await res.json();
      if(!res.ok)throw new Error(data.error||"Não foi possível contactar o ALEX.");
      setMessages([...next,{role:"assistant",content:(planSummary?planSummary+"\n\n":"")+data.reply}]);
    }catch(err){setError(err instanceof Error?err.message:"Erro de ligação.");}
    finally{setBusy(false);}
  }

  async function createEvent(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setCalendarError("");
    try{
      const payload={summary,start:new Date(start).toISOString(),end:new Date(end).toISOString()};const confirmationToken=await prepareConfirmedAction("calendar.create",payload);if(!confirmationToken)return;const res=await fetch("/api/calendar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,confirmationToken})});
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
      const payload={eventId,summary:editSummary,...(editStart?{start:new Date(editStart).toISOString()}:{}),...(editEnd?{end:new Date(editEnd).toISOString()}:{})};const confirmationToken=await prepareConfirmedAction("calendar.update",payload);if(!confirmationToken)return;const res=await fetch("/api/calendar/"+encodeURIComponent(eventId),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,confirmationToken})});
      const data=await res.json();if(!res.ok)throw new Error(data.error||"Não foi possível editar o evento.");
      setEditing(null);await loadCalendar();
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao editar evento.");}
  }
  async function deleteEvent(eventId:string){
    setCalendarError("");
    try{
      const confirmationToken=await prepareConfirmedAction("calendar.delete",{eventId});if(!confirmationToken)return;const res=await fetch("/api/calendar/"+encodeURIComponent(eventId),{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirmationToken})});
      const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||"Não foi possível eliminar o evento.");
      setEvents(current=>current.filter(event=>event.id!==eventId));
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao eliminar evento.");}
  }
  async function disconnect(){
    await fetch("/api/auth/disconnect",{method:"POST"});
    setConnected(false);setEvents([]);
  }

  async function disconnectTodoist(){
    setCalendarError("");
    try{
      const response=await fetch("/api/auth/todoist/disconnect",{method:"POST"});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||"Não foi possível desligar o Todoist.");
      setTodoistConnected(false);setTodoistTasks([]);setRescheduleAlerts([]);
    }catch(err){setCalendarError(err instanceof Error?err.message:"Erro ao desligar o Todoist.");}
  }

  return <main className="shell">
    <aside className="sidebar">
      <div className="brand"><b>A</b><span>ALEX<small>ASSISTENTE PESSOAL</small></span></div>
      <p className="eyebrow">CENTRO DE CONTROLO</p>
      {["Visão geral","Agenda","Tarefas","Finanças","Casa","Agentes IA"].map((x,i)=>
        <div className={"nav "+(!i?"active":"")} key={x}>{["▣","◷","✓","€","⌂","✳"][i]}　{x}</div>
      )}
      <a className="nav" href="/business">€　Business Manager</a>
      <a className="nav" href="#historico">≡　Histórico</a>
    </aside>
    <section className="content">
      <header className="classic-topbar">
        <div className="classic-topbar-title"><span className="eyebrow">PAINEL PESSOAL</span><p className="online">● SISTEMA ONLINE</p></div>
        <a className="mode-switch" href="/jarvis" aria-label="Abrir modo JARVIS"><span className="mode-switch-mark">◉</span><span><strong>Modo JARVIS</strong><small>Interface de comando avançada ↗</small></span></a>
        <a className="mode-switch" href="/business" aria-label="Abrir gestor de negócio"><span className="mode-switch-mark">€</span><span><strong>Business Manager</strong><small>Gerir negócio digital ↗</small></span></a>
      </header>
      <div className="hero">
        <div className="hero-copy"><span className="eyebrow">O TEU ASSISTENTE INTELIGENTE</span>
        <h1>O teu dia, sob controlo.</h1><p>Agenda, tarefas, integrações e agentes num único centro de comando.</p>
        <a className="hero-jarvis-link" href="/jarvis">Abrir consola JARVIS <span>↗</span></a></div>
        <div className="hero-orbit" aria-hidden="true"><span>A</span><i></i><b></b></div>
      </div>
      <div className="cards">
        {areas.map(a=><article className="card" key={a[1]}><b>{a[0]}</b><h3>{a[1]}</h3><p>{a[2]}</p><small>•　{a[3]}</small></article>)}
      </div>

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
            <h3>Cloudflare Workers AI</h3><p>Motor ativo: Cloudflare Workers AI no plano gratuito. Gemini requer configuração separada.</p><a href="#chat" className="integration-action">Abrir assistente ↗</a>
          </article>
          <article className="integration-card">
            <div className="integration-top"><span className="integration-icon">M</span><span className={metricoolConnected ? "integration-status active" : "integration-status pending"}>{metricoolConnected===null ? "A verificar…" : metricoolConnected ? "Ligado" : "Desligado"}</span></div>
            <h3>Metricool</h3><p>MCP oficial · planeamento, publicação e analíticas sociais.</p><a href="#redes-sociais" className="integration-action">Gerir redes sociais ↗</a>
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

      <MetricoolManager onConnectionChange={setMetricoolConnected} />

      <AgentRegistry />

      <FirecrawlSearch />

      <section className="calendar tasks" id="todoist">
        <div className="eyebrow">FONTE PRINCIPAL DE TAREFAS</div>
        <div className="calendar-heading"><h2>Todoist</h2>{todoistConnected?<div className="event-actions"><span className="connected">● Todoist ligado</span><button type="button" className="secondary" onClick={()=>void disconnectTodoist()}>Desligar Todoist</button></div>:<a className="connect" href="/api/auth/todoist">Ligar Todoist ↗</a>}</div>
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
          <button type="button" className="secondary" onClick={()=>void recoverPushStore()} disabled={pushBusy}>Recuperar armazenamento push</button>
        </div>
        {pushMessage&&<p className={pushEnabled?"connected":"pending"} role="status">{pushMessage}</p>}
      </section>

      <section className="chat" id="chat">
        <div className="eyebrow">ASSISTENTE INTELIGENTE</div>
        <div className="chatTitle"><h2>Fala com o ALEX</h2><span>●　Modelo selecionado automaticamente</span></div>
        <div className="conversation">
          {messages.length===0?<div className="empty">Escreve uma mensagem para começares a conversar com o ALEX.</div>:messages.map((m,i)=><div className={"bubble "+m.role} key={i}><small>{m.role==="user"?"TU":"ALEX"}</small><p>{m.content}</p>{m.role==="assistant"&&<><button type="button" className="learning-trigger" onClick={()=>{setLearningIndex(learningIndex===i?null:i);setLearningType("correction");setLearningDetail("");setLearningNotice("");}}>Ensinar / corrigir o ALEX</button>{learningIndex===i&&<div className="learning-editor"><label>O que devo aprender com esta resposta?<select value={learningType} onChange={e=>setLearningType(e.target.value as typeof learningType)}><option value="correction">Correção</option><option value="preference">Preferência</option><option value="success">O que funcionou bem</option><option value="failure">O que correu mal</option></select></label><textarea value={learningDetail} onChange={e=>setLearningDetail(e.target.value)} maxLength={1200} placeholder="Explica a resposta correta ou a preferência que devo recordar."/><button type="button" disabled={learningBusy||!learningDetail.trim()} onClick={()=>void saveLearning(i)}>{learningBusy?"A guardar…":"Guardar aprendizagem"}</button></div>}</>}</div>)}
          {busy&&<p className="pending">ALEX está a pensar…</p>}{error&&<p className="error">{error}</p>}{learningNotice&&<p className="footnote" role="status">{learningNotice}</p>}
        </div>
        <form onSubmit={send}><input value={input} onChange={e=>setInput(e.target.value)} placeholder="Escreve uma mensagem ao ALEX..." aria-label="Mensagem"/><button disabled={busy||!input.trim()}>{busy?"A enviar…":"Enviar ↗"}</button></form>
        <VoiceControls onTranscript={(text)=>setInput(text)} latestReply={[...messages].reverse().find((m)=>m.role==="assistant")?.content||""}/>
        <p className="footnote">O ALEX seleciona automaticamente o modelo disponível. A integração Google Calendar permite gerir os eventos do calendário principal.</p>
      </section>
    </section>
  </main>
}
