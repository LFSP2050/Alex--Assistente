import type { DevelopmentMessage, DevelopmentModel, DevelopmentModelResult } from "./development-agent.ts";

type WorkersAiTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};
type WorkersAiBinding = {
  run(model: string, input: {
    messages: Array<Record<string, unknown>>;
    tools?: WorkersAiTool[];
    tool_choice?: "auto";
    parallel_tool_calls?: boolean;
    max_completion_tokens: number;
    temperature: number;
  }): Promise<unknown>;
};

function parseArguments(value: unknown): unknown {
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { throw new Error("Workers AI devolveu argumentos de ferramenta inválidos."); }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  throw new Error("Workers AI devolveu argumentos de ferramenta num formato inválido.");
}

function readModelText(value: unknown, depth = 0): string {
  if (depth > 8 || value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((part) => readModelText(part, depth + 1)).filter(Boolean).join("\\n");
  if (typeof value !== "object") return "";
  const item = value as Record<string, unknown>;
  for (const key of ["text", "content", "output_text", "response"]) {
    const text = readModelText(item[key], depth + 1);
    if (text) return text;
  }
  return "";
}

function normalizeResponse(value: unknown): DevelopmentModelResult {
  if (!value || typeof value !== "object") throw new Error("Workers AI devolveu uma resposta inválida.");
  const root = value as Record<string, any>;
  const choice = Array.isArray(root.choices) ? root.choices[0] : root.choices;
  const message = choice?.message && typeof choice.message === "object" ? choice.message : root;
  const rawCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const toolCalls = rawCalls.map((item: any) => {
    const fn = item?.function;
    if (typeof item?.id !== "string" || typeof fn?.name !== "string") {
      throw new Error("Workers AI devolveu uma chamada de ferramenta incompleta.");
    }
    return { id: item.id, name: fn.name, input: parseArguments(fn.arguments) };
  });
  const content = readModelText(message.content)
    || readModelText(message.output_text)
    || readModelText(root.response)
    || readModelText(root.output_text);
  if (!content.trim() && toolCalls.length === 0) {
    const fields = Object.keys(root).slice(0, 10).join(",") || "nenhum";
    const count = Array.isArray(root.choices) ? root.choices.length : root.choices ? 1 : 0;
    throw new Error("Workers AI devolveu uma resposta vazia (campos=" + fields + "; choices=" + count + ").");
  }
  return { content, ...(toolCalls.length ? { toolCalls } : {}) };
}

function toProviderMessages(messages: DevelopmentMessage[]): Array<Record<string, unknown>> {
  return messages.map((message) => {
    if (message.role === "user") return { role: "user", content: message.content };
    if (message.role === "tool") return {
      role: "tool", tool_call_id: message.toolCallId, name: message.name, content: message.content
    };
    return {
      role: "assistant",
      content: message.content || null,
      ...(message.toolCalls?.length ? {
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.input) }
        }))
      } : {})
    };
  });
}

/** Cloudflare Workers AI adapter for the documented GLM-4.7-Flash function-calling API. */
export function createCloudflareDevelopmentModel(args: {
  binding: WorkersAiBinding | undefined;
  model?: string;
}): DevelopmentModel {
  const model = args.model || "@cf/zai-org/glm-4.7-flash";
  if (!args.binding || typeof args.binding.run !== "function") {
    throw new Error("A ligação Cloudflare Workers AI não está disponível.");
  }
  if (model !== "@cf/zai-org/glm-4.7-flash") {
    throw new Error("O agente de desenvolvimento só permite o modelo Workers AI validado.");
  }
  return async ({ system, messages, tools, signal }) => {
    if (signal.aborted) throw new Error("Pedido ao modelo cancelado.");
    const providerMessages = [{ role: "system", content: system }, ...toProviderMessages(messages)];
    const providerTools: WorkersAiTool[] = tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema
      }
    }));
    const result = await args.binding!.run(model, {
      messages: providerMessages,
      ...(providerTools.length ? { tools: providerTools, tool_choice: "auto", parallel_tool_calls: false } : {}),
      max_completion_tokens: 1600,
      temperature: 0.1
    });
    if (signal.aborted) throw new Error("Pedido ao modelo cancelado.");
    return normalizeResponse(result);
  };
}
