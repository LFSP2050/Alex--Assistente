export type CloudflareAiMessage = { role: "system" | "user"; content: string };
export type CloudflareAiBinding = {
  run: (model: string, input: {
    messages: CloudflareAiMessage[];
    max_completion_tokens: number;
    temperature: number;
  }) => Promise<unknown>;
};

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
  const value = result && typeof result === "object" ? result as Record<string, any> : {};

  // Workers AI bindings may expose the model result directly or inside a
  // result envelope. Chat-completion models can also return text parts rather
  // than a single string, so normalize the documented response variants.
  const readText = (candidate: unknown): string => {
    if (typeof candidate === "string") return candidate;
    if (Array.isArray(candidate)) {
      return candidate
        .map((part: any) => typeof part === "string" ? part : typeof part?.text === "string" ? part.text : "")
        .join("");
    }
    return "";
  };
  const envelopes = [value, value.result, value.data, value.output];
  let text = "";
  for (const envelope of envelopes) {
    if (!envelope || typeof envelope !== "object") {
      text = readText(envelope);
    } else {
      const item = envelope as Record<string, any>;
      text = readText(item.response)
        || readText(item.output_text)
        || readText(item.text)
        || readText(item.content)
        || readText(item.choices?.[0]?.message?.content)
        || readText(item.choices?.[0]?.text)
        || readText(item.result?.response)
        || readText(item.result?.choices?.[0]?.message?.content);
    }
    if (text.trim()) break;
  }
  if (!text.trim()) {
    const keys = Object.keys(value).slice(0, 12).join(", ") || "nenhuma";
    throw new Error("Cloudflare Workers AI devolveu uma resposta vazia ou não utilizável (campos recebidos: " + keys + ").");
  }
  return text.trim();
}
