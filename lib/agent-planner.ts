import { createExecutionPlan, type OrchestratorIntent } from "./orchestrator-core.ts";

export type PlannedStep = {
  id: string;
  intent: OrchestratorIntent;
  capability: string;
  agent: string;
  action: "read" | "prepare" | "confirm";
  requiresUserConfirmation: boolean;
  dependsOn: string[];
  reason: string;
};

export type AgentPlan = {
  version: 1;
  goal: string;
  status: "ready" | "needs_clarification";
  steps: PlannedStep[];
  executionPolicy: "allow_list_only";
  writesEnabled: false;
};

const TOPIC_PATTERNS: Array<{ intent: OrchestratorIntent; pattern: RegExp; reason: string }> = [
  { intent: "calendar", pattern: /\b(agenda|calendario|compromissos|eventos|reunioes)\b/i, reason: "Consultar compromissos no Google Calendar." },
  { intent: "tasks", pattern: /\b(tarefas|todoist|lista de tarefas|to-do)\b/i, reason: "Consultar tarefas no Todoist." },
  { intent: "metricool", pattern: /\b(metricool|redes sociais|publicacoes|posts agendados)\b/i, reason: "Consultar dados ligados à Metricool." },
  { intent: "business", pattern: /\b(negocio|produtos digitais|plano do negocio)\b/i, reason: "Consultar o estado do gestor de negócio." },
  { intent: "learning", pattern: /\b(memoria|aprendizagens|o que aprendeste)\b/i, reason: "Consultar memória explicitamente guardada." },
  { intent: "research", pattern: /\b(pesquisa|pesquisar|procura|investiga|na web|na internet)\b/i, reason: "Preparar pesquisa pública; pode consumir quota do fornecedor." },
];
// Portuguese accented letters are not JavaScript \w characters. Use explicit
// letter boundaries so nouns such as "publicações" never match "publica".
const EXPLICIT_WRITE = /(?:^|[^a-zà-ÿ])(?:agenda(?:r)?\s+(?:uma?\s+)?(?:reuniao|reunião|evento|consulta|compromisso|publicacao|publicação|post)|cria|criar|adiciona|adicionar|apaga|apagar|elimina|eliminar|remove|remover|altera|alterar|edita|editar|atualiza|atualizar|modifica|modificar|marca|marcar|move|mover|reagenda|reagendar|agendar|cancela|cancelar|envia|enviar|publica|publique|publicar|partilha|partilhar|compra|comprar|vende|vender|paga|pagar)(?=$|[^a-zà-ÿ])/i;

function uniqueIntents(goal: string): OrchestratorIntent[] {
  const searchable = goal.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const found = TOPIC_PATTERNS.filter(item => item.pattern.test(searchable)).map(item => item.intent);
  if (found.length) return [...new Set(found)];
  return [createExecutionPlan(goal).intent];
}

const INTENT_EXAMPLES: Record<OrchestratorIntent, string> = {
  conversation: "explica este assunto",
  research: "pesquisa na web",
  calendar: "consulta a minha agenda",
  tasks: "mostra as minhas tarefas",
  metricool: "mostra o estado da Metricool",
  business: "mostra o meu negócio",
  learning: "mostra a minha memória",
  agents: "mostra agentes",
  status: "estado do sistema",
  help: "ajuda",
};

/** Deterministic plan only: no provider calls, writes, or external side effects. */
export function createAgentPlan(goal: string): AgentPlan {
  const normalized = typeof goal === "string" ? goal.trim() : "";
  if (!normalized || normalized.length > 2000) {
    return { version: 1, goal: normalized.slice(0, 2000), status: "needs_clarification", steps: [], executionPolicy: "allow_list_only", writesEnabled: false };
  }

  const writeRequested = EXPLICIT_WRITE.test(normalized);
  const intents = uniqueIntents(normalized);
  const steps: PlannedStep[] = intents.map((intent, index) => {
    const plan = createExecutionPlan(INTENT_EXAMPLES[intent]);
    const research = intent === "research";
    const stepId = "step-" + String(index + 1);
    const reason = writeRequested
      ? "O pedido inclui uma alteração. Este planeador apenas prepara; nenhuma escrita é executada."
      : TOPIC_PATTERNS.find(item => item.intent === intent)?.reason || "Encaminhar para a capacidade conversacional segura.";
    const confirmation = writeRequested || research;
    return {
      id: stepId,
      intent,
      capability: plan.capability,
      agent: plan.agent,
      action: confirmation ? "confirm" : intent === "conversation" ? "prepare" : "read",
      requiresUserConfirmation: confirmation,
      dependsOn: index === 0 ? [] : ["step-" + String(index)],
      reason,
    };
  });

  return { version: 1, goal: normalized, status: "ready", steps, executionPolicy: "allow_list_only", writesEnabled: false };
}
