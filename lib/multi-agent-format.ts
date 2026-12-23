type CalendarEvent = { title?: unknown; start?: unknown };
type TodoistTask = { content?: unknown; due?: unknown; priority?: unknown };

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "Data por definir";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    return day + "/" + month + "/" + year;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("pt-PT", {
    timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  }).format(date);
}

function priorityLabel(value: unknown): string {
  switch (value) {
    case 4: return "Urgente";
    case 3: return "Alta";
    case 2: return "Média";
    case 1: return "Normal";
    default: return "Sem prioridade definida";
  }
}

/** Converts bounded multi-agent API payloads into concise, user-facing Portuguese. */
// Isolated Cloudflare deployment: readable multi-agent response formatting.
export function formatMultiAgentReply(execution: {
  status: string;
  results: readonly { agent: string; status: string; result?: unknown; error?: string }[];
}): string {
  const sections = execution.results.map(step => {
    if (step.status !== "completed") {
      const state = step.status === "skipped" ? "não executado" : "não concluído";
      return step.agent + "\n" + state + (step.error ? ": " + step.error : ".");
    }
    const payload = step.result && typeof step.result === "object"
      ? step.result as Record<string, unknown> : {};

    if (step.agent === "Google Calendar") {
      const events = Array.isArray(payload.events) ? payload.events as CalendarEvent[] : [];
      if (!events.length) return "Agenda — Google Calendar\nNão tens compromissos registados no período consultado.";
      return "Agenda — Google Calendar\n" + events.slice(0, 25).map(event =>
        "• " + String(event.title || "Sem título") + " — " + formatDate(event.start)
      ).join("\n");
    }

    if (step.agent === "Todoist") {
      const tasks = Array.isArray(payload.tasks) ? payload.tasks as TodoistTask[] : [];
      if (!tasks.length) return "Tarefas — Todoist\nNão tens tarefas pendentes.";
      return "Tarefas — Todoist (" + tasks.length + ")\n" + tasks.slice(0, 30).map(task => {
        const due = task.due ? " · prazo: " + formatDate(task.due) : " · sem prazo";
        return "• " + String(task.content || "Tarefa sem título") + due + " · prioridade: " + priorityLabel(task.priority);
      }).join("\n");
    }

    if (step.agent === "Metricool") {
      const brand = payload.brand && typeof payload.brand === "object"
        ? (payload.brand as Record<string, unknown>).name : null;
      return "Metricool\n" + (payload.connected ? "Ligação confirmada" : "Consulta concluída") +
        (brand ? " · marca: " + String(brand) : "") + ".";
    }

    if (step.agent === "ALEX Business Manager") {
      const products = Array.isArray(payload.products) ? payload.products : [];
      return "Gestor de negócio ALEX\n" + String(payload.totalProducts ?? products.length) + " produtos registados.";
    }

    if (step.agent === "ALEX Core") {
      const memories = Array.isArray(payload.memories) ? payload.memories : [];
      return "Memória ALEX\n" + (memories.length ? memories.length + " registos consultados." : "Ainda não existem memórias guardadas.");
    }

    return step.agent + "\nConsulta concluída.";
  });

  const heading = execution.status === "completed" ? "Consulta concluída" :
    execution.status === "partial" ? "Consulta parcialmente concluída" : "Consulta não concluída";
  return heading + " (" + execution.results.filter(item => item.status === "completed").length +
    "/" + execution.results.length + " serviços).\n\n" + sections.join("\n\n");
}
