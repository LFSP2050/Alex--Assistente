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
  policy: "read_only_until_executor_enabled";
};

const MAX_STEPS = 12;
const MAX_IDEMPOTENCY_KEY = 128;
const SAFE_INTENTS = new Set(["calendar", "tasks", "metricool", "business", "learning", "agents", "status", "help"]);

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
      step.dependsOn.every((dependency, dependencyIndex) => dependency === "step-" + (dependencyIndex + 1)) &&
      (index === 0 ? step.dependsOn.length === 0 : step.dependsOn.length === 1 && step.dependsOn[0] === "step-" + index) &&
      (step.action === "read" || step.action === "prepare" || step.action === "confirm") &&
      typeof step.requiresUserConfirmation === "boolean" &&
      (step.action !== "confirm" || step.requiresUserConfirmation)
    ));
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
    ? { ...item, status: "running" as const, attempts: item.attempts + 1, startedAt: now }
    : item);
  return { ...job, steps, status: "running", updatedAt: now };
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
