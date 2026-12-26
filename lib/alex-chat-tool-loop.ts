import type { DevelopmentMessage, DevelopmentModel, DevelopmentToolCall } from "./development-agent.ts";

export type AlexChatTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  validate(input: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; reason: string };
  execute(input: Record<string, unknown>, context: { signal: AbortSignal }): Promise<unknown>;
};

const MAX_TOOL_ROUNDS = 3;
const MAX_TOOL_OUTPUT = 12_000;
const MAX_TOOL_CALLS = 3;

function boundedJson(value: unknown): string {
  let serialized: string;
  try { serialized = JSON.stringify(value); } catch { serialized = "{\"error\":\"Resultado não serializável.\"}"; }
  return (serialized || "null").slice(0, MAX_TOOL_OUTPUT);
}

/** Bounded, server-allowlisted tool loop for the single ALEX conversation. */
export async function runAlexChatToolLoop(args: {
  model: DevelopmentModel;
  system: string;
  messages: DevelopmentMessage[];
  tools: AlexChatTool[];
  signal: AbortSignal;
}): Promise<{ reply: string; toolsUsed: string[] }> {
  if (!Array.isArray(args.messages) || args.messages.length > 12 ||
      !Array.isArray(args.tools) || args.tools.length > 12) throw new Error("Limites do chat autónomo excedidos.");
  const byName = new Map<string, AlexChatTool>();
  for (const tool of args.tools) {
    if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(tool.name) || byName.has(tool.name) ||
        typeof tool.description !== "string" || !tool.description.trim() ||
        !tool.inputSchema || typeof tool.inputSchema !== "object" || typeof tool.validate !== "function" ||
        typeof tool.execute !== "function") throw new Error("Registo de ferramenta do chat inválido.");
    byName.set(tool.name, tool);
  }
  const messages = [...args.messages];
  const toolsUsed: string[] = [];
  let calls = 0;
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (args.signal.aborted) throw new Error("Pedido cancelado.");
    const result = await args.model({
      system: args.system,
      messages,
      tools: [...byName.values()].map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      signal: args.signal,
    });
    if (!result.toolCalls?.length) {
      const reply = result.content.trim();
      if (!reply) throw new Error("O modelo não devolveu uma resposta final.");
      return { reply: reply.slice(0, 8_000), toolsUsed };
    }
    if (result.toolCalls.length > MAX_TOOL_CALLS - calls) throw new Error("O modelo excedeu o limite de chamadas de ferramentas.");
    messages.push({ role: "assistant", content: result.content, toolCalls: result.toolCalls });
    for (const call of result.toolCalls) {
      calls++;
      const tool = byName.get(call.name);
      if (!tool) throw new Error("O modelo pediu uma ferramenta não autorizada: " + call.name);
      const validation = tool.validate(call.input);
      if (!validation.ok) {
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: boundedJson({ error: validation.reason }) });
        continue;
      }
      const output = await tool.execute(validation.value, { signal: args.signal });
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: boundedJson(output) });
      toolsUsed.push(call.name);
    }
  }
  throw new Error("O chat atingiu o limite de ciclos de ferramentas sem resposta final.");
}
