import { createAutonomousToolRegistry } from "./autonomous-tool-registry.ts";

/** Allows a bounded ISO due-date filter for read-only Todoist queries. */
export type CapabilityId =
  | "model.chat"
  | "research.search"
  | "calendar.read"
  | "todoist.read"
  | "metricool.read"
  | "business.read"
  | "learning.read"
  | "agents.list"
  | "system.status"
  | "help.show"
  | "home.read"
  | "browser.read";

export type CapabilityManifest = {
  id: CapabilityId;
  agent: "Gemini" | "ALEX Web Search" | "Google Calendar" | "Todoist" | "Metricool" | "ALEX Business Manager" | "ALEX Core" | "Home Assistant" | "Cloudflare Browser Run";
  access: "read_only";
  authentication: "account_required" | "google_required" | "none";
  metered: boolean;
  input: "message" | "query" | "calendar_window" | "task_limit" | "metricool_window" | "empty" | "url";
};

export const READ_ONLY_CAPABILITIES: Record<CapabilityId, CapabilityManifest> = {
  "model.chat": { id: "model.chat", agent: "Gemini", access: "read_only", authentication: "account_required", metered: true, input: "message" },
  "research.search": { id: "research.search", agent: "ALEX Web Search", access: "read_only", authentication: "account_required", metered: false, input: "query" },
  "calendar.read": { id: "calendar.read", agent: "Google Calendar", access: "read_only", authentication: "google_required", metered: false, input: "calendar_window" },
  "todoist.read": { id: "todoist.read", agent: "Todoist", access: "read_only", authentication: "account_required", metered: false, input: "task_limit" },
  "metricool.read": { id: "metricool.read", agent: "Metricool", access: "read_only", authentication: "google_required", metered: false, input: "metricool_window" },
  "business.read": { id: "business.read", agent: "ALEX Business Manager", access: "read_only", authentication: "account_required", metered: false, input: "empty" },
  "learning.read": { id: "learning.read", agent: "ALEX Core", access: "read_only", authentication: "account_required", metered: false, input: "empty" },
  "agents.list": { id: "agents.list", agent: "ALEX Core", access: "read_only", authentication: "none", metered: false, input: "empty" },
  "system.status": { id: "system.status", agent: "ALEX Core", access: "read_only", authentication: "none", metered: false, input: "empty" },
  "help.show": { id: "help.show", agent: "ALEX Core", access: "read_only", authentication: "none", metered: false, input: "empty" },
  "home.read": { id: "home.read", agent: "Home Assistant", access: "read_only", authentication: "google_required", metered: false, input: "empty" },
  "browser.read": { id: "browser.read", agent: "Cloudflare Browser Run", access: "read_only", authentication: "google_required", metered: false, input: "url" },
};

export type CapabilityInput = Readonly<Record<string, unknown>>;
export type CapabilityExecutionContext = Readonly<{
  ownerId: string | null;
  requestId: string | null;
  signal?: AbortSignal;
}>;

export type CapabilityHandler<T> = (
  input: CapabilityInput,
  context: CapabilityExecutionContext
) => Promise<T>;

export type CapabilityHandlers<T> = Partial<Record<CapabilityId, CapabilityHandler<T>>>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]) {
  return Object.keys(value).every((key) => allowed.includes(key));
}

/** Validates an input object against the fixed schema for a registered capability. */
export function validateCapabilityInput(
  capabilityId: string,
  input: unknown
): { ok: true; manifest: CapabilityManifest; value: CapabilityInput } | { ok: false; error: string } {
  if (!Object.prototype.hasOwnProperty.call(READ_ONLY_CAPABILITIES, capabilityId)) {
    return { ok: false, error: "Capability is not registered." };
  }
  if (!isPlainRecord(input)) return { ok: false, error: "Capability input must be an object." };

  const manifest = READ_ONLY_CAPABILITIES[capabilityId as CapabilityId];

  if (manifest.input === "message") {
    if (!hasOnlyKeys(input, ["message"]) || typeof input.message !== "string" || !input.message.trim() || input.message.length > 2_000) {
      return { ok: false, error: "Invalid model.chat input." };
    }
  } else if (manifest.input === "query") {
    if (!hasOnlyKeys(input, ["query"]) || typeof input.query !== "string" || input.query.trim().length < 3 || input.query.length > 500) {
      return { ok: false, error: "Invalid research.search input." };
    }
  } else if (manifest.input === "calendar_window") {
    if (!hasOnlyKeys(input, ["windowDays"]) || (input.windowDays !== undefined && (!Number.isInteger(input.windowDays) || Number(input.windowDays) < 1 || Number(input.windowDays) > 7))) {
      return { ok: false, error: "Invalid calendar.read input." };
    }
  } else if (manifest.input === "task_limit") {
    if (!hasOnlyKeys(input, ["limit", "dueDate"]) || (input.limit !== undefined && (!Number.isInteger(input.limit) || Number(input.limit) < 1 || Number(input.limit) > 50)) || (input.dueDate !== undefined && (typeof input.dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) || Number.isNaN(Date.parse(input.dueDate + "T00:00:00Z"))))) {
      return { ok: false, error: "Invalid todoist.read input." };
    }
  } else if (manifest.input === "metricool_window") {
    if (!hasOnlyKeys(input, ["windowDays"]) || (input.windowDays !== undefined && (!Number.isInteger(input.windowDays) || Number(input.windowDays) < 1 || Number(input.windowDays) > 93))) {
      return { ok: false, error: "Invalid metricool.read input." };
    }
  } else if (manifest.input === "url") {
    if (!hasOnlyKeys(input, ["url", "followText"]) || typeof input.url !== "string" || input.url.length > 2_048 || (input.followText !== undefined && (typeof input.followText !== "string" || !input.followText.trim() || input.followText.length > 120))) {
      return { ok: false, error: "Invalid browser.read input." };
    }
    let url: URL;
    try { url = new URL(input.url); } catch { return { ok: false, error: "Invalid browser.read URL." }; }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      return { ok: false, error: "Browser navigation accepts only public HTTP(S) URLs." };
    }
  } else if (Object.keys(input).length !== 0) {
    return { ok: false, error: "This capability does not accept input fields." };
  }

  return { ok: true, manifest, value: Object.freeze({ ...input }) };
}


const CAPABILITY_SCHEMAS: Record<CapabilityId, Record<string, unknown>> = {
  "model.chat": { type: "object", additionalProperties: false, properties: { message: { type: "string", minLength: 1, maxLength: 2000 } }, required: ["message"] },
  "research.search": { type: "object", additionalProperties: false, properties: { query: { type: "string", minLength: 3, maxLength: 500 } }, required: ["query"] },
  "calendar.read": { type: "object", additionalProperties: false, properties: { windowDays: { type: "integer", minimum: 1, maximum: 7 } } },
  "todoist.read": { type: "object", additionalProperties: false, properties: { limit: { type: "integer", minimum: 1, maximum: 50 }, dueDate: { type: "string", pattern: "^\\\\d{4}-\\\\d{2}-\\\\d{2}$" } } },
  "metricool.read": { type: "object", additionalProperties: false, properties: { windowDays: { type: "integer", minimum: 1, maximum: 93 } } },
  "business.read": { type: "object", additionalProperties: false, properties: {} },
  "learning.read": { type: "object", additionalProperties: false, properties: {} },
  "agents.list": { type: "object", additionalProperties: false, properties: {} },
  "system.status": { type: "object", additionalProperties: false, properties: {} },
  "help.show": { type: "object", additionalProperties: false, properties: {} },
  "home.read": { type: "object", additionalProperties: false, properties: {} },
  "browser.read": { type: "object", additionalProperties: false, properties: { url: { type: "string", format: "uri", maxLength: 2048 }, followText: { type: "string", minLength: 1, maxLength: 120 } }, required: ["url"] },
};

/** Shared policy registry used to validate every centrally dispatched capability. */
export const ALEX_CAPABILITY_REGISTRY = createAutonomousToolRegistry(
  (Object.keys(READ_ONLY_CAPABILITIES) as CapabilityId[]).map(id => ({
    name: id,
    domain: id.split(".")[0].replace(/[^a-z0-9-]/g, "-"),
    description: "Read-only capability for " + id + ".",
    access: "read" as const,
    inputSchema: CAPABILITY_SCHEMAS[id],
    validate(input: unknown) {
      const result = validateCapabilityInput(id, input);
      return result.ok
        ? { ok: true as const, value: { ...result.value } }
        : { ok: false as const, reason: result.error };
    },
  }))
);

export function validateRegisteredCapabilityInput(
  capabilityId: string,
  input: unknown,
): { ok: true; manifest: CapabilityManifest; value: CapabilityInput } | { ok: false; error: string } {
  const decision = ALEX_CAPABILITY_REGISTRY.decide(capabilityId, input);
  if (decision.status !== "ready") {
    return { ok: false, error: decision.status === "invalid" ? decision.reason : "Capability is not registered or not executable." };
  }
  const manifest = READ_ONLY_CAPABILITIES[decision.tool.name as CapabilityId];
  if (!manifest) return { ok: false, error: "Capability manifest is missing." };
  return { ok: true, manifest, value: decision.input };
}

/**
 * Dispatches only to a server-registered handler for a known read-only capability.
 * It rejects unknown IDs, invalid inputs and missing handlers; callers cannot supply URLs or code.
 */
export async function dispatchReadOnlyCapability<T>(
  capabilityId: string,
  input: unknown,
  handlers: CapabilityHandlers<T>,
  context: CapabilityExecutionContext,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  // All execution must pass through the shared autonomous tool registry.
  const validated = validateRegisteredCapabilityInput(capabilityId, input);
  if (!validated.ok) throw new Error(validated.error);

  const handler = handlers[validated.manifest.id];
  if (typeof handler !== "function") throw new Error("No server handler is registered for this capability.");

  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new Error("Invalid capability timeout.");
  }
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = context.signal ? AbortSignal.any([context.signal, timeoutSignal]) : timeoutSignal;
  const handlerContext = Object.freeze({ ...context, signal });
  const work = Promise.resolve().then(() => handler(validated.value, handlerContext));
  let rejectOnAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    rejectOnAbort = () => {
      const reason = signal.reason;
      reject(new Error(reason?.name === "TimeoutError" ? "Capability timed out." : "Capability aborted."));
    };
    if (signal.aborted) rejectOnAbort();
    else signal.addEventListener("abort", rejectOnAbort, { once: true });
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    if (rejectOnAbort) signal.removeEventListener("abort", rejectOnAbort);
  }
}
