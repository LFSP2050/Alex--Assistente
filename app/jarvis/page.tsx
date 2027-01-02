"use client";

import { FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import "./jarvis.css";
import { parseTodoistChatDraft, parseTodoistCompleteDraft, parseTodoistUpdateDraft, parseCalendarCreateDraft, parseCalendarUpdateDraft, parseCalendarDeleteDraft, parseMetricoolPostDraft } from "@/lib/chat-actions";
import { restoreJarvisChatHistory, serializeJarvisChatHistory } from "@/lib/jarvis-chat-history";
import { formatJarvisAgentLabel, parseJarvisMessage } from "@/lib/jarvis-message-format";
import { isJarvisDevelopmentIntent } from "@/lib/jarvis-intent";
import { detectConnectedDataIntent } from "@/lib/chat-data-intent.mjs";
import { isExplicitJarvisApproval } from "@/lib/jarvis-approval-intent";

type Message = { role: "user" | "assistant"; content: string; agent?: string; pendingCalendar?: { proposalId: string; token: string; action: "calendar.create" | "calendar.update" | "calendar.delete"; payload: Record<string, any>; status: "pending" | "done" }; pendingTodoist?: { proposalId: string; token: string; action: "todoist.create" | "todoist.complete" | "todoist.update"; payload: { content: string; dueString?: string; priority?: "p1" | "p2" | "p3" | "p4"; taskId?: string }; status: "pending" | "done" }; pendingMetricool?: { proposalId: string; token: string; payload: NonNullable<ReturnType<typeof parseMetricoolPostDraft>>; status: "pending" | "done" }; pendingDevApproval?: { taskId: string; callId: string; tool: string; status: "pending" | "done" } };
type DevResult = { taskId?: string; workflowMode?: "development" | "assistant"; status?: string; step?: number; result?: string | null; error?: string; durable?: boolean; reconciliationRequired?: boolean; pendingApproval?: { callId?: string; tool?: string; reason?: string } | null; messages?: Array<{role:string;content?:string;toolCalls?:Array<{name:string}>}> };
type SpeechRecognitionLike = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((event: any) => void) | null; onerror: (() => void) | null;
  onend: (() => void) | null; start: () => void; stop: () => void;
};


function renderJarvisInline(text: string): ReactNode[] {
  return text.split(/(\\*\\*[^*]+\\*\\*|\\*[^*]+\\*|\x60[^\x60]+\x60)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    return <span key={index}>{part}</span>;
  });
}

function JarvisMessageContent({ content }: { content: string }) {
  const blocks = parseJarvisMessage(content);
  return <div className="jarvis-markdown">{blocks.map((block, index) => {
    if (block.type === "heading") {
      const Heading = block.level <= 2 ? "h3" : "h4";
      return <Heading key={index}>{renderJarvisInline(block.text)}</Heading>;
    }
    if (block.type === "divider") return <hr key={index} />;
    if (block.type === "list") {
      const List = block.ordered ? "ol" : "ul";
      return <List key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}>{renderJarvisInline(item)}</li>)}</List>;
    }
    if (block.type === "table") return <div className="jarvis-table-wrap" key={index}><table><thead><tr>{(block.rows[0] || []).map((cell, cellIndex) => <th key={cellIndex}>{renderJarvisInline(cell)}</th>)}</tr></thead><tbody>{block.rows.slice(1).map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{renderJarvisInline(cell)}</td>)}</tr>)}</tbody></table></div>;
    return <p key={index}>{renderJarvisInline(block.text)}</p>;
  })}</div>;
}

export default function JarvisPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatRestored, setChatRestored] = useState(false);
  const [devTaskId,setDevTaskId]=useState("");
  const [devStatus,setDevStatus]=useState("");
  const lastDevUpdate = useRef("");
  const restoredDevTask = useRef(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [error, setError] = useState("");
  const [voiceNotice, setVoiceNotice] = useState("Voz do iPhone · Joaquim (melhorada) · Português (Portugal)");
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingIdempotency = useRef<{ message: string; key: string } | null>(null);

  useEffect(() => {
    setMessages(restoreJarvisChatHistory(window.localStorage.getItem("alex-jarvis-chat-v1")));
    setChatRestored(true);
  }, []);

  useEffect(() => {
    if (!chatRestored) return;
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/actions/pending", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (!active || !Array.isArray(data.proposals)) return;
        const recovered: Message[] = data.proposals.flatMap((item: any) => {
          if (!item || typeof item.id !== "string" || typeof item.token !== "string" || typeof item.summary !== "string" || !item.payload || typeof item.payload !== "object") return [];
          const base = { role: "assistant" as const, content: item.summary + "\\n\\nEsta proposta foi recuperada do armazenamento privado. Confirma abaixo para executar.", agent: "ALEX · Confirmação" };
          if ((item.action === "calendar.create" && typeof item.payload.summary === "string" && typeof item.payload.start === "string" && typeof item.payload.end === "string") ||
              (item.action === "calendar.update" && typeof item.payload.eventId === "string" && typeof item.payload.calendarId === "string") ||
              (item.action === "calendar.delete" && typeof item.payload.eventId === "string" && typeof item.payload.calendarId === "string")) return [{ ...base, pendingCalendar: { proposalId: item.id, token: item.token, action: item.action, payload: item.payload, status: "pending" as const } }];
          if ((item.action === "todoist.create" || item.action === "todoist.complete" || item.action === "todoist.update") && typeof item.payload.content === "string") return [{ ...base, pendingTodoist: { proposalId: item.id, token: item.token, action: item.action, payload: item.payload, status: "pending" as const } }];
          if (item.action === "metricool.post.create" && typeof item.payload.text === "string" && typeof item.payload.dateTime === "string" && Array.isArray(item.payload.providers) && Array.isArray(item.payload.media) && typeof item.payload.brandId === "string") return [{ ...base, pendingMetricool: { proposalId: item.id, token: item.token, payload: item.payload, status: "pending" as const } }];
          return [];
        });
        if (recovered.length) setMessages(current => {
          const existing = new Set(current.flatMap(message => [message.pendingCalendar?.proposalId, message.pendingTodoist?.proposalId, message.pendingMetricool?.proposalId]).filter(Boolean));
          return [...current, ...recovered.filter(message => !existing.has(message.pendingCalendar?.proposalId || message.pendingTodoist?.proposalId || message.pendingMetricool?.proposalId))];
        });
      } catch { /* Recovery is best-effort; provider writes remain fail-closed. */ }
    })();
    return () => { active = false; };
  }, [chatRestored]);

  useEffect(() => {
    if (!chatRestored) return;
    try {
      window.localStorage.setItem("alex-jarvis-chat-v1", serializeJarvisChatHistory(messages));
    } catch {
      // Chat remains usable if browser storage is unavailable or full.
    }
  }, [messages, chatRestored]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("taskId") || localStorage.getItem("alex-development-task-id") || "";
    if (id && /^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      restoredDevTask.current = true;
      setDevTaskId(id);
    }
  }, []);

  useEffect(() => {
    if (!devTaskId) return;
    let active = true;
    let timer: number;
    const refresh = async () => {
      try {
        const response = await fetch(`/api/development-agent/workflow?taskId=${encodeURIComponent(devTaskId)}`, { cache: "no-store" });
        const data: DevResult = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível acompanhar a tarefa.");
        if (!active) return;
        const status = data.status || "unknown";
        setDevStatus(status);
        const signature = [status, data.step ?? 0, data.result || "", data.pendingApproval?.tool || ""].join("|");
        if (signature !== lastDevUpdate.current) {
          lastDevUpdate.current = signature;
          if (status === "needs_approval") {
          const summary = "A tarefa está à espera da tua aprovação para executar: " +
            (data.pendingApproval?.tool || "uma operação protegida") + ". " +
            (data.pendingApproval?.reason || "O ALEX não executará esta operação sem autorização explícita.");
          const pendingCallId = data.pendingApproval?.callId;
          if (pendingCallId) {
            const pendingTool = data.pendingApproval?.tool || "operação protegida";
            setMessages(current => [...current, {
              role: "assistant",
              agent: "ALEX · Aprovação",
              content: summary,
              pendingDevApproval: { taskId: devTaskId, callId: pendingCallId, tool: pendingTool, status: "pending" }
            }]);
          } else if (!restoredDevTask.current) {
            setMessages(current => [...current, { role: "assistant", agent: data.workflowMode === "assistant" ? "ALEX · Execução" : "ALEX · Desenvolvimento", content: summary }]);
          }
          window.localStorage.setItem("alex-development-task-id", devTaskId);
          setDevTaskId("");
        } else if (status === "completed" || status === "failed") {
          const summary = status === "completed"
            ? "Tarefa concluída.\n" + (data.result || "Sem texto final.")
            : "A tarefa falhou.\n" + (data.result || data.error || "Sem detalhe adicional.");
          // A restored page has no in-memory copy of the server result, so always
          // surface the terminal outcome when the durable task is recovered.
          setMessages(current => {
            const updated = [...current, { role: "assistant" as const, agent: data.workflowMode === "assistant" ? "ALEX · Execução" : "ALEX · Desenvolvimento", content: summary }];
            // Persist the terminal result before clearing the durable task pointer.
            // If Safari closes between these operations, the result remains recoverable.
            try {
              window.localStorage.setItem("alex-jarvis-chat-v1", serializeJarvisChatHistory(updated));
            } catch {
              // Keep the task pointer if the transcript cannot be persisted.
              return updated;
            }
            window.localStorage.setItem("alex-last-task-id", devTaskId);
            window.localStorage.setItem("alex-last-task-mode", data.workflowMode || "assistant");
            window.localStorage.removeItem("alex-development-task-id");
            return updated;
          });
          setDevTaskId("");
        }
        }
        if (status === "completed" || status === "failed" || status === "needs_approval") window.clearInterval(timer);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Falha ao consultar o progresso.");
        window.clearInterval(timer);
      }
    };
    timer = window.setInterval(() => { void refresh(); }, 2500);
    void refresh();
    return () => { active = false; window.clearInterval(timer); };
  }, [devTaskId]);

  useEffect(() => {
    const updateVoiceNotice = () => {
      const voices = window.speechSynthesis?.getVoices() || [];
      const portugueseAvailable = voices.some((voice) => voice.lang.toLowerCase() === "pt-pt");
      setVoiceNotice(portugueseAvailable
        ? "A usar a voz predefinida do iPhone · seleciona Joaquim (melhorada) nas definições de Vozes."
        : "A usar a voz predefinida do iPhone. Confirma que Joaquim (melhorada) está instalado em Português (Portugal).");
    };
    updateVoiceNotice();
    window.speechSynthesis?.addEventListener?.("voiceschanged", updateVoiceNotice);
    return () => {
      recognition.current?.stop();
      window.speechSynthesis?.cancel();
      window.speechSynthesis?.removeEventListener?.("voiceschanged", updateVoiceNotice);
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
    // Deliberately leave utterance.voice unset: iOS/Safari must use the
    // system-selected voice (Joaquim · melhorada), not a browser substitute.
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

  async function confirmMetricoolPost(index: number) {
    const pending = messages[index]?.pendingMetricool;
    if (!pending || pending.status !== "pending" || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/metricool/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...pending.payload, proposalId: pending.proposalId, confirmationToken: pending.token }),
        cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível agendar a publicação no Metricool.");
      const result = "Publicação agendada no Metricool.\nData: " + pending.payload.dateTime.replace("T", " às ") +
        "\nRedes: " + pending.payload.providers.join(", ");
      setMessages(current => current.map((message, i) => i === index
        ? { ...message, content: result, pendingMetricool: { ...pending, status: "done" } }
        : message));
      speak(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao agendar a publicação.");
    } finally { setBusy(false); }
  }

  async function confirmTodoistTask(index: number) {
    const item = messages[index];
    const pending = item?.pendingTodoist;
    if (!pending || pending.status !== "pending" || busy) return;
    const action = pending.action;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/actions/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload: pending.payload, proposalId: pending.proposalId, confirmationToken: pending.token }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível criar a tarefa no Todoist.");
      const result = pending.action === "todoist.complete"
        ? "Tarefa concluída no Todoist: " + pending.payload.content + "."
        : pending.action === "todoist.update"
          ? "Tarefa atualizada no Todoist: " + String(data.task?.content || pending.payload.content) + " (prioridade " + String(pending.payload.priority || "") + ")."
          : "Tarefa criada no Todoist: " + String(data.task?.content || pending.payload.content) +
          (data.task?.due?.date || pending.payload.dueString ? "\nPrazo: " + String(data.task?.due?.date || pending.payload.dueString) : "") + ".";
      setMessages(current => current.map((message, i) => i === index
        ? { ...message, content: result, pendingTodoist: { ...pending, status: "done" } }
        : message));
      speak(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao criar tarefa.");
    } finally { setBusy(false); }
  }

  async function confirmCalendarEvent(index: number) {
    const pending = messages[index]?.pendingCalendar;
    if (!pending || pending.status !== "pending" || busy) return;
    setBusy(true); setError("");
    try {
      const action = pending.action || "calendar.create";
      const isCreate = action === "calendar.create";
      const url = isCreate ? "/api/calendar" : "/api/calendar/" + encodeURIComponent(String(pending.payload.eventId || ""));
      const method = isCreate ? "POST" : action === "calendar.update" ? "PATCH" : "DELETE";
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...pending.payload, proposalId: pending.proposalId, confirmationToken: pending.token }),
        cache: "no-store"
      });
      const data = await response.json();
      if (response.status === 403 && String(data.error || "").includes("Confirmação inválida")) {
        const refreshed = await fetch("/api/actions/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, payload: pending.payload }),
          cache: "no-store"
        });
        const refreshedData = await refreshed.json();
        if (!refreshed.ok) throw new Error(refreshedData.error || "A confirmação expirou. Pede ao ALEX para preparar novamente.");
        const nextPending = { ...pending, action, proposalId: String(refreshedData.proposalId), token: String(refreshedData.confirmationToken), status: "pending" as const };
        setMessages(current => current.map((message, i) => i === index
          ? { ...message, content: String(refreshedData.summary || "Confirma esta ação no Google Calendar?") + "\n\nA confirmação anterior expirou. Esta é uma nova proposta; a ação continua por executar.", pendingCalendar: nextPending }
          : message));
        setError("A confirmação anterior expirou. Foi preparada uma nova proposta; confirma novamente.");
        return;
      }
      if (!response.ok) throw new Error(data.error || "Não foi possível executar a ação no Google Calendar.");
      const result = action === "calendar.create"
        ? "Evento criado no Google Calendar: " + String(data.event?.summary || pending.payload.summary) + ".\nInício: " + String(pending.payload.start || "") + "\nFim: " + String(pending.payload.end || "")
         : action === "calendar.update"
          ? "Evento atualizado no Google Calendar: " + String(data.event?.summary || pending.payload.summary || "Evento") + "."
          : "Evento eliminado do Google Calendar.";
      setMessages(current => current.map((message, i) => i === index
        ? { ...message, content: result, pendingCalendar: { ...pending, status: "done" } }
        : message));
      speak(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao executar a ação no Google Calendar.");
    } finally { setBusy(false); }
  }
  async function approveDevelopmentOperation(index: number) {
    const pending = messages[index]?.pendingDevApproval;
    if (!pending || pending.status !== "pending" || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/development-agent/workflow/approval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: pending.taskId, callId: pending.callId }),
        cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok && data.reconciliationRequired !== true) throw new Error(data.error || "Não foi possível aprovar a operação.");
      const message = data.reconciliationRequired === true
        ? "A aprovação foi registada. O ALEX está a confirmar o arranque da execução durável sem repetir a operação."
        : "Aprovação registada. O ALEX retomou a tarefa no servidor.";
      const approvalStatus = data.reconciliationRequired === true ? "pending" : "done";
      setMessages(current => current.map((item, i) => i === index
        ? { ...item, content: message, pendingDevApproval: { ...pending, status: approvalStatus } }
        : item));
      restoredDevTask.current = false;
      lastDevUpdate.current = "";
      setDevTaskId(pending.taskId);
      setDevStatus(data.status || "accepted");
      localStorage.setItem("alex-development-task-id", pending.taskId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível aprovar a operação.");
    } finally { setBusy(false); }
  }

  async function send(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const text=input.trim();
    if(!text||busy)return;
    const next=[...messages,{role:"user" as const,content:text}];
    setMessages(next);setInput("");setBusy(true);setError("");
    try{
      if (isExplicitJarvisApproval(text)) {
        // Resolve an explicit chat confirmation against the newest in-memory
        // protected action proposal before checking durable development tasks.
        // Deployment remains isolated to the Cloudflare Metricool port.
        // "Aprovo" may refer to a Todoist, Calendar or Metricool action; a stale
        // development task ID must never hijack that confirmation.
        const pendingActionIndex = [...messages].map((message, index) => ({
          index,
          pending: message.pendingCalendar?.status === "pending" ||
            message.pendingTodoist?.status === "pending" ||
            message.pendingMetricool?.status === "pending"
        })).reverse().find(item => item.pending)?.index;
        if (pendingActionIndex !== undefined) {
          const pendingAction = messages[pendingActionIndex];
          if (pendingAction.pendingCalendar?.status === "pending") {
            await confirmCalendarEvent(pendingActionIndex);
          } else if (pendingAction.pendingTodoist?.status === "pending") {
            await confirmTodoistTask(pendingActionIndex);
          } else if (pendingAction.pendingMetricool?.status === "pending") {
            await confirmMetricoolPost(pendingActionIndex);
          }
          return;
        }
        const pendingTaskId = localStorage.getItem("alex-development-task-id") || "";
        if (!/^[A-Za-z0-9_-]{16,64}$/.test(pendingTaskId)) {
          setMessages([...next, { role: "assistant", agent: "ALEX · Aprovação", content: "Não existe um pedido de aprovação durável pendente nesta conversa. Não iniciei uma nova tarefa nem executei qualquer alteração." }]);
          return;
        }
        const statusResponse = await fetch("/api/development-agent/workflow?taskId=" + encodeURIComponent(pendingTaskId), { cache: "no-store" });
        const statusData: DevResult = await statusResponse.json();
        if (!statusResponse.ok || statusData.status !== "needs_approval" || !statusData.pendingApproval?.callId) {
          setMessages([...next, { role: "assistant", agent: "ALEX · Aprovação", content: "Não encontrei uma operação protegida pendente para aprovar. A confirmação não foi aplicada e não iniciei uma nova tarefa." }]);
          return;
        }
        const approvalResponse = await fetch("/api/development-agent/workflow/approval", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId: pendingTaskId, callId: statusData.pendingApproval.callId }), cache: "no-store"
        });
        const approvalData = await approvalResponse.json();
        if (!approvalResponse.ok && approvalData.reconciliationRequired !== true) throw new Error(approvalData.error || "Não foi possível aprovar a operação pendente.");
        setMessages([...next, { role: "assistant", agent: "ALEX · Aprovação", content: "Confirmação associada ao pedido protegido original. O ALEX está a retomar a mesma execução durável; não foi criada uma tarefa nova." }]);
        restoredDevTask.current = false; lastDevUpdate.current = ""; setDevTaskId(pendingTaskId);
        setDevStatus(approvalData.status || "accepted");
        return;
      }
      const calendarDraft = parseCalendarCreateDraft(text);
      const calendarUpdateDraft = parseCalendarUpdateDraft(text);
      const calendarDeleteDraft = parseCalendarDeleteDraft(text);
      const todoistUpdateDraft = parseTodoistUpdateDraft(text);
      const todoistCompleteDraft = parseTodoistCompleteDraft(text);
      const todoistDraft = parseTodoistChatDraft(text);
      const metricoolDraft = parseMetricoolPostDraft(text);
      if (calendarDraft) {
        const response = await fetch("/api/actions/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "calendar.create", payload: calendarDraft }),
          cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível preparar a criação do evento.");
        setMessages([...next, {
          role: "assistant", agent: "Google Calendar · Confirmação",
          content: String(data.summary || "Confirma a criação deste evento?") + "\n\nO evento ainda não foi criado. Confirma abaixo para executar.",
          pendingCalendar: { proposalId: String(data.proposalId), token: String(data.confirmationToken), action: "calendar.create", payload: calendarDraft, status: "pending" }
        }]);
      } else if (calendarUpdateDraft || calendarDeleteDraft) {
        const listResponse = await fetch("/api/calendar?timeMin=2000-01-01T00%3A00%3A00Z", { cache: "no-store" });
        const listData = await listResponse.json();
        if (!listResponse.ok) throw new Error(listData.error || "Não foi possível consultar o Google Calendar.");
        const wanted = calendarUpdateDraft ? calendarUpdateDraft.originalSummary : calendarDeleteDraft!.summary;
        const events = Array.isArray(listData.events) ? listData.events : [];
        const matches = events.filter((event: any) => String(event.summary || "").trim().toLocaleLowerCase("pt-PT") === wanted.toLocaleLowerCase("pt-PT"));
        if (matches.length !== 1) throw new Error(matches.length ? "Existem vários eventos com esse título. Indica também a data para identificar o evento correto." : "Não encontrei um evento futuro com esse título no Google Calendar.");
        const event = matches[0];
        const action = calendarUpdateDraft ? "calendar.update" : "calendar.delete";
        const payload = calendarUpdateDraft
          ? { eventId: String(event.id), calendarId: String(event.calendarId || "primary"), summary: calendarUpdateDraft.summary }
          : { eventId: String(event.id), calendarId: String(event.calendarId || "primary") };
        const response = await fetch("/api/actions/prepare", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, payload }), cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível preparar a ação no Google Calendar.");
        setMessages([...next, {
          role: "assistant", agent: "Google Calendar · Confirmação",
          content: String(data.summary || "Confirma esta ação no Google Calendar?") + "\n\nO evento ainda não foi alterado. Confirma abaixo para executar.",
          pendingCalendar: { proposalId: String(data.proposalId), token: String(data.confirmationToken), action, payload, status: "pending" }
        }]);
      } else if (todoistUpdateDraft) {
        const listResponse = await fetch("/api/todoist/tasks", { cache: "no-store" });
        const listData = await listResponse.json();
        if (!listResponse.ok) throw new Error(listData.error || "Não foi possível consultar as tarefas Todoist.");
        const tasks = Array.isArray(listData.tasks) ? listData.tasks : [];
        const matches = tasks.filter((task: any) => String(task.content || "").trim().toLocaleLowerCase("pt-PT") === todoistUpdateDraft.originalContent.toLocaleLowerCase("pt-PT"));
        if (matches.length !== 1) throw new Error(matches.length ? "Existem várias tarefas com esse título. Indica um título mais específico." : "Não encontrei uma tarefa com esse título exato no Todoist.");
        const payload = { taskId: String(matches[0].id), content: todoistUpdateDraft.content, priority: todoistUpdateDraft.priority };
        const response = await fetch("/api/actions/prepare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "todoist.update", payload }), cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível preparar a alteração da tarefa.");
        setMessages([...next, { role: "assistant", agent: "Todoist · Confirmação", content: String(data.summary || "Confirma a alteração desta tarefa?") + "\n\nA tarefa ainda não foi alterada. Confirma abaixo para executar.", pendingTodoist: { proposalId: String(data.proposalId), token: String(data.confirmationToken), action: "todoist.update", payload, status: "pending" } }]);
      } else if (todoistCompleteDraft) {
        const listResponse = await fetch("/api/todoist/tasks", { cache: "no-store" });
        const listData = await listResponse.json();
        if (!listResponse.ok) throw new Error(listData.error || "Não foi possível consultar as tarefas Todoist.");
        const tasks = Array.isArray(listData.tasks) ? listData.tasks : [];
        const matches = tasks.filter((task: any) => String(task.content || "").trim().toLocaleLowerCase("pt-PT") === todoistCompleteDraft.content.toLocaleLowerCase("pt-PT"));
        if (matches.length !== 1) throw new Error(matches.length ? "Existem várias tarefas com esse título. Indica um título mais específico." : "Não encontrei uma tarefa com esse título exato no Todoist.");
        const payload = { taskId: String(matches[0].id), content: String(matches[0].content) };
        const response = await fetch("/api/actions/prepare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "todoist.complete", payload }), cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível preparar a confirmação.");
        setMessages([...next, { role: "assistant", agent: "Todoist · Confirmação", content: String(data.summary || "Confirma a conclusão desta tarefa?") + "\n\nA tarefa ainda não foi alterada. Confirma abaixo para executar.", pendingTodoist: { proposalId: String(data.proposalId), token: String(data.confirmationToken), action: "todoist.complete", payload, status: "pending" } }]);
      } else if (todoistDraft) {
        const response = await fetch("/api/actions/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "todoist.create", payload: todoistDraft }),
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível preparar a confirmação.");
        const proposal = String(data.summary || "Confirma a criação desta tarefa no Todoist?");
        setMessages([...next, {
          role: "assistant",
          agent: "Todoist · Confirmação",
          content: proposal + "\n\nA tarefa ainda não foi criada. Confirma abaixo para executar.",
          pendingTodoist: { proposalId: String(data.proposalId), token: String(data.confirmationToken), action: "todoist.create", payload: todoistDraft, status: "pending" },
        }]);
      } else if (metricoolDraft) {
        const response = await fetch("/api/actions/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "metricool.post.create", payload: metricoolDraft }),
          cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível preparar o agendamento Metricool.");
        setMessages([...next, {
          role: "assistant",
          agent: "Metricool · Confirmação",
          content: String(data.summary || "Confirma o agendamento desta publicação?") + "\n\nA publicação ainda não foi agendada. Confirma abaixo para executar.",
          pendingMetricool: { proposalId: String(data.proposalId), token: String(data.confirmationToken), payload: metricoolDraft, status: "pending" }
        }]);
      } else {

      const latestUserIndex = messages.map(message => message.role).lastIndexOf("user");
      let lastDurableAssistantIndex = -1;
      let lastDurableAssistantAgent = "";
      for (let index = messages.length - 1; index >= 0; index--) {
        const message = messages[index];
        if (message.role === "assistant" && (message.agent === "ALEX · Desenvolvimento" || message.agent === "ALEX · Execução")) {
          lastDurableAssistantIndex = index;
          lastDurableAssistantAgent = message.agent || "";
          break;
        }
      }
      const previousDurableTaskRequest = lastDurableAssistantIndex >= 0 && lastDurableAssistantIndex > latestUserIndex
        ? messages.slice(0, lastDurableAssistantIndex).reverse().find(message => message.role === "user")
        : undefined;
      const previousUserRequest = previousDurableTaskRequest || [...messages].reverse().find(message => message.role === "user");
      const contextualContinuation = /^(continua(?:r)?|faz isso|avança|avancar|prossegue|segue|corrige|resolve|termina|acaba|já está\??|ja esta\??|e agora\??|sim|volta a tentar)\s*[.!?]*$/i.test(text) && Boolean(previousDurableTaskRequest);
      // Explicit connected-account reads always belong to assistant chat, even if
      // earlier durable development tasks exist in the restored conversation.
      const connectedDataIntent = detectConnectedDataIntent(text);
      const isConnectedDataRequest = connectedDataIntent.calendar || connectedDataIntent.todoist || connectedDataIntent.metricool;
      const developmentIntent = !isConnectedDataRequest && isJarvisDevelopmentIntent(text, contextualContinuation, lastDurableAssistantAgent);
      const prompt = contextualContinuation && previousUserRequest
        ? "Continuação da tarefa anterior. Pedido anterior: " + previousUserRequest.content.slice(0, 3000) + "\nPedido atual: " + text
        : text;
      if (developmentIntent) {
        const mode = "development";
        const lastTaskMode = localStorage.getItem("alex-last-task-mode");
        const previousTaskId = lastTaskMode === mode ? localStorage.getItem("alex-last-task-id") || undefined : undefined;
        const response = await fetch("/api/development-agent/workflow", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, mode: "development", ...(previousTaskId ? { previousTaskId } : {}) }),
          cache: "no-store"
        });
        const data: DevResult = await response.json();
        if (!data.taskId) throw new Error(data.error || "Não foi possível iniciar a tarefa de desenvolvimento.");
        restoredDevTask.current = false;
        setDevTaskId(data.taskId);
        setDevStatus(data.status || "starting");
        lastDevUpdate.current = "";
        localStorage.setItem("alex-development-task-id", data.taskId);
        if (response.ok) {
          setMessages([...next, { role: "assistant", agent: "ALEX · Desenvolvimento", content: "Pedido aceite pelo motor durável de desenvolvimento. O ALEX vai executar e guardar o progresso; alterações protegidas aguardam a tua aprovação." }]);
        } else if (data.reconciliationRequired) {
          setMessages([...next, { role: "assistant", agent: "ALEX · Desenvolvimento", content: "A tarefa foi reservada, mas a confirmação do arranque está pendente. Vou verificar o estado sem iniciar uma segunda execução." }]);
          setError(data.error || "Confirmação do arranque pendente.");
        } else {
          throw new Error(data.error || "A execução de desenvolvimento não foi iniciada.");
        }
      } else {
        // Conversa normal e consultas às contas ligadas passam pelo chat de assistente.
        // /api/chat executa as leituras autenticadas do Calendar, Todoist e Metricool.
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: next.map(message => ({ role: message.role, content: message.content }))
          }),
          cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "O ALEX não conseguiu responder.");
        const reply = typeof data.reply === "string" && data.reply.trim()
          ? data.reply
          : "Não foi possível obter uma resposta do motor de conversa.";
        const agent = typeof data.agent === "string" ? "ALEX · " + data.agent : "ALEX · Assistente";
        const proposalMessages: Message[] = Array.isArray(data.pendingActions)
          ? data.pendingActions.flatMap((item: any) => {
              if (typeof item?.id !== "string" || typeof item.token !== "string" ||
                  typeof item.summary !== "string" || !item.payload || typeof item.payload !== "object") return [];
              if ((item.action === "todoist.create" || item.action === "todoist.complete" || item.action === "todoist.update") &&
                  typeof item.payload.content === "string") {
                return [{
                  role: "assistant" as const,
                  agent: "Todoist · Confirmação",
                  content: item.summary + "\\n\\nA ação ainda não foi executada. Confirma abaixo para continuar.",
                  pendingTodoist: {
                    proposalId: item.id,
                    token: item.token,
                    action: item.action as "todoist.create" | "todoist.complete" | "todoist.update",
                    payload: item.payload,
                    status: "pending" as const
                  }
                }];
              }
              if ((item.action === "calendar.create" && typeof item.payload.summary === "string" &&
                    typeof item.payload.start === "string" && typeof item.payload.end === "string") ||
                  ((item.action === "calendar.update" || item.action === "calendar.delete") &&
                    typeof item.payload.eventId === "string" && typeof item.payload.calendarId === "string")) {
                return [{
                  role: "assistant" as const,
                  agent: "Google Calendar · Confirmação",
                  content: item.summary + "\\n\\nA ação ainda não foi executada. Confirma abaixo para continuar.",
                  pendingCalendar: {
                    proposalId: item.id,
                    token: item.token,
                    action: item.action as "calendar.create" | "calendar.update" | "calendar.delete",
                    payload: item.payload,
                    status: "pending" as const
                  }
                }];
              }
              return [];
            })
          : [];
        setMessages([...next, { role: "assistant", agent, content: reply }, ...proposalMessages]);
        speak(reply);
      }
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
            <button type="button" className="control-button secondary" onClick={() => speak("Olá. Sou o ALEX. Esta é a voz Joaquim melhorada, selecionada nas definições do iPhone.")} disabled={!voiceEnabled}>Testar voz Joaquim</button>
            <button type="button" className="control-button secondary" onClick={() => { setMessages([]); setError(""); window.speechSynthesis?.cancel(); }}>
              <span>↺</span> Limpar conversa
            </button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("agentes")} disabled={busy}>Agentes</button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("estado do sistema")} disabled={busy}>Estado do sistema</button>
            <button type="button" className="control-button secondary" onClick={() => runSafeCommand("ajuda")} disabled={busy}>Ajuda</button>
          </div>
          <p className="jarvis-voice-notice" role="status">{voiceNotice}</p>
          <section className="jarvis-chat">
            <div className="chat-heading"><div><div className="jarvis-kicker">CANAL ÚNICO</div><h2>Conversa com ALEX</h2><p>O ALEX identifica o pedido e seleciona automaticamente os agentes e motores necessários.</p></div><span>SESSÃO PROTEGIDA PELO SERVIDOR</span></div>
            {devStatus && <p className="jarvis-voice-notice" role="status">Execução em segundo plano: {devStatus}</p>}
            <div className="jarvis-messages" aria-live="polite">
              {messages.length === 0 ? <div className="jarvis-empty"><span>◈</span><strong>Consola preparada</strong><p>Escreve o que precisas. O ALEX escolhe automaticamente como responder ou executar a tarefa — incluindo desenvolver o próprio ALEX.</p></div> : messages.map((message, index) => (
                <article className={"jarvis-message " + message.role} key={index}><small>{message.role === "user" ? "UTILIZADOR" : formatJarvisAgentLabel(message.agent)}</small><JarvisMessageContent content={message.content} />{message.pendingCalendar?.status === "pending" && <button className="jarvis-action-confirm" type="button" onClick={() => confirmCalendarEvent(index)} disabled={busy}>{message.pendingCalendar.action === "calendar.create" ? "Confirmar criação no Google Calendar" : message.pendingCalendar.action === "calendar.update" ? "Confirmar alteração no Google Calendar" : "Confirmar eliminação no Google Calendar"}</button>}{message.pendingCalendar?.status === "done" && <small className="jarvis-action-done">{message.pendingCalendar.action === "calendar.create" ? "EVENTO CRIADO" : message.pendingCalendar.action === "calendar.update" ? "EVENTO ATUALIZADO" : "EVENTO ELIMINADO"}</small>}{message.pendingTodoist?.status === "pending" && <button className="jarvis-action-confirm" type="button" onClick={() => confirmTodoistTask(index)} disabled={busy}>{message.pendingTodoist.action === "todoist.complete" ? "Confirmar conclusão no Todoist" : message.pendingTodoist.action === "todoist.update" ? "Confirmar alteração no Todoist" : "Confirmar criação no Todoist"}</button>}{message.pendingTodoist?.status === "done" && <small className="jarvis-action-done">AÇÃO CONFIRMADA</small>}{message.pendingMetricool?.status === "pending" && <button className="jarvis-action-confirm" type="button" onClick={() => confirmMetricoolPost(index)} disabled={busy}>Confirmar agendamento Metricool</button>}{message.pendingMetricool?.status === "done" && <small className="jarvis-action-done">PUBLICAÇÃO AGENDADA</small>}{message.pendingDevApproval?.status === "pending" && <button className="jarvis-action-confirm" type="button" onClick={() => approveDevelopmentOperation(index)} disabled={busy}>Aprovar operação protegida e continuar</button>}{message.pendingDevApproval?.status === "done" && <small className="jarvis-action-done">APROVAÇÃO REGISTADA</small>}</article>
              ))}
              {busy && <div className="jarvis-thinking"><i /> ALEX está a processar…</div>}
            </div>
            {error && <p className="jarvis-error" role="alert">{error}</p>}
            <form className="jarvis-composer" onSubmit={send}>
              <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Escreve ou dita o que precisas. O ALEX trata do encaminhamento…" aria-label="Mensagem para o ALEX" />
              <button type="submit" disabled={busy || !input.trim()}>ENVIAR ↗</button>
            </form>
          </section>
          <div className="jarvis-notice"><strong>Voz nativa do iPhone.</strong> O ALEX respeita a voz predefinida do sistema. Para ouvir Joaquim (melhorada), mantém essa voz selecionada em Definições → Acessibilidade → Ler e falar → Vozes → Português (Portugal). O Safari não deve substituir essa escolha por outra voz da lista do navegador. Sem serviços pagos ou mensalidades.</div>
        </section>
      </div>
    </main>
  );
}
