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
): Promise<MultiAgentExecution> {
  if (!plan || plan.version !== 1 || plan.policy !== "read_only" ||
      plan.strategy !== "sequential" || !Array.isArray(plan.steps) ||
      plan.steps.length < 2 || plan.steps.length > 4) {
    throw new Error("Invalid multi-agent plan.");
  }

  const results: MultiAgentStepResult[] = [];
  for (let index = 0; index < plan.steps.length; index += 1) {
    const step = plan.steps[index];
    const expected = Object.values(STEP_DEFINITIONS).find(item =>
      item.capability === step.capability && item.agent === step.agent
    );
    const validInput = step.capability === "calendar.read"
      ? step.input.windowDays === 7 || step.input.windowDays === 1
      : step.capability === "todoist.read"
        ? step.input.limit === 30 && (Object.keys(step.input).length === 1 ||
          (Object.keys(step.input).length === 2 && typeof step.input.dueDate === "string" &&
           /^\d{4}-\d{2}-\d{2}$/.test(step.input.dueDate)))
        : JSON.stringify(step.input) === JSON.stringify(expected?.input);
    if (!expected || step.id !== "step-" + (index + 1) || !validInput) {
      throw new Error("Step is not in the server allow-list.");
    }
    try {
      const result = await dispatchReadOnlyCapability<T>(
        step.capability, step.input, handlers, context, { timeoutMs: 20_000 },
      );
      const event: MultiAgentStepResult = {
        stepId: step.id, capability: step.capability, agent: step.agent,
        status: "completed", result,
      };
      results.push(event);
      await onStep?.(event);
    } catch (error) {
      const event: MultiAgentStepResult = {
        stepId: step.id, capability: step.capability, agent: step.agent,
        status: "failed",
        error: error instanceof Error ? error.message : "Execution failed.",
      };
      results.push(event);
      await onStep?.(event);
      for (const remaining of plan.steps.slice(index + 1)) {
        const skipped: MultiAgentStepResult = {
          stepId: remaining.id, capability: remaining.capability,
          agent: remaining.agent, status: "skipped",
        };
        results.push(skipped);
        await onStep?.(skipped);
      }
      return { status: results.some(item => item.status === "completed") ? "partial" : "failed", policy: "read_only", results };
    }
  }
  return { status: "completed", policy: "read_only", results };
}
