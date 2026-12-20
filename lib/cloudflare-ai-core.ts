export type CloudflareAiMessage = { role: "system" | "user"; content: string };
export type CloudflareAiBinding = {
  run: (model: string, input: { messages: CloudflareAiMessage[]; max_tokens: number; temperature: number }) => Promise<unknown>;
};
function textFromContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(textFromContent).filter(Boolean).join("\n");
  if (value && typeof value === "object") {
    const item = value as Record<string, unknown>;
    if (typeof item.text === "string") return item.text;
    if (typeof item.content === "string") return item.content;
    if (Array.isArray(item.content)) return textFromContent(item.content);
  }
  return "";
}
export function extractCloudflareAiText(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const value = result as Record<string, unknown>;
  const direct = [value.response, value.output_text, value.generated_text, value.text].map(textFromContent).find(text => text.trim());
  if (direct) return direct.trim();
  if (Array.isArray(value.choices)) {
    for (const choice of value.choices) {
      if (!choice || typeof choice !== "object") continue;
      const item = choice as Record<string, unknown>;
      if (item.message && typeof item.message === "object") {
        const content = textFromContent((item.message as Record<string, unknown>).content);
        if (content.trim()) return content.trim();
      }
      if (item.delta && typeof item.delta === "object") {
        const content = textFromContent((item.delta as Record<string, unknown>).content);
        if (content.trim()) return content.trim();
      }
      const choiceText = textFromContent(item.text);
      if (choiceText.trim()) return choiceText.trim();
    }
  }
  if (Array.isArray(value.output)) {
    const blocks = value.output.map(block => {
      if (!block || typeof block !== "object") return "";
      const item = block as Record<string, unknown>;
      return textFromContent(item.content) || textFromContent(item.text);
    }).filter(Boolean).join("\n");
    if (blocks.trim()) return blocks.trim();
  }
  for (const key of ["result", "data"]) {
    const nested = value[key];
    if (nested && nested !== result) {
      const extracted = extractCloudflareAiText(nested);
      if (extracted) return extracted;
    }
  }
  return "";
}
function responseDiagnostic(result: unknown): string {
  if (!result || typeof result !== "object") return typeof result;
  const value = result as Record<string, unknown>;
  const keys = Object.keys(value).slice(0, 10).join(",");
  const choices = Array.isArray(value.choices) ? value.choices : [];
  const first = choices[0] && typeof choices[0] === "object" ? choices[0] as Record<string, unknown> : null;
  const message = first?.message && typeof first.message === "object" ? first.message as Record<string, unknown> : null;
  const content = message?.content;
  const contentKind = content === null ? "null" : Array.isArray(content) ? "array" : typeof content;
  const finish = typeof first?.finish_reason === "string" ? first.finish_reason : "unknown";
  return "keys=" + (keys || "none") + "; choices=" + choices.length + "; content=" + contentKind + "; finish=" + finish;
}
export async function runCloudflareAiWithBinding(binding: CloudflareAiBinding | undefined, model: string, input: { transcript: string; system: string }): Promise<string> {
  if (!binding || typeof binding.run !== "function") throw new Error("A ligação Cloudflare Workers AI não está disponível.");
  const result = await binding.run(model, {
    messages: [{ role: "system", content: input.system }, { role: "user", content: input.transcript }],
    max_tokens: 1800,
    temperature: 0.7,
  });
  const text = extractCloudflareAiText(result);
  if (!text) throw new Error("Cloudflare Workers AI não devolveu conteúdo de texto. Diagnóstico: " + responseDiagnostic(result));
  return text;
}
