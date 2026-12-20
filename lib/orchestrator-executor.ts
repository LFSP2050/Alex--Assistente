import { createHash } from "node:crypto";
import type { AgentPlan, PlannedStep } from "./agent-planner.ts";

export type ExecutionStepStatus = "pending" | "running" | "completed" | "failed" | "blocked";
export type ExecutionJobStatus = "queued" | "running" | "completed" | "failed" | "blocked";

export type ExecutionStep = PlannedStep & {
  status: ExecutionStepStatus;
  attempts: number;
  startedAt: string | null;
  completedAt: string | null;
  errorCode: string | null;
};

export type ExecutionResult = { stepId: string; intent: string; result: unknown };

export type ExecutionJob = {
  version: 1;
  id: string;
  ownerId: string;
  idempotencyKey: string;
  planHash: string;
  status: ExecutionJobStatus;
  createdAt: string;
  updatedAt: string;
  steps: ExecutionStep[];
  results: ExecutionResult[];
  policy: "read_only_until_executor_enabled";
};

const MAX_STEPS = 12;
const MAX_RESULT_BYTES = 8_192;
const MAX_TOTAL_RESULT_BYTES = 32_768;
const MAX_IDEMPOTENCY_KEY = 128;
const SAFE_INTENTS = new Set(["calendar", "tasks", "metricool", "business", "learning", "research", "agents", "status", "help"]);

const EXECUTION_COMMANDS: Record<string, string> = {
  calendar: "consulta a minha agenda",
  tasks: "mostra as minhas tarefas",
  metricool: "mostra o estado da Metricool",
  business: "mostra o meu negócio",
  learning: "mostra a minha memória",
  agents: "agentes",
  status: "estado do sistema",
  help: "ajuda",
};

/** Preserve the user's requested read scope when routing a planned step. */
export function commandForExecutionStep(intent: string, goal: string): string | null {
  if (intent === "metricool") {
    const normalized = goal.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (/\b(publicacoes|posts|publicados|agendados|planeador)\b/.test(normalized)) {
      return "mostra publicações agendadas na Metricool";
    }
  }
  return EXECUTION_COMMANDS[intent] ?? null;
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function safePlan(plan: AgentPlan): boolean {
  return Boolean(plan && plan.version === 1 && plan.status === "ready" &&
    plan.executionPolicy === "allow_list_only" && plan.writesEnabled === false &&
    Array.isArray(plan.steps) && plan.steps.length > 0 && plan.steps.length <= MAX_STEPS &&
    plan.steps.every((step, index) =>
      SAFE_INTENTS.has(step.intent) &&
      typeof step.id === "string" && step.id === "step-" + (index + 1) &&
      typeof step.capability === "string" && /^[a-z.]{3,80}$/.test(step.capability) &&
      typeof step.agent === "string" && step.agent.length <= 80 &&
      Array.isArray(step.dependsOn) &&
      (index === 0 ? step.dependsOn.length === 0 : step.dependsOn.length === 1 && step.dependsOn[0] === "step-" + index) &&
      (step.action === "read" || step.action === "prepare" || step.action === "confirm") &&
      typeof step.requiresUserConfirmation === "boolean" &&
      (step.action !== "confirm" || step.requiresUserConfirmation)
    ));
}

/** Recover only abandoned read-only work. Running jobs get a five-minute lease. */
export function recoverInterruptedExecutionJob(
  job: ExecutionJob,
  now = new Date().toISOString(),
  staleAfterMs = 5 * 60_000,
): ExecutionJob | null {
  const nowMs = Date.parse(now);
  const updatedMs = Date.parse(job.updatedAt);
  if (!Number.isFinite(nowMs) || !Number.isFinite(updatedMs) || !Number.isFinite(staleAfterMs) || staleAfterMs < 1) {
    throw new Error("Invalid execution recovery timestamp.");
  }
  if (job.status === "queued") {
    if (job.steps.some(step => step.status === "running")) throw new Error("Queued execution job contains a running step.");
    return job.steps.some(step => step.status === "pending") ? job : null;
  }
  if (job.status !== "running" || nowMs - updatedMs < staleAfterMs) return null;
  const running = job.steps.filter(step => step.status === "running");
  if (running.length !== 1) throw new Error("Stale execution job has an inconsistent running-step state.");
  const interrupted = running[0];
  if (interrupted.action !== "read" || interrupted.requiresUserConfirmation ||
      (job.results ?? []).some(result => result.stepId === interrupted.id)) {
    throw new Error("Only unconfirmed read-only steps without a stored result can be recovered.");
  }
  return {
    ...job,
    status: "queued",
    updatedAt: now,
    steps: job.steps.map(step => step.id === interrupted.id
      ? { ...step, status: "pending" as const, completedAt: null, errorCode: "recovered_after_interruption" }
      : step),
  };
}

export type ReadDispatchResponse = { ok: boolean; status: number; payload: any };

export type ReadExecutionOutcome = {
  job: ExecutionJob;
  failure?: { status: number; message: string };
};

/**
 * Executes allow-listed read steps sequentially. Dispatch and persistence are
 * injected so the exact production loop can be tested without provider calls.
 */
export async function runReadOnlyExecution(
  initialJob: ExecutionJob,
  goal: string,
  dispatch: (command: string) => Promise<ReadDispatchResponse>,
  persist: (job: ExecutionJob) => Promise<ExecutionJob>,
): Promise<ReadExecutionOutcome> {
  let job = initialJob;
  while (job.steps.some(step => step.status === "pending")) {
    const next = job.steps.find(step => step.status === "pending")!;
    const command = commandForExecutionStep(next.intent, goal);
    if (!command || next.action !== "read" || next.requiresUserConfirmation) {
      job = {
        ...job,
        steps: job.steps.map(step => step.id === next.id ? { ...step, status: "blocked", errorCode: "not_allowlisted" } : step),
        status: "blocked",
        updatedAt: new Date().toISOString(),
      };
      job = await persist(job);
      break;
    }

    job = startNextExecutionStep(job);
    job = await persist(job);

    let dispatched: ReadDispatchResponse;
    try {
      dispatched = await dispatch(command);
    } catch {
      job = failExecutionStep(job, next.id, "dispatch_exception");
      job = await persist(job);
      return {
        job,
        failure: {
          status: 502,
          message: "A integração falhou durante a consulta. O passo foi marcado como falhado e não será repetido automaticamente.",
        },
      };
    }
    const payload = dispatched.payload;
    if (!dispatched.ok || payload?.executed !== true || payload?.status !== "completed") {
      const errorCode = dispatched.status === 401 ? "integration_auth_required" : dispatched.status === 429 ? "rate_limited" : "agent_read_failed";
      job = failExecutionStep(job, next.id, errorCode);
      job = await persist(job);
      return {
        job,
        failure: {
          status: dispatched.status === 401 || dispatched.status === 429 ? dispatched.status : 502,
          message: payload?.error || payload?.message || "A leitura do agente falhou; não foi repetida.",
        },
      };
    }

    job = recordExecutionResult(job, next.id, next.intent, payload);
    job = completeExecutionStep(job, next.id);
    job = await persist(job);
  }
  return { job };
}

/** Stable owner-scoped key: the raw user-supplied key is never stored in D1. */
export function executionIdempotencyKey(ownerId: string, key: string): string {
  if (!ownerId || ownerId.length > 256 || !key || key.length > MAX_IDEMPOTENCY_KEY || key.trim() !== key) {
    throw new Error("Invalid execution idempotency input.");
  }
  return digest("alex-execution-v1:" + ownerId + ":" + key);
}

/** Creates a durable-job payload only. No provider, agent, or external action is called. */
export function createExecutionJob(plan: AgentPlan, ownerId: string, idempotencyKey: string, now = new Date().toISOString()): ExecutionJob {
  if (!safePlan(plan)) throw new Error("Plan is not eligible for execution.");
  if (!ownerId || ownerId.length > 256) throw new Error("Invalid execution owner.");
  if (!Number.isFinite(Date.parse(now))) throw new Error("Invalid execution timestamp.");
  const key = executionIdempotencyKey(ownerId, idempotencyKey);
  const planHash = digest(JSON.stringify(plan));
  const id = digest(ownerId + ":" + key + ":" + planHash).slice(0, 32);
  return {
    version: 1, id, ownerId, idempotencyKey: key, planHash,
    status: "queued", createdAt: now, updatedAt: now,
    steps: plan.steps.map((step: PlannedStep) => ({
      ...step, dependsOn: [...step.dependsOn], status: "pending",
      attempts: 0, startedAt: null, completedAt: null, errorCode: null,
    })),
    results: [],
    policy: "read_only_until_executor_enabled",
  };
}

export function startNextExecutionStep(job: ExecutionJob, now = new Date().toISOString()): ExecutionJob {
  if (job.status !== "queued" && job.status !== "running") throw new Error("Execution job is not runnable.");
  if (job.steps.some(step => step.status === "running")) throw new Error("An execution step is already running.");
  const nextIndex = job.steps.findIndex(step => step.status === "pending");
  if (nextIndex < 0) throw new Error("No pending execution step remains.");
  const step = job.steps[nextIndex];
  if (step.requiresUserConfirmation || step.action !== "read") {
    const steps = job.steps.map((item, index) => index === nextIndex ? { ...item, status: "blocked" as const, errorCode: "confirmation_required" } : item);
    return { ...job, steps, status: "blocked", updatedAt: now };
  }
  const dependenciesComplete = step.dependsOn.every(id => job.steps.some(item => item.id === id && item.status === "completed"));
  if (!dependenciesComplete) throw new Error("Execution dependencies are not complete.");
  const steps = job.steps.map((item, index) => index === nextIndex
    ? { ...item, status: "running" as const, attempts: item.attempts + 1, startedAt: now, completedAt: null, errorCode: null }
    : item);
  return { ...job, steps, status: "running", updatedAt: now };
}


function redactSensitiveText(value: string): string {
  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\b(access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|api[_-]?key|password|authorization|cookie)\s*([=:])\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1$2[REDACTED]")
    .replace(/\b(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g, "[REDACTED_JWT]");
}
function sanitizeResult(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") {
    const redacted = redactSensitiveText(value);
    return redacted.length > 4_000 ? redacted.slice(0, 4_000) + "[truncated]" : redacted;
  }
  if (Array.isArray(value)) return value.slice(0, 100).map(item => sanitizeResult(item, depth + 1));
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 100)) {
      if (/(token|secret|password|authorization|cookie|credential|api.?key)/i.test(key)) continue;
      output[key] = sanitizeResult(item, depth + 1);
    }
    return output;
  }
  return null;
}

/** Stores a bounded, credential-redacted read result inside the encrypted job. */
export function recordExecutionResult(job: ExecutionJob, stepId: string, intent: string, result: unknown): ExecutionJob {
  if (job.status !== "running" || !job.steps.some(step => step.id === stepId && step.status === "running")) {
    throw new Error("Execution result does not belong to a running step.");
  }
  if ((job.results ?? []).some(item => item.stepId === stepId)) throw new Error("Execution result already exists for this step.");
  const safe = sanitizeResult(result);
  let serialized = JSON.stringify(safe);
  if (new TextEncoder().encode(serialized).byteLength > MAX_RESULT_BYTES) {
    serialized = JSON.stringify({ unavailable: true, reason: "result_too_large" });
  }
  const existingBytes = new TextEncoder().encode(JSON.stringify(job.results ?? [])).byteLength;
  if (existingBytes + new TextEncoder().encode(serialized).byteLength > MAX_TOTAL_RESULT_BYTES) {
    serialized = JSON.stringify({ unavailable: true, reason: "job_result_limit" });
  }
  const stored = JSON.parse(serialized) as unknown;
  return { ...job, results: [...(job.results ?? []), { stepId, intent, result: stored }] };
}

export function completeExecutionStep(job: ExecutionJob, stepId: string, now = new Date().toISOString()): ExecutionJob {
  if (job.status !== "running") throw new Error("Execution job is not running.");
  const running = job.steps.find(step => step.id === stepId && step.status === "running");
  if (!running) throw new Error("Execution step is not running.");
  const steps = job.steps.map(step => step.id === stepId ? { ...step, status: "completed" as const, completedAt: now } : step);
  const status: ExecutionJobStatus = steps.every(step => step.status === "completed") ? "completed" : "queued";
  return { ...job, steps, status, updatedAt: now };
}

export function failExecutionStep(job: ExecutionJob, stepId: string, errorCode: string, now = new Date().toISOString()): ExecutionJob {
  if (job.status !== "running") throw new Error("Execution job is not running.");
  if (!/^[a-z0-9_]{1,48}$/.test(errorCode)) throw new Error("Invalid execution error code.");
  const running = job.steps.find(step => step.id === stepId && step.status === "running");
  if (!running) throw new Error("Execution step is not running.");
  const steps = job.steps.map(step => step.id === stepId ? { ...step, status: "failed" as const, errorCode, completedAt: now } : step);
  return { ...job, steps, status: "failed", updatedAt: now };
}
