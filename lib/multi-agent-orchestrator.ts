import { executeGoalPlan, type GoalCapability, type GoalEngineEvent, type GoalPlan, type GoalStepResult } from "./autonomous-goal-engine.ts";
import {
  dispatchReadOnlyCapability,
  type CapabilityExecutionContext,
  type CapabilityHandlers,
  type CapabilityId,
} from "./jarvis-runtime.ts";

export type MultiAgentStep = Readonly<{
  id: string;
  capability: CapabilityId;
  agent: string;
  input: Readonly<Record<string, unknown>>;
}>;

export type MultiAgentPlan = Readonly<{
  version: 1;
  policy: "read_only";
  strategy: "sequential";
  steps: readonly MultiAgentStep[];
}>;

export type MultiAgentStepResult = Readonly<{
  stepId: string;
  capability: CapabilityId;
  agent: string;
  status: "completed" | "failed" | "skipped";
  result?: unknown;
  error?: string;
}>;

export type MultiAgentExecution = Readonly<{
  status: "completed" | "partial" | "failed";
  policy: "read_only";
  results: readonly MultiAgentStepResult[];
}>;

const STEP_DEFINITIONS: Record<string, Omit<MultiAgentStep, "id">> = {
  calendar: { capability: "calendar.read", agent: "Google Calendar", input: { windowDays: 7 } },
  tasks: { capability: "todoist.read", agent: "Todoist", input: { limit: 30 } },
  metricool: { capability: "metricool.read", agent: "Metricool", input: { windowDays: 30 } },
  business: { capability: "business.read", agent: "ALEX Business Manager", input: {} },
  learning: { capability: "learning.read", agent: "ALEX Core", input: {} },
};

/** Applies the requested Lisbon-day scope before executing read-only Calendar and Todoist steps. */
function lisbonToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value || "";
  return part("year") + "-" + part("month") + "-" + part("day");
}

const READ_PATTERNS: Array<[keyof typeof STEP_DEFINITIONS, RegExp]> = [
  ["calendar", /\b(agenda|calendario|compromissos|eventos)\b/i],
  ["tasks", /\b(tarefas|todoist)\b/i],
  ["metricool", /\b(metricool|metricas sociais|metricas do instagram|redes sociais)\b/i],
  ["business", /\b(meu negocio|estado do negocio|produtos digitais)\b/i],
  ["learning", /\b(minha memoria|memoria de aprendizagem|aprendizagens guardadas)\b/i],
];

/**
 * Creates a bounded plan only when the user explicitly asks for two or more
 * supported read-only domains. Writes and unknown requests never become steps.
 */
export function createMultiAgentPlan(message: string): MultiAgentPlan | null {
  if (typeof message !== "string" || !message.trim() || message.length > 2000) return null;
  const normalized = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(cria|criar|adiciona|adicionar|apaga|elimina|remove|altera|edita|atualiza|modifica|reagenda|cancela|envia|publica|partilha|compra|paga|transfere|desliga|liga)\b/.test(normalized)) return null;
  if (/\b(pesquisa|pesquisar|procura|procurar|internet|web|browser|navega|navegar|luzes|dispositivos|home assistant|financas|financeiro)\b/.test(normalized)) return null;
  if (!/\b(e|tambem|também|compara|cruza|juntamente)\b/.test(normalized)) return null;

  const selected = READ_PATTERNS.filter(([, pattern]) => pattern.test(normalized)).map(([key]) => key);
  const unique = [...new Set(selected)];
  if (unique.length < 2 || unique.length > 4) return null;

  const asksToday = /\bhoje\b/.test(normalized);
  const steps = unique.map((key, index) => {
    const definition = STEP_DEFINITIONS[key];
    const input = asksToday && key === "calendar" ? { windowDays: 1 }
      : asksToday && key === "tasks" ? { limit: 30, dueDate: lisbonToday() }
      : definition.input;
    return { id: "step-" + (index + 1), ...definition, input };
  });
  return Object.freeze({ version: 1, policy: "read_only", strategy: "sequential", steps });
}

/**
 * Executes only server-supplied handlers, sequentially, with per-capability
 * validation and timeout. Stops on first failure; never retries or writes.
 */
export async function executeMultiAgentPlan<T>(
  plan: MultiAgentPlan,
  handlers: CapabilityHandlers<T>,
  context: CapabilityExecutionContext,
  onStep?: (event: MultiAgentStepResult) => Promise<void> | void,
  onGoalEvent?: (event: GoalEngineEvent) => Promise<void> | void,
): Promise<MultiAgentExecution> {
  if (!plan || plan.version !== 1 || plan.policy !== "read_only" ||
      plan.strategy !== "sequential" || !Array.isArray(plan.steps) ||
      plan.steps.length < 2 || plan.steps.length > 4) {
    throw new Error("Invalid multi-agent plan.");
  }
  // Validate every planner output against the server-owned allow-list before
  // constructing the central goal plan. Never derive trusted capabilities
  // from caller-controlled step values.
  for (let index = 0; index < plan.steps.length; index += 1) {
    const step = plan.steps[index];
    const expected = Object.values(STEP_DEFINITIONS).find(item =>
      item.capability === step.capability && item.agent === step.agent
    );
    const validInput = step.capability === "calendar.read"
      ? step.input?.windowDays === 7 || step.input?.windowDays === 1
      : step.capability === "todoist.read"
        ? step.input?.limit === 30 && (Object.keys(step.input).length === 1 ||
          (Object.keys(step.input).length === 2 && typeof step.input.dueDate === "string" &&
           /^\d{4}-\d{2}-\d{2}$/.test(step.input.dueDate)))
        : JSON.stringify(step.input) === JSON.stringify(expected?.input);
    if (!expected || step.id !== "step-" + (index + 1) || !validInput ||
        (step.capability !== "calendar.read" && step.capability !== "todoist.read" &&
         !["metricool.read", "business.read", "learning.read"].includes(step.capability))) {
      throw new Error("Step is not in the server allow-list.");
    }
  }

  const goalPlan: GoalPlan = {
    version: 1,
    goal: "Executar a consulta conjunta read-only pedida pelo proprietário.",
    steps: plan.steps.map((step, index) => ({
      id: step.id,
      capability: step.capability,
      input: step.input,
      dependsOn: index === 0 ? [] : [plan.steps[index - 1].id],
    })),
  };
  const registry: GoalCapability[] = plan.steps.map(step => ({
    id: step.capability,
    agent: step.agent,
    access: "read" as const,
    idempotent: true,
    maxAttempts: 1,
  })).filter((item, index, all) => all.findIndex(candidate => candidate.id === item.id) === index);
  const outputs = new Map<string, unknown>();
  const execution = await executeGoalPlan(goalPlan, registry, {
    execute: async (capability, input, stepContext) => {
      const step = plan.steps.find(item => item.id === stepContext.stepId);
      if (!step || step.capability !== capability.id) throw new Error("Goal engine capability mismatch.");
      const output = await dispatchReadOnlyCapability<T>(
        step.capability, input, handlers, context, { timeoutMs: 20_000 },
      );
      outputs.set(step.id, output);
      return output;
    },
    verify: async (_capability, _input, output) => ({
      ok: output !== undefined && output !== null,
      evidence: "O handler autorizado devolveu um resultado; a etapa foi concluída.",
      reason: "O handler não devolveu um resultado verificável.",
    }),
    onEvent: async event => {
      await onGoalEvent?.(event);
      if (!onStep) return;
      if (event.type === "step.verified") {
        const step = plan.steps.find(item => item.id === event.stepId);
        if (step) await onStep({
          stepId: step.id, capability: step.capability, agent: step.agent,
          status: "completed", result: outputs.get(step.id),
        });
      } else if (event.type === "step.failed") {
        const step = plan.steps.find(item => item.id === event.stepId);
        if (step) await onStep({
          stepId: step.id, capability: step.capability, agent: step.agent,
          status: "failed", error: event.reason,
        });
      }
    },
  });
  const results: MultiAgentStepResult[] = execution.results.map((item: GoalStepResult) => ({
    stepId: item.stepId,
    capability: item.capability as CapabilityId,
    agent: item.agent,
    status: item.status === "needs_approval" ? "failed" : item.status,
    ...(item.output !== undefined ? { result: item.output } : {}),
    ...(item.error ? { error: item.error } : {}),
  }));
  const status: MultiAgentExecution["status"] =
    execution.status === "needs_approval" ? "failed" :
    execution.status === "partial" ? "partial" :
    execution.status;
  return { status, policy: "read_only", results };
}
