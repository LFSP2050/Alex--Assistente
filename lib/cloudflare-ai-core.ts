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
  const text = typeof value.response === "string"
    ? value.response
    : typeof value.choices?.[0]?.message?.content === "string"
      ? value.choices[0].message.content
      : "";
  if (!text.trim()) throw new Error("Cloudflare Workers AI devolveu uma resposta vazia.");
  return text.trim();
}
