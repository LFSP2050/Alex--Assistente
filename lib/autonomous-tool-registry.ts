/**
 * Shared, server-side tool registry for the single ALEX chat.
 *
 * The registry is deliberately policy-only: implementations stay in server routes
 * and are never serialized to the model. A tool can be advertised to the model,
 * but invocation must still pass this registry's validation and the execution
 * engine's owner-scoped approval/idempotency checks.
 */
export type AutonomousToolAccess = "read" | "isolated_write" | "write_confirm" | "blocked";
export type AutonomousToolDefinition = {
  name: string;
  domain: string;
  description: string;
  access: AutonomousToolAccess;
  inputSchema: Record<string, unknown>;
  validate(input: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; reason: string };
};
export type AutonomousToolSpec = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};
export type AutonomousToolDecision =
  | { status: "ready"; tool: AutonomousToolDefinition; input: Record<string, unknown> }
  | { status: "approval_required"; tool: AutonomousToolDefinition; input: Record<string, unknown> }
  | { status: "blocked"; reason: string }
  | { status: "invalid"; reason: string }
  | { status: "unknown_tool"; reason: string };

const TOOL_NAME = /^[a-z][a-z0-9_.-]{1,63}$/;
const DOMAIN_NAME = /^[a-z][a-z0-9-]{1,31}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Build an immutable registry and reject ambiguous or unsafe registrations. */
export function createAutonomousToolRegistry(definitions: AutonomousToolDefinition[]) {
  if (!Array.isArray(definitions) || definitions.length > 100) {
    throw new Error("Invalid ALEX tool registry size.");
  }
  const byName = new Map<string, AutonomousToolDefinition>();
  for (const definition of definitions) {
    if (!definition || !TOOL_NAME.test(definition.name) ||
        !DOMAIN_NAME.test(definition.domain) || byName.has(definition.name) ||
        typeof definition.description !== "string" || !definition.description.trim() ||
        definition.description.length > 500 ||
        !["read", "isolated_write", "write_confirm", "blocked"].includes(definition.access) ||
        !isRecord(definition.inputSchema) || typeof definition.validate !== "function") {
      throw new Error("Invalid or duplicate ALEX tool registration.");
    }
    byName.set(definition.name, Object.freeze({ ...definition }));
  }

  return Object.freeze({
    /** Only explicitly blocked tools are hidden; protected tools can be proposed, never auto-executed. */
    modelTools(): AutonomousToolSpec[] {
      return [...byName.values()]
        .filter(tool => tool.access !== "blocked")
        .map(tool => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        }));
    },

    /** Validate every model-proposed call against the server-owned manifest. */
    decide(name: unknown, input: unknown): AutonomousToolDecision {
      if (typeof name !== "string" || !TOOL_NAME.test(name)) {
        return { status: "invalid", reason: "Invalid tool name." };
      }
      const tool = byName.get(name);
      if (!tool) return { status: "unknown_tool", reason: "Tool is not registered." };
      if (tool.access === "blocked") return { status: "blocked", reason: "Tool is disabled by policy." };
      if (!isRecord(input)) return { status: "invalid", reason: "Tool input must be an object." };
      let validation: ReturnType<AutonomousToolDefinition["validate"]>;
      try { validation = tool.validate(input); }
      catch { return { status: "invalid", reason: "Tool input validation failed." }; }
      if (!validation.ok) {
        return { status: "invalid", reason: validation.reason.slice(0, 240) };
      }
      if (!isRecord(validation.value)) {
        return { status: "invalid", reason: "Tool validator returned an invalid payload." };
      }
      const value = Object.freeze({ ...validation.value });
      return tool.access === "write_confirm"
        ? { status: "approval_required", tool, input: value }
        : { status: "ready", tool, input: value };
    },

    names(): string[] {
      return [...byName.keys()].sort();
    },
  });
}
