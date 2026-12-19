export type OrchestratorIntent = "conversation" | "research" | "calendar" | "tasks" | "metricool" | "business" | "learning" | "agents" | "status" | "help";
export type OrchestratorCapability = "model.chat" | "research.search" | "calendar.read" | "todoist.read" | "metricool.read" | "business.read" | "learning.read" | "agents.list" | "system.status" | "help.show";

export type ExecutionPlan = {
  intent: OrchestratorIntent;
  capability: OrchestratorCapability;
  agent: "Gemini" | "Firecrawl" | "Google Calendar" | "Todoist" | "Metricool" | "ALEX Business Manager" | "ALEX Core";
  authentication: "account_required" | "google_required" | "none";
  metered: boolean;
  policy: "read_only";
};

/**
 * Deterministic, allow-listed command planner.
 * It selects only capabilities that already have read-only handlers.
 * Unknown requests are routed to model.chat; they never become tool calls.
 */
export function classifyIntent(text: string): OrchestratorIntent {
  const value = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (/\bagenda\s+(uma\s+)?(reuniao|evento|consulta|compromisso|publicacao|post)\b/.test(value)) return "conversation";
  if (/\b(cria|criar|adiciona|adicionar|apaga|apagar|elimina|eliminar|remove|remover|altera|alterar|edita|editar|atualiza|atualizar|modifica|modificar|marca|marcar|move|mover|reagenda|reagendar|agendar|cancela|cancelar|desliga|desligar|liga|ligar|transfere|transferir|envia|enviar|publica|publicar|partilha|partilhar|compra|comprar|vende|vender|paga|pagar)\b/.test(value)) return "conversation";
  if (/^(agentes|lista de agentes|que agentes tens|mostrar agentes)\??$/.test(value)) return "agents";
  if (/^(estado|estado do sistema|status|como esta o sistema)\??$/.test(value)) return "status";
  if (/^(ajuda|help|comandos|o que podes fazer)\??$/.test(value)) return "help";
  if (/\b(metricool|redes sociais|publicacoes agendadas|posts agendados|planeador de redes)\b/.test(value)) return "metricool";
  if (/\b(gestor de negocio|meu negocio|produtos digitais|rascunhos de produto|plano do negocio|estado do negocio)\b/.test(value)) return "business";
  if (/\b(minha memoria|memoria de aprendizagem|aprendizagens guardadas|o que aprendeste|o que guardaste sobre mim)\b/.test(value)) return "learning";
  if (/\b(pesquisa|pesquisar|procura|procurar|investiga|investigar|na internet|na web)\b/.test(value)) return "research";
  if (/\b(tarefas|todoist|lista de tarefas|minhas tarefas|to-do)\b/.test(value)) return "tasks";
  if (/\b(agenda|calendario|compromissos|eventos|reunioes)\b/.test(value)) return "calendar";
  return "conversation";
}

const PLANS: Record<OrchestratorIntent, Omit<ExecutionPlan, "intent">> = {
  conversation: { capability: "model.chat", agent: "Gemini", authentication: "account_required", metered: true, policy: "read_only" },
  research: { capability: "research.search", agent: "Firecrawl", authentication: "account_required", metered: true, policy: "read_only" },
  calendar: { capability: "calendar.read", agent: "Google Calendar", authentication: "google_required", metered: false, policy: "read_only" },
  tasks: { capability: "todoist.read", agent: "Todoist", authentication: "account_required", metered: false, policy: "read_only" },
  metricool: { capability: "metricool.read", agent: "Metricool", authentication: "google_required", metered: false, policy: "read_only" },
  business: { capability: "business.read", agent: "ALEX Business Manager", authentication: "account_required", metered: false, policy: "read_only" },
  learning: { capability: "learning.read", agent: "ALEX Core", authentication: "account_required", metered: false, policy: "read_only" },
  agents: { capability: "agents.list", agent: "ALEX Core", authentication: "none", metered: false, policy: "read_only" },
  status: { capability: "system.status", agent: "ALEX Core", authentication: "none", metered: false, policy: "read_only" },
  help: { capability: "help.show", agent: "ALEX Core", authentication: "none", metered: false, policy: "read_only" },
};

export function createExecutionPlan(text: string): ExecutionPlan {
  const intent = classifyIntent(text);
  return { intent, ...PLANS[intent] };
}

export type TodoistTaskDraft = {
  content: string;
  dueString?: string;
  priority?: "p1" | "p2" | "p3" | "p4";
};

/**
 * Parses only the explicit, unambiguous chat syntax for a Todoist task.
 * Any optional fields must be labelled; ambiguous prose stays in normal chat.
 */
export function parseTodoistTaskCommand(text: string): TodoistTaskDraft | null {
  if (typeof text !== "string") return null;
  const match = text.trim().match(/^(?:adiciona|cria|regista)\s+(?:uma\s+)?tarefa(?:\s+no\s+todoist)?\s*:\s*(.+)$/i);
  if (!match) return null;

  const parts = match[1].split(";").map(part => part.trim());
  const content = parts.shift() || "";
  if (!content || content.length > 500) return null;

  let dueString = "";
  let priority: TodoistTaskDraft["priority"];
  for (const part of parts) {
    const due = part.match(/^prazo\s*:\s*(.+)$/i);
    const level = part.match(/^prioridade\s*:\s*(p[1-4])$/i);
    if (due && !dueString && due[1].trim().length <= 200) dueString = due[1].trim();
    else if (level && !priority) priority = level[1].toLowerCase() as TodoistTaskDraft["priority"];
    else return null;
  }

  return { content, ...(dueString ? { dueString } : {}), ...(priority ? { priority } : {}) };
}

export type CalendarEventDraft = {
  summary: string;
  start: string;
  end: string;
};

function parseExplicitCalendarDateTime(value: string): string | null {
  const input = value.trim();
  const match = input.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-](\d{2}):(\d{2}))$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || "0");
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day || check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute || check.getUTCSeconds() !== second
  ) return null;

  if (match[8] !== "Z") {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetMinute > 59 || offsetHour > 14 || (offsetHour === 14 && offsetMinute !== 0)) return null;
  }

  return Number.isFinite(Date.parse(input)) ? input : null;
}

/**
 * Parses only explicit Google Calendar event commands with ISO-8601 timestamps
 * that include a timezone. Ambiguous natural-language dates remain normal chat.
 */
export function parseCalendarEventCommand(text: string): CalendarEventDraft | null {
  if (typeof text !== "string") return null;
  const match = text.trim().match(/^(?:adiciona|cria|regista)\s+(?:um\s+)?evento(?:\s+no\s+google\s+calendar)?\s*:\s*(.+)$/i);
  if (!match) return null;

  const parts = match[1].split(";").map(part => part.trim());
  const summary = parts.shift() || "";
  if (!summary || summary.length > 200) return null;

  let start: string | null = null;
  let end: string | null = null;
  for (const part of parts) {
    const normalized = part.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const startMatch = normalized.match(/^inicio\s*:\s*(.+)$/i);
    const endMatch = normalized.match(/^fim\s*:\s*(.+)$/i);
    if (startMatch && !start) start = parseExplicitCalendarDateTime(startMatch[1]);
    else if (endMatch && !end) end = parseExplicitCalendarDateTime(endMatch[1]);
    else return null;
    if ((startMatch && !start) || (endMatch && !end)) return null;
  }

  if (!start || !end || Date.parse(end) <= Date.parse(start)) return null;
  return { summary, start, end };
}

export type TodoistCompleteDraft = {
  content: string;
};

/** Only an explicit Todoist completion command is eligible for a write. */
export function parseTodoistCompleteCommand(text: string): TodoistCompleteDraft | null {
  if (typeof text !== "string") return null;
  const match = text.trim().match(/^(?:conclui|marca como conclu[ií]da)\s+(?:a\s+)?tarefa\s+no\s+todoist\s*:\s*(.+)$/i);
  if (!match) return null;
  const content = match[1].trim();
  if (!content || content.length > 500) return null;
  return { content };
}

export type TodoistUpdateDraft = {
  currentContent: string;
  content?: string;
  dueString?: string;
  priority?: "p1" | "p2" | "p3" | "p4";
};

/**
 * Parses a labelled Todoist update request. The current task title is used for
 * exact matching; at least one explicit change is required.
 */
export function parseTodoistUpdateCommand(text: string): TodoistUpdateDraft | null {
  if (typeof text !== "string") return null;
  const match = text.trim().match(/^(?:atualiza|altera)\\s+(?:a\\s+)?tarefa\\s+no\\s+todoist\\s*:\\s*(.+)$/i);
  if (!match) return null;

  const parts = match[1].split(";").map(part => part.trim());
  const currentContent = parts.shift() || "";
  if (!currentContent || currentContent.length > 500) return null;

  let content = "";
  let dueString = "";
  let priority: TodoistUpdateDraft["priority"];
  for (const part of parts) {
    const titleMatch = part.match(/^novo\\s+t[ií]tulo\\s*:\\s*(.+)$/i);
    const dueMatch = part.match(/^prazo\\s*:\\s*(.+)$/i);
    const priorityMatch = part.match(/^prioridade\\s*:\\s*(p[1-4])$/i);
    if (titleMatch && !content && titleMatch[1].trim().length <= 500) content = titleMatch[1].trim();
    else if (dueMatch && !dueString && dueMatch[1].trim().length <= 200) dueString = dueMatch[1].trim();
    else if (priorityMatch && !priority) priority = priorityMatch[1].toLowerCase() as TodoistUpdateDraft["priority"];
    else return null;
  }

  if (!content && !dueString && !priority) return null;
  return { currentContent, ...(content ? { content } : {}), ...(dueString ? { dueString } : {}), ...(priority ? { priority } : {}) };
}
