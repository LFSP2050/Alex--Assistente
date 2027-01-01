export type GoalToolAccess = "read" | "isolated_write" | "protected";

export type GoalCapability = Readonly<{
  id: string;
  agent: string;
  access: GoalToolAccess;
  idempotent: boolean;
  maxAttempts: number;
}>;

export type GoalStep = Readonly<{
  id: string;
  capability: string;
  input: Readonly<Record<string, unknown>>;
  dependsOn: readonly string[];
}>;

export type GoalPlan = Readonly<{
  version: 1;
  goal: string;
  steps: readonly GoalStep[];
}>;

export type GoalStepResult = Readonly<{
  stepId: string;
  capability: string;
  agent: string;
  status: "completed" | "failed" | "skipped" | "needs_approval";
  attempts: number;
  output?: unknown;
  evidence?: string;
  error?: string;
}>;

export type GoalExecution = Readonly<{
  status: "completed" | "partial" | "failed" | "needs_approval";
  results: readonly GoalStepResult[];
}>;

export type GoalEngineEvent =
  | { type: "step.started"; stepId: string; attempt: number }
  | { type: "step.retrying"; stepId: string; attempt: number; reason: string }
  | { type: "step.verified"; stepId: string; evidence: string }
  | { type: "step.failed"; stepId: string; reason: string }
  | { type: "approval.required"; stepId: string; capability: string }
  | { type: "goal.finished"; status: GoalExecution["status"]; completedSteps: number; totalSteps: number };

export type GoalEngineHandlers = Readonly<{
  execute: (capability: GoalCapability, input: Readonly<Record<string, unknown>>, context: { goal: string; stepId: string; attempt: number }) => Promise<unknown>;
  verify: (capability: GoalCapability, input: Readonly<Record<string, unknown>>, output: unknown) => Promise<{ ok: boolean; evidence?: string; reason?: string }>;
  onEvent?: (event: GoalEngineEvent) => Promise<void> | void;
}>;

const MAX_GOAL_CHARS = 2000;
const MAX_STEPS = 8;
const MAX_INPUT_KEYS = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

/** Validates the complete plan before any capability can run. */
export function validateGoalPlan(
  plan: GoalPlan,
  capabilities: readonly GoalCapability[],
): { ok: true; order: readonly GoalStep[] } | { ok: false; error: string } {
  if (!plan || plan.version !== 1 || typeof plan.goal !== "string" ||
      !plan.goal.trim() || plan.goal.length > MAX_GOAL_CHARS ||
      !Array.isArray(plan.steps) || plan.steps.length < 1 || plan.steps.length > MAX_STEPS) {
    return { ok: false, error: "Invalid goal plan bounds or version." };
  }

  const registry = new Map<string, GoalCapability>();
  for (const item of capabilities) {
    if (!item || !/^[a-z][a-z0-9_.-]{1,63}$/.test(item.id) ||
        typeof item.agent !== "string" || !item.agent.trim() ||
        !["read", "isolated_write", "protected"].includes(item.access) ||
        typeof item.idempotent !== "boolean" ||
        !Number.isInteger(item.maxAttempts) || item.maxAttempts < 1 || item.maxAttempts > 3 ||
        registry.has(item.id)) return { ok: false, error: "Invalid capability registry." };
    registry.set(item.id, item);
  }

  const byId = new Map<string, GoalStep>();
  for (const step of plan.steps) {
    if (!step || !/^[a-z][a-z0-9_-]{0,47}$/.test(step.id) || byId.has(step.id) ||
        !registry.has(step.capability) || !isRecord(step.input) ||
        Object.keys(step.input).length > MAX_INPUT_KEYS ||
        !Array.isArray(step.dependsOn) || step.dependsOn.some((id: unknown) => typeof id !== "string")) {
      return { ok: false, error: "Invalid or unregistered goal step." };
    }
    byId.set(step.id, step);
  }

  const indegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const step of plan.steps) {
    const uniqueDeps = new Set<string>(step.dependsOn as readonly string[]);
    if (uniqueDeps.size !== step.dependsOn.length || uniqueDeps.has(step.id)) {
      return { ok: false, error: "Duplicate or self dependency." };
    }
    for (const dependency of uniqueDeps) {
      if (!byId.has(dependency)) return { ok: false, error: "Unknown step dependency." };
      dependents.set(dependency, [...(dependents.get(dependency) || []), step.id]);
    }
    indegree.set(step.id, uniqueDeps.size);
  }

  const ready = plan.steps.filter(step => indegree.get(step.id) === 0);
  const order: GoalStep[] = [];
  while (ready.length) {
    const step = ready.shift()!;
    order.push(step);
    for (const child of dependents.get(step.id) || []) {
      const next = (indegree.get(child) || 0) - 1;
      indegree.set(child, next);
      if (next === 0) ready.push(byId.get(child)!);
    }
  }
  if (order.length !== plan.steps.length) return { ok: false, error: "Goal plan contains a dependency cycle." };
  return { ok: true, order };
}

/**
 * Bounded DAG executor. Protected capabilities stop at an approval gate.
 * Retries are allowed only for explicitly idempotent capabilities; every
 * successful action must pass its verifier before dependants can run.
 * Callers persist events/results in their durable task store or Workflow.
 */
export async function executeGoalPlan(
  plan: GoalPlan,
  capabilities: readonly GoalCapability[],
  handlers: GoalEngineHandlers,
): Promise<GoalExecution> {
  const validated = validateGoalPlan(plan, capabilities);
  if (!validated.ok) throw new Error(validated.error);
  const registry = new Map(capabilities.map(item => [item.id, item]));
  const results: GoalStepResult[] = [];
  const completed = new Set<string>();
  let approvalRequired = false;

  for (const step of validated.order) {
    if (step.dependsOn.some(id => !completed.has(id))) {
      results.push({ stepId: step.id, capability: step.capability, agent: registry.get(step.capability)!.agent, status: "skipped", attempts: 0, error: "A dependency did not complete and verify." });
      continue;
    }

    const capability = registry.get(step.capability)!;
    if (capability.access === "protected") {
      approvalRequired = true;
      const event: GoalEngineEvent = { type: "approval.required", stepId: step.id, capability: step.capability };
      await handlers.onEvent?.(event);
      results.push({ stepId: step.id, capability: step.capability, agent: capability.agent, status: "needs_approval", attempts: 0, error: "Owner approval is required before this capability can run." });
      continue;
    }

    const maxAttempts = capability.idempotent ? capability.maxAttempts : 1;
    let finalResult: GoalStepResult | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      await handlers.onEvent?.({ type: "step.started", stepId: step.id, attempt });
      try {
        const output = await handlers.execute(capability, step.input, { goal: plan.goal, stepId: step.id, attempt });
        const verification = await handlers.verify(capability, step.input, output);
        if (verification.ok) {
          const evidence = (verification.evidence || "Verifier confirmou o resultado.").slice(0, 500);
          await handlers.onEvent?.({ type: "step.verified", stepId: step.id, evidence });
          finalResult = { stepId: step.id, capability: step.capability, agent: capability.agent, status: "completed", attempts: attempt, output, evidence };
          completed.add(step.id);
          break;
        }
        const reason = (verification.reason || "Result verification failed.").slice(0, 300);
        if (attempt < maxAttempts) await handlers.onEvent?.({ type: "step.retrying", stepId: step.id, attempt, reason });
        else {
          await handlers.onEvent?.({ type: "step.failed", stepId: step.id, reason });
          finalResult = { stepId: step.id, capability: step.capability, agent: capability.agent, status: "failed", attempts: attempt, output, error: reason };
        }
      } catch (error) {
        const reason = (error instanceof Error ? error.message : "Capability execution failed.").slice(0, 300);
        if (attempt < maxAttempts) await handlers.onEvent?.({ type: "step.retrying", stepId: step.id, attempt, reason });
        else {
          await handlers.onEvent?.({ type: "step.failed", stepId: step.id, reason });
          finalResult = { stepId: step.id, capability: step.capability, agent: capability.agent, status: "failed", attempts: attempt, error: reason };
        }
      }
    }
    if (finalResult) results.push(finalResult);
  }

  const failed = results.some(item => item.status === "failed");
  const allComplete = results.length === plan.steps.length && results.every(item => item.status === "completed");
  const execution: GoalExecution = {
    status: approvalRequired ? "needs_approval" : allComplete ? "completed" : failed ? (completed.size ? "partial" : "failed") : "partial",
    results,
  };
  await handlers.onEvent?.({
    type: "goal.finished",
    status: execution.status,
    completedSteps: completed.size,
    totalSteps: plan.steps.length,
  });
  return execution;
}
