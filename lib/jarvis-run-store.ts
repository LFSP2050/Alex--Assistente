import { createHash, randomUUID } from "node:crypto";

export type RunEventType = "run.started" | "run.completed" | "run.failed";

export type RunEvent = {
  schemaVersion: 1;
  runId: string;
  ownerHash: string;
  eventType: RunEventType;
  capabilityId: string;
  agent: string;
  occurredAt: string;
  durationMs?: number;
  httpStatus?: number;
  failureCode?: "handler_error" | "http_error";
};

export type RunSummary = {
  runId: string;
  capabilityId: string;
  agent: string;
  status: "running" | "completed" | "failed" | "interrupted" | "reserved" | "reservation_uncertain";
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  httpStatus?: number;
};

const RUN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function hashRunOwner(owner: string) {
  if (typeof owner !== "string" || !owner.trim() || owner.length > 512) {
    throw new Error("Invalid run owner.");
  }
  return createHash("sha256").update(owner.trim().toLowerCase()).digest("hex");
}

export function createJarvisRunId() {
  return randomUUID();
}

function environmentScope(environment: string | undefined) {
  const scopedEnvironment = environment || process.env.VERCEL_ENV;
  if (scopedEnvironment === "production" || scopedEnvironment === "preview" || scopedEnvironment === "cloudflare") return scopedEnvironment;
  return "development";
}

export async function appendRunEventWithStore(
  owner: string,
  runId: string,
  event: Omit<RunEvent, "schemaVersion" | "runId" | "ownerHash" | "occurredAt">,
  createOnly: (pathname: string, value: string) => Promise<void>,
  options: { environment?: string; now?: number; eventId?: string } = {},
): Promise<RunEvent> {
  if (!RUN_ID_PATTERN.test(runId)) throw new Error("Invalid run ID.");
  if (!["run.started", "run.completed", "run.failed"].includes(event.eventType)) {
    throw new Error("Invalid run event type.");
  }
  if (!/^(?=.{3,64}$)[a-z]+(?:[.-][a-z]+)*$/.test(event.capabilityId) || !/^[A-Za-z0-9 ._-]{1,64}$/.test(event.agent)) {
    throw new Error("Invalid run metadata.");
  }
  if (event.durationMs !== undefined && (!Number.isInteger(event.durationMs) || event.durationMs < 0 || event.durationMs > 3_600_000)) {
    throw new Error("Invalid run duration.");
  }
  if (event.httpStatus !== undefined && (!Number.isInteger(event.httpStatus) || event.httpStatus < 100 || event.httpStatus > 599)) {
    throw new Error("Invalid HTTP status.");
  }

  const ownerHash = hashRunOwner(owner);
  const occurredAt = new Date(options.now ?? Date.now()).toISOString();
  const record: RunEvent = {
    schemaVersion: 1,
    runId,
    ownerHash,
    eventType: event.eventType,
    capabilityId: event.capabilityId,
    agent: event.agent,
    occurredAt,
    ...(event.durationMs === undefined ? {} : { durationMs: event.durationMs }),
    ...(event.httpStatus === undefined ? {} : { httpStatus: event.httpStatus }),
    ...(event.failureCode === undefined ? {} : { failureCode: event.failureCode }),
  };
  const eventId = options.eventId || randomUUID();
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) throw new Error("Invalid event ID.");
  const timestamp = String(options.now ?? Date.now()).padStart(13, "0");
  const pathname = "alex/private/jarvis/runs/" + environmentScope(options.environment) + "/" +
    ownerHash + "/" + runId + "/" + timestamp + "-" + eventId + ".json";

  await createOnly(pathname, JSON.stringify(record));
  return record;
}

export type RunReservation = {
  schemaVersion: 1;
  runId: string;
  ownerHash: string;
  idempotencyHash: string;
  createdAt: string;
  capabilityId?: string;
  agent?: string;
};

export async function reserveJarvisRunWithStore(
  owner: string,
  idempotencyKey: string,
  createOnly: (pathname: string, value: string) => Promise<void>,
  readExisting: (pathname: string) => Promise<string | null>,
  options: { environment?: string; now?: number; runId?: string; capabilityId?: string; agent?: string } = {},
): Promise<{ duplicate: boolean; reservation: RunReservation }> {
  if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    throw new Error("Invalid JARVIS idempotency key.");
  }
  const ownerHash = hashRunOwner(owner);
  const idempotencyHash = createHash("sha256").update(idempotencyKey).digest("hex");
  const runId = options.runId || createJarvisRunId();
  if (!RUN_ID_PATTERN.test(runId)) throw new Error("Invalid run ID.");
  const createdAt = new Date(options.now ?? Date.now()).toISOString();
  if (options.capabilityId !== undefined && !/^(?=.{3,64}$)[a-z]+(?:[.-][a-z]+)*$/.test(options.capabilityId)) throw new Error("Invalid reservation capability.");
  if (options.agent !== undefined && !/^[A-Za-z0-9 ._-]{1,64}$/.test(options.agent)) throw new Error("Invalid reservation agent.");
  const reservation: RunReservation = {
    schemaVersion: 1, runId, ownerHash, idempotencyHash, createdAt,
    ...(options.capabilityId ? { capabilityId: options.capabilityId } : {}),
    ...(options.agent ? { agent: options.agent } : {}),
  };
  const pathname = "alex/private/jarvis/requests/" + environmentScope(options.environment) + "/" +
    ownerHash + "/" + idempotencyHash + ".json";

  try {
    await createOnly(pathname, JSON.stringify(reservation));
    return { duplicate: false, reservation };
  } catch (writeError) {
    let existing: string | null = null;
    try {
      existing = await readExisting(pathname);
    } catch {
      throw writeError;
    }
    if (!existing) throw writeError;
    let parsed: RunReservation;
    try {
      parsed = JSON.parse(existing) as RunReservation;
    } catch {
      throw new Error("Existing JARVIS idempotency reservation is invalid.");
    }
    if (parsed?.schemaVersion !== 1 || parsed.ownerHash !== ownerHash ||
      parsed.idempotencyHash !== idempotencyHash || typeof parsed.runId !== "string" ||
      !RUN_ID_PATTERN.test(parsed.runId) || typeof parsed.createdAt !== "string" ||
      !Number.isFinite(Date.parse(parsed.createdAt)) ||
      (parsed.capabilityId !== undefined && !/^(?=.{3,64}$)[a-z]+(?:[.-][a-z]+)*$/.test(parsed.capabilityId)) ||
      (parsed.agent !== undefined && !/^[A-Za-z0-9 ._-]{1,64}$/.test(parsed.agent))) {
      throw new Error("Existing JARVIS idempotency reservation is invalid.");
    }
    return { duplicate: true, reservation: parsed };
  }
}

export async function executeTrackedReadOnlyRun<T>(args: {
  owner: string;
  capabilityId: string;
  agent: string;
  execute: () => Promise<T>;
  append: (runId: string, event: Omit<RunEvent, "schemaVersion" | "runId" | "ownerHash" | "occurredAt">) => Promise<void>;
  runId?: string;
  now?: () => number;
  onAuditFailure?: () => void;
}): Promise<T> {
  const runId = args.runId || createJarvisRunId();
  const startedAt = (args.now || Date.now)();
  await args.append(runId, { eventType: "run.started", capabilityId: args.capabilityId, agent: args.agent });

  try {
    const result = await args.execute();
    const status = result && typeof result === "object" && "status" in result &&
      typeof (result as { status?: unknown }).status === "number"
      ? (result as { status: number }).status
      : 200;
    const succeeded = status < 400;
    try {
      await args.append(runId, {
        eventType: succeeded ? "run.completed" : "run.failed",
        capabilityId: args.capabilityId,
        agent: args.agent,
        durationMs: Math.max(0, (args.now || Date.now)() - startedAt),
        httpStatus: status,
        ...(succeeded ? {} : { failureCode: "http_error" as const }),
      });
    } catch {
      args.onAuditFailure?.();
    }
    return result;
  } catch (error) {
    try {
      await args.append(runId, {
        eventType: "run.failed",
        capabilityId: args.capabilityId,
        agent: args.agent,
        durationMs: Math.max(0, (args.now || Date.now)() - startedAt),
        failureCode: "handler_error",
      });
    } catch {
      args.onAuditFailure?.();
    }
    throw error;
  }
}

export async function listRecentRunsWithStore(
  owner: string,
  limit: number,
  listEvents: (prefix: string, maxItems: number) => Promise<Array<{ pathname: string; uploadedAt: string | Date }>>,
  readEvent: (pathname: string) => Promise<string>,
  listReservations?: (prefix: string, maxItems: number) => Promise<Array<{ pathname: string; uploadedAt: string | Date }>>,
  readReservation?: (pathname: string) => Promise<string>,
  options: { now?: number; reservationLookbackMs?: number; environment?: string } = {},
): Promise<RunSummary[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("Invalid run history limit.");
  const ownerHash = hashRunOwner(owner);
  const environment = environmentScope(options.environment || process.env.VERCEL_ENV);
  const prefix = "alex/private/jarvis/runs/" + environment + "/" + ownerHash + "/";
  const items = await listEvents(prefix, 5_000);
  const uploadedAtMs = (value: string | Date) => value instanceof Date ? value.getTime() : Date.parse(value);
  const newest = [...items].sort((a, b) => uploadedAtMs(b.uploadedAt) - uploadedAtMs(a.uploadedAt)).slice(0, 250);
  const events: RunEvent[] = [];

  for (const item of newest) {
    try {
      const parsed = JSON.parse(await readEvent(item.pathname)) as RunEvent;
      if (parsed?.schemaVersion === 1 && parsed.ownerHash === ownerHash &&
        typeof parsed.runId === "string" && RUN_ID_PATTERN.test(parsed.runId) &&
        ["run.started", "run.completed", "run.failed"].includes(parsed.eventType) &&
        typeof parsed.capabilityId === "string" && /^(?=.{3,64}$)[a-z]+(?:[.-][a-z]+)*$/.test(parsed.capabilityId) &&
        typeof parsed.agent === "string" && /^[A-Za-z0-9 ._-]{1,64}$/.test(parsed.agent) &&
        typeof parsed.occurredAt === "string" && Number.isFinite(Date.parse(parsed.occurredAt))) {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed or unavailable records; never return raw stored content.
    }
  }

  const grouped = new Map<string, RunEvent[]>();
  for (const event of events) {
    const group = grouped.get(event.runId) || [];
    group.push(event);
    grouped.set(event.runId, group);
  }

  const now = options.now ?? Date.now();
  const summaries: RunSummary[] = [...grouped.entries()].map(([runId, group]) => {
    group.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    const started = group.find((event) => event.eventType === "run.started");
    const finished = [...group].reverse().find((event) => event.eventType === "run.completed" || event.eventType === "run.failed");
    const last = finished || started || group[group.length - 1];
    return {
      runId,
      capabilityId: last.capabilityId,
      agent: last.agent,
      status: finished
        ? finished.eventType === "run.completed" ? "completed" as const : "failed" as const
        : now - Date.parse(started?.occurredAt || last.occurredAt) > 5 * 60_000
          ? "interrupted" as const
          : "running" as const,
      startedAt: started?.occurredAt || last.occurredAt,
      ...(finished ? { finishedAt: finished.occurredAt } : {}),
      ...(finished?.durationMs === undefined ? {} : { durationMs: finished.durationMs }),
      ...(finished?.httpStatus === undefined ? {} : { httpStatus: finished.httpStatus }),
    };
  });
  const knownRunIds = new Set(summaries.map((run) => run.runId));
  if (listReservations && readReservation) {
    const reservationPrefix = "alex/private/jarvis/requests/" + environment + "/" + ownerHash + "/";
    const reservations = await listReservations(reservationPrefix, 250);
    const lookback = options.reservationLookbackMs ?? 7 * 24 * 60 * 60_000;
    const recentReservations = [...reservations]
      .sort((a, b) => uploadedAtMs(b.uploadedAt) - uploadedAtMs(a.uploadedAt))
      .slice(0, 250);
    for (const item of recentReservations) {
      try {
        const parsed = JSON.parse(await readReservation(item.pathname)) as RunReservation;
        if (parsed?.schemaVersion !== 1 || parsed.ownerHash !== ownerHash ||
          typeof parsed.runId !== "string" || !RUN_ID_PATTERN.test(parsed.runId) ||
          typeof parsed.idempotencyHash !== "string" || !/^[a-f0-9]{64}$/.test(parsed.idempotencyHash) ||
          typeof parsed.createdAt !== "string" || !Number.isFinite(Date.parse(parsed.createdAt)) ||
          (parsed.capabilityId !== undefined && !/^(?=.{3,64}$)[a-z]+(?:[.-][a-z]+)*$/.test(parsed.capabilityId)) ||
          (parsed.agent !== undefined && !/^[A-Za-z0-9 ._-]{1,64}$/.test(parsed.agent)) ||
          knownRunIds.has(parsed.runId)) continue;
        const age = now - Date.parse(parsed.createdAt);
        if (age < 0 || age > lookback) continue;
        summaries.push({
          runId: parsed.runId,
          capabilityId: parsed.capabilityId || "unknown",
          agent: parsed.agent || "ALEX Core",
          status: age > 5 * 60_000 ? "reservation_uncertain" : "reserved",
          startedAt: parsed.createdAt,
        });
        knownRunIds.add(parsed.runId);
      } catch {
        // Ignore invalid or unavailable reservation records.
      }
    }
  }
  return summaries.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
}
