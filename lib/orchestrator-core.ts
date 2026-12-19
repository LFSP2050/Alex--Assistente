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
  const match = text.trim().match(/^(?:adiciona|cria|regista)\\s+(?:uma\\s+)?tarefa(?:\\s+no\\s+todoist)?\\s*:\\s*(.+)$/i);
  if (!match) return null;

  const parts = match[1].split(";").map(part => part.trim());
  const content = parts.shift() || "";
  if (!content || content.length > 500) return null;

  let dueString = "";
  let priority: TodoistTaskDraft["priority"];
  for (const part of parts) {
    const due = part.match(/^prazo\\s*:\\s*(.+)$/i);
    const level = part.match(/^prioridade\\s*:\\s*(p[1-4])$/i);
    if (due && !dueString && due[1].trim().length <= 200) dueString = due[1].trim();
    else if (level && !priority) priority = level[1].toLowerCase() as TodoistTaskDraft["priority"];
    else return null;
  }

  return { content, ...(dueString ? { dueString } : {}), ...(priority ? { priority } : {}) };
}
