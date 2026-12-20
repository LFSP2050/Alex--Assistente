export type CloudflareAiMessage = { role: "system" | "user"; content: string };
export type CloudflareAiBinding = {
  run: (model: string, input: {
    messages: CloudflareAiMessage[];
    max_completion_tokens: number;
    temperature: number;
  }) => Promise<unknown>;
};

function textFromContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.map(part => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return "";
      const item = part as Record<string, unknown>;
      if (typeof item.text === "string") return item.text;
      if (typeof item.content === "string") return item.content;
      return "";
    }).filter(Boolean).join("\n");
  }
  return "";
}

/** Workers AI models and compatibility adapters expose text in different envelopes. */
export function extractCloudflareAiText(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const value = result as Record<string, unknown>;

  const direct = [
    value.response,
    value.output_text,
    value.generated_text,
    value.text,
  ].map(textFromContent).find(text => text.trim());

  if (direct) return direct.trim();

  const choices = value.choices;
  if (Array.isArray(choices) && choices.length) {
    const choice = choices[0];
    if (choice && typeof choice === "object") {
      const item = choice as Record<string, unknown>;
      const message = item.message;
      if (message && typeof message === "object") {
        const content = textFromContent((message as Record<string, unknown>).content);
        if (content.trim()) return content.trim();
      }
      const choiceText = textFromContent(item.text);
      if (choiceText.trim()) return choiceText.trim();
    }
  }

  const output = value.output;
  if (Array.isArray(output)) {
    const blocks = output.map(block => {
      if (!block || typeof block !== "object") return "";
      const item = block as Record<string, unknown>;
      return textFromContent(item.content) || textFromContent(item.text);
    }).filter(Boolean).join("\n");
    if (blocks.trim()) return blocks.trim();
  }

  // Some wrappers nest the native Workers AI result under "result" or "data".
  for (const key of ["result", "data"]) {
    const nested = value[key];
    if (nested && nested !== result) {
      const extracted = extractCloudflareAiText(nested);
      if (extracted) return extracted;
    }
  }

  return "";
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
  });
  const text = extractCloudflareAiText(result);
  if (!text) {
    const shape = result && typeof result === "object"
      ? Object.keys(result as Record<string, unknown>).slice(0, 8).join(", ")
      : typeof result;
    throw new Error("Cloudflare Workers AI não devolveu texto reconhecível (formato: " + (shape || "vazio") + ").");
  }
  return text;
}
