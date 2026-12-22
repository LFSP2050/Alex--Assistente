export type CloudflareAiMessage = { role: "system" | "user"; content: string };
export type CloudflareAiBinding = {
  run: (model: string, input: {
    messages: CloudflareAiMessage[];
    max_completion_tokens: number;
    temperature: number;
  }) => Promise<unknown>;
};

function readText(candidate: unknown, depth = 0): string {
  if (depth > 8 || candidate == null) return "";
  if (typeof candidate === "string") return candidate;
  if (typeof candidate === "number" || typeof candidate === "boolean") return "";
  if (Array.isArray(candidate)) {
    return candidate.map((part) => readText(part, depth + 1)).filter(Boolean).join("\\n");
  }
  if (typeof candidate !== "object") return "";
  const item = candidate as Record<string, unknown>;
  // Accept common text-block shapes without treating metadata or reasoning as user-facing output.
  for (const key of ["text", "content", "output_text", "response"]) {
    const value = readText(item[key], depth + 1);
    if (value) return value;
  }
  return "";
}

function readChoice(choice: unknown): string {
  if (!choice || typeof choice !== "object") return readText(choice);
  const item = choice as Record<string, unknown>;
  const message = item.message && typeof item.message === "object"
    ? item.message as Record<string, unknown> : null;
  const delta = item.delta && typeof item.delta === "object"
    ? item.delta as Record<string, unknown> : null;
  return readText(message?.content)
    || readText(message?.text)
    || readText(message?.output_text)
    || readText(delta?.content)
    || readText(delta?.text)
    || readText(item.text)
    || readText(item.content)
    || readText(item.output_text);
}

function readEnvelope(envelope: unknown, depth = 0): string {
  if (depth > 8 || !envelope || typeof envelope !== "object") return readText(envelope);
  const item = envelope as Record<string, unknown>;
  const choices = item.choices;
  const choiceText = Array.isArray(choices)
    ? choices.map(readChoice).filter(Boolean).join("\\n")
    : choices && typeof choices === "object" ? readChoice(choices) : "";
  return readText(item.response)
    || readText(item.output_text)
    || readText(item.text)
    || readText(item.content)
    || choiceText
    || readEnvelope(item.result, depth + 1)
    || readEnvelope(item.data, depth + 1)
    || readEnvelope(item.output, depth + 1)
    || readEnvelope(item.message, depth + 1);
}

function responseShape(value: unknown): string {
  if (!value || typeof value !== "object") return "tipo=" + (value === null ? "null" : typeof value);
  const root = value as Record<string, unknown>;
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const first = choices[0] && typeof choices[0] === "object" ? choices[0] as Record<string, unknown> : null;
  const message = first?.message && typeof first.message === "object" ? first.message as Record<string, unknown> : null;
  const content = message?.content;
  const contentShape = Array.isArray(content) ? "array(" + content.length + ")"
    : content === null ? "null" : typeof content;
  return [
    "campos=" + Object.keys(root).slice(0, 12).join(","),
    "choices=" + choices.length,
    "messageFields=" + (message ? Object.keys(message).slice(0, 8).join(",") : "none"),
    "content=" + contentShape,
    "finish_reason=" + String(first?.finish_reason ?? "n/a"),
  ].join("; ");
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
  const text = readEnvelope(result).trim();
  if (!text) {
    throw new Error("Cloudflare Workers AI não devolveu texto utilizável (" + responseShape(result) + ").");
  }
  return text;
}
