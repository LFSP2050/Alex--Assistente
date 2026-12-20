"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type EventItem = { id: string; summary?: string; start?: { dateTime?: string; date?: string } };
type TaskItem = { id: string; content?: string; summary?: string; due?: { datetime?: string; date?: string }; dueDate?: string };

function when(value?: string) {
  if (!value) return "Sem horário";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("pt-PT", { dateStyle: "medium", timeStyle: value.includes("T") ? "short" : undefined });
}

export default function AlexTV() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [calendarState, setCalendarState] = useState("A verificar ligação…");
  const [todoistState, setTodoistState] = useState("A verificar ligação…");
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [calendar, todoistStatus] = await Promise.all([
        fetch("/api/calendar", { cache: "no-store" }),
        fetch("/api/todoist/status", { cache: "no-store" })
      ]);
      if (calendar.status === 401) {
        setCalendarState("Google por ligar");
        setEvents([]);
      } else if (calendar.ok) {
        const data = await calendar.json();
        setEvents(data.events || []);
        setCalendarState("Ligado");
      } else setCalendarState("Indisponível");

      if (todoistStatus.ok) {
        const tasksResponse = await fetch("/api/todoist/tasks", { cache: "no-store" });
        if (tasksResponse.ok) {
          const data = await tasksResponse.json();
          setTasks(data.tasks || []);
          setTodoistState("Ligado");
        } else setTodoistState("Indisponível");
      } else {
        setTodoistState("Todoist por ligar");
        setTasks([]);
      }
    } catch {
      setCalendarState("Sem ligação");
      setTodoistState("Sem ligação");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 60000);
    return () => window.clearInterval(id);
  }, [refresh]);

  async function ask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const prompt = message.trim();
    if (!prompt || busy) return;
    setBusy(true);
    setError("");
    setReply("");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [{ role: "user", content: prompt }] })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível contactar o ALEX.");
      setReply(data.reply || "Sem resposta.");
      setMessage("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro de ligação.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="tv-shell">
      <header className="tv-header">
        <a className="tv-brand" href="/">ALEX <span>TV</span></a>
        <div className="tv-clock">{new Date().toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" })}</div>
        <button className="tv-refresh" onClick={() => void refresh()}>Atualizar</button>
      </header>

      <section className="tv-welcome">
        <div><p className="tv-kicker">CENTRO DE CONTROLO</p><h1>O teu dia, num só ecrã.</h1><p>Agenda, tarefas e assistente ALEX.</p></div>
        <div className="tv-status"><span>GOOGLE · {calendarState}</span><span>TODOIST · {todoistState}</span></div>
      </section>

      <div className="tv-grid">
        <section className="tv-panel">
          <div className="tv-panel-head"><p className="tv-kicker">AGENDA</p><a href="/#agenda">Abrir agenda ↗</a></div>
          <h2>Próximos compromissos</h2>
          {events.length ? events.slice(0, 6).map(event => <article className="tv-item" key={event.id}><strong>{event.summary || "Sem título"}</strong><span>{when(event.start?.dateTime || event.start?.date)}</span></article>) : <p className="tv-muted">Sem eventos disponíveis ou ligação Google por configurar.</p>}
        </section>

        <section className="tv-panel">
          <div className="tv-panel-head"><p className="tv-kicker">PRIORIDADES</p><a href="/#todoist">Abrir tarefas ↗</a></div>
          <h2>Tarefas pendentes</h2>
          {tasks.length ? tasks.slice(0, 6).map(task => <article className="tv-item" key={task.id}><strong>{task.content || task.summary || "Tarefa"}</strong><span>{when(task.due?.datetime || task.due?.date || task.dueDate)}</span></article>) : <p className="tv-muted">Sem tarefas disponíveis ou Todoist por ligar.</p>}
        </section>
      </div>

      <section className="tv-panel tv-assistant">
        <p className="tv-kicker">ASSISTENTE INTELIGENTE</p>
        <h2>Fala com o ALEX</h2>
        <form onSubmit={ask}>
          <input value={message} onChange={e => setMessage(e.target.value)} placeholder="Escreve uma pergunta…" aria-label="Mensagem para o ALEX" />
          <button disabled={busy || !message.trim()}>{busy ? "A pensar…" : "Enviar"}</button>
        </form>
        {reply && <p className="tv-reply">{reply}</p>}
        {error && <p className="tv-error">{error}</p>}
      </section>

      <footer className="tv-footer"><span>ALEX · MODO TELEVISÃO</span><span>Dados atualizados automaticamente a cada minuto</span><a href="/">Sair do modo TV</a></footer>
    </main>
  );
}
