import type { DevelopmentTool } from "./development-agent.ts";
import type { AutonomousToolDefinition } from "./autonomous-tool-registry.ts";
import { createAutonomousToolRegistry } from "./autonomous-tool-registry.ts";

export type AutonomousToolHandler = (
  input: Record<string, unknown>,
  context: { ownerId: string; taskId: string; signal: AbortSignal }
) => Promise<unknown>;

/**
 * Bridges the shared policy registry to the existing durable execution engine.
 * Blocked tools are never advertised; write_confirm tools are mapped to the
 * engine's protected gate and cannot execute until its exact approval flow resumes.
 */
export function createAutonomousExecutionTools(
  definitions: AutonomousToolDefinition[],
  handlers: Record<string, AutonomousToolHandler>,
): DevelopmentTool[] {
  const registry = createAutonomousToolRegistry(definitions);
  return registry.modelTools().map((spec) => {
    const definition = definitions.find((item) => item.name === spec.name)!;
    const handler = handlers[spec.name];
    if (typeof handler !== "function") {
      throw new Error("Missing server-side handler for registered tool: " + spec.name);
    }
    return {
      name: definition.name,
      access: definition.access === "read" ? "read" : definition.access === "isolated_write" ? "isolated_write" : "protected",
      description: definition.description,
      inputSchema: definition.inputSchema,
      validate(input: unknown) {
        const decision = registry.decide(definition.name, input);
        if (decision.status === "ready" || decision.status === "approval_required") {
          return { ok: true as const, value: { ...decision.input } };
        }
        return { ok: false as const, reason: decision.status === "invalid" ? decision.reason : "Tool is not executable." };
      },
      execute(input, context) {
        return handler(input, context);
      },
    };
  });
}
