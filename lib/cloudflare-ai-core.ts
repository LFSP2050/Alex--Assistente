export type CloudflareAiMessage = { role: "system" | "user"; content: string };
export type CloudflareAiBinding = {
  run: (model: string, input: {
    messages: CloudflareAiMessage[];
    max_completion_tokens: number;
    temperature: number;
    chat_template_kwargs: { enable_thinking: false };
  }) => Promise<unknown>;
};

function readText(candidate: unknown): string {
  if (typeof candidate === "string") return candidate;
  if (Array.isArray(candidate)) {
    return candidate.map((part: any) => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return "";
      if (part.type === "text" && typeof part.text === "string") return part.text;
      if (typeof part.text === "string") return part.text;
      if (typeof part.content === "string") return part.content;
      return "";
    }).join("");
  }
  if (!candidate || typeof candidate !== "object") return "";
  const item = candidate as Record<string, any>;
  // Some model adapters wrap visible text in typed content/message objects.
  return readText(item.text)
    || readText(item.content)
    || readText(item.output_text)
    || readText(item.response);
}

function readChoice(choice: unknown): string {
  if (!choice || typeof choice !== "object") return readText(choice);
  const item = choice as Record<string, any>;
  return readText(item.message?.content)
    || readText(item.message)
    || readText(item.delta?.content)
    || readText(item.delta)
    || readText(item.text)
    || readText(item.content)
    || readText(item.output_text);
}

function readEnvelope(envelope: unknown): string {
  if (!envelope || typeof envelope !== "object") return readText(envelope);
  const item = envelope as Record<string, any>;
  const choices = item.choices;
  const choiceText = Array.isArray(choices)
    ? choices.map(readChoice).filter(Boolean).join("\n")
    : choices && typeof choices === "object"
      ? readChoice(choices)
      : "";
  return readText(item.response)
    || readText(item.output_text)
    || readText(item.text)
    || readText(item.content)
    || choiceText
    || readEnvelope(item.result)
    || readEnvelope(item.data)
    || readEnvelope(item.output)
    || readEnvelope(item.message);
}

export async function runCloudflareAiWithBinding(
  binding: CloudflareAiBinding | undefined,
  model: string,
  input: { transcript: string; system: string },
): Promise<string> {
  if (!binding || typeof binding.run !== "function") {
    throw new Error("A ligação Cloudflare Workers AI não está disponível.");
  }
  const result = await binding.run(model, {
    messages: [
      { role: "system", content: input.system },
      { role: "user", content: input.transcript },
    ],
    max_completion_tokens: 1200,
    temperature: 0.7,
    // GLM-4.7-Flash can spend its whole completion budget on hidden reasoning.
    // Disable thinking so the chat receives a user-visible text completion.
    chat_template_kwargs: { enable_thinking: false },
  });
  const text = readEnvelope(result).trim();
  if (!text) {
    const value = result && typeof result === "object" ? result as Record<string, unknown> : {};
    const keys = Object.keys(value).slice(0, 12).join(", ") || "nenhuma";
    throw new Error("Cloudflare Workers AI devolveu uma resposta vazia ou não utilizável (campos recebidos: " + keys + ").");
  }
  return text;
}
