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

function uniqueIntents(goal: string): OrchestratorIntent[] {
  const found = TOPIC_PATTERNS.filter(item => item.pattern.test(goal)).map(item => item.intent);
  if (found.length) return [...new Set(found)];
  const inferred = createExecutionPlan(goal);
  return [inferred.intent];
}

/**
 * Produces a deterministic, auditable plan from the existing capability allow-list.
 * It never invokes providers or performs writes. Research is marked for explicit
 * approval because it may consume a metered provider quota.
 */
export function createAgentPlan(goal: string): AgentPlan {
  const normalized = typeof goal === "string" ? goal.trim() : "";
  if (!normalized || normalized.length > 2000) {
    return {
      version: 1,
      goal: normalized.slice(0, 2000),
      status: "needs_clarification",
      steps: [],
      executionPolicy: "allow_list_only",
      writesEnabled: false,
    };
  }

  const intents = uniqueIntents(normalized);
  const steps: PlannedStep[] = intents.map((intent, index) => {
    const plan = createExecutionPlan(intent === "research" ? "pesquisa na web" : intent);
    const research = intent === "research";
    const stepId = "step-" + String(index + 1);
    const reason = TOPIC_PATTERNS.find(item => item.intent === intent)?.reason || "Encaminhar para a capacidade conversacional segura.";
    return {
      id: stepId,
      intent,
      capability: plan.capability,
      agent: plan.agent,
      action: research ? "confirm" : intent === "conversation" ? "prepare" : "read",
      requiresUserConfirmation: research,
      dependsOn: index === 0 ? [] : ["step-" + String(index)],
      reason,
    };
  });

  return {
    version: 1,
    goal: normalized,
    status: "ready",
    steps,
    executionPolicy: "allow_list_only",
    writesEnabled: false,
  };
}
