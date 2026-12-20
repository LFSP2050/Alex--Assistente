import { createHash } from "node:crypto";
import { seal, unseal } from "./crypto-seal.ts";
import type { D1PrivateStore, PrivateRecord } from "./d1-private-store.ts";
import type { AgentPlan } from "./agent-planner.ts";
import { createExecutionJob, executionIdempotencyKey, type ExecutionJob } from "./orchestrator-executor.ts";

const PREFIX = "orchestrator:job:v1:";

function ownerDigest(ownerId: string) {
  if (!ownerId || ownerId.length > 256) throw new Error("Invalid execution owner.");
  return createHash("sha256").update(ownerId).digest("hex");
}

function recordKey(ownerId: string, idempotencyKey: string) {
  return PREFIX + ownerDigest(ownerId) + ":" + executionIdempotencyKey(ownerId, idempotencyKey);
}

function decodeJob(record: PrivateRecord): ExecutionJob {
  let envelope: { sealed?: unknown };
  try { envelope = JSON.parse(record.value) as { sealed?: unknown }; }
  catch { throw new Error("Stored execution job is malformed; refusing to overwrite it."); }
  if (typeof envelope.sealed !== "string") throw new Error("Stored execution job is not encrypted.");
  const job = unseal<ExecutionJob>(envelope.sealed);
  if (!job || job.version !== 1 || typeof job.id !== "string" ||
      typeof job.ownerId !== "string" || !Array.isArray(job.steps) ||
      !["queued", "running", "completed", "failed", "blocked"].includes(job.status)) {
    throw new Error("Stored execution job failed validation; refusing to overwrite it.");
  }
  return job;
}

/** Creates one owner-scoped durable job; retries with the same key return the original job. */
export async function createOrLoadExecutionJob(
  store: D1PrivateStore,
  plan: AgentPlan,
  ownerId: string,
  idempotencyKey: string,
  now?: string,
): Promise<{ job: ExecutionJob; version: number; created: boolean }> {
  const job = createExecutionJob(plan, ownerId, idempotencyKey, now);
  const key = recordKey(ownerId, idempotencyKey);
  const created = await store.createOnly(key, JSON.stringify({ sealed: seal(job) }));
  const record = await store.read(key);
  if (!record) throw new Error("Execution job could not be verified in private storage.");
  const saved = decodeJob(record);
  if (saved.ownerId !== ownerId || saved.planHash !== job.planHash || saved.id !== job.id) {
    throw new Error("Idempotency key already belongs to a different execution plan.");
  }
  return { job: saved, version: record.version, created };
}

/** Compare-and-swap prevents two Worker isolates from advancing the same job concurrently. */
export async function saveExecutionJob(
  store: D1PrivateStore,
  job: ExecutionJob,
  expectedVersion: number,
): Promise<{ job: ExecutionJob; version: number }> {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error("Invalid execution job version.");
  if (!/^[a-f0-9]{64}$/.test(job.idempotencyKey)) throw new Error("Invalid stored execution idempotency digest.");
  const key = PREFIX + ownerDigest(job.ownerId) + ":" + job.idempotencyKey;
  const saved = await store.compareAndSwap(key, expectedVersion, JSON.stringify({ sealed: seal(job) }));
  if (!saved) throw new Error("Execution job changed concurrently; reload it before retrying.");
  const verified = await store.read(key);
  if (!verified) throw new Error("Execution job update could not be verified.");
  const decoded = decodeJob(verified);
  if (decoded.id !== job.id || decoded.updatedAt !== job.updatedAt || decoded.status !== job.status) {
    throw new Error("Execution job update failed verification.");
  }
  return { job: decoded, version: verified.version };
}

export function readExecutionJob(store: D1PrivateStore, ownerId: string, idempotencyKey: string) {
  return store.read(recordKey(ownerId, idempotencyKey)).then(record => record ? {
    job: decodeJob(record), version: record.version,
  } : null);
}
