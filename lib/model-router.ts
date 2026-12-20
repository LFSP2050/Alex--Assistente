export type ModelProvider = "gemini" | "claude" | "muse" | "groq" | "cloudflare" | "openai";
export type ModelTask = "general" | "reasoning" | "coding";

export type ModelChoice = {
  provider: ModelProvider;
  task: ModelTask;
  reason: string;
  configured: boolean;
};

const has = (key: string) => Boolean(process.env[key]?.trim());
const hasOpenAi = () => process.env.OPENAI_ENABLED === "true" && has("OPENAI_API_KEY");
const hasMuseKey = () => process.env.MUSE_ENABLED === "true" && has("MODEL_API_KEY");
const hasGroqKey = () => process.env.GROQ_ENABLED === "true" && has("GROQ_API_KEY");
const hasClaudeKey = () => process.env.CLAUDE_ENABLED === "true" && has("CLAUDE_API_KEY") && has("CLAUDE_MODEL");
const hasCloudflareAi = () => process.env.CLOUDFLARE_AI_ENABLED === "true";
const defaultProvider = (): ModelProvider => has("GEMINI_API_KEY") ? "gemini" : hasCloudflareAi() ? "cloudflare" : "gemini";

export function chooseModel(message: string): ModelChoice {
  const value = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const coding = /\b(codigo|programar|programacao|debug|bug|typescript|javascript|python|api|github|vercel|deploy|arquitetura)\b/.test(value);
  const reasoning = /\b(compara|analisa|analise|estrategia|decide|decisao|planeia|planeamento|complexo|auditoria|seguranca|vulnerabilidade|investiga)\b/.test(value);
  if (coding) {
    if (hasOpenAi()) return { provider: "openai", task: "coding", reason: "OpenAI GPT-6 selecionado para programação; utilização API faturada separadamente.", configured: true };
    if (hasGroqKey()) return { provider: "groq", task: "coding", reason: "Groq selecionado para programação.", configured: true };
    if (hasClaudeKey()) return { provider: "claude", task: "coding", reason: "Claude selecionado para programação.", configured: true };
    const provider = defaultProvider();
    return { provider, task: "coding", reason: provider === "cloudflare" ? "Cloudflare Workers AI gratuito selecionado; Gemini não está configurado." : "Claude/OpenAI não configurados; Gemini mantém-se como alternativa.", configured: provider === "cloudflare" || has("GEMINI_API_KEY") };
  }
  if (reasoning) {
    if (hasOpenAi()) return { provider: "openai", task: "reasoning", reason: "OpenAI GPT-6 selecionado para raciocínio; utilização API faturada separadamente.", configured: true };
    if (hasGroqKey()) return { provider: "groq", task: "reasoning", reason: "Groq selecionado para raciocínio.", configured: true };
    if (hasMuseKey()) return { provider: "muse", task: "reasoning", reason: "Muse selecionado para raciocínio e análise complexa.", configured: true };
    const provider = defaultProvider();
    return { provider, task: "reasoning", reason: provider === "cloudflare" ? "Cloudflare Workers AI gratuito selecionado; OpenAI/Muse/Gemini não estão configurados." : "OpenAI/Muse não configurados; Gemini mantém-se como alternativa.", configured: provider === "cloudflare" || has("GEMINI_API_KEY") };
  }
  const provider = defaultProvider();
  return {
    provider,
    task: "general",
    reason: provider === "cloudflare" ? "Cloudflare Workers AI selecionado no plano gratuito; Gemini não está configurado." : "Gemini selecionado para conversação geral e tarefas rápidas.",
    configured: provider === "cloudflare" || has("GEMINI_API_KEY"),
  };
}

export async function callSelectedModel(input: {
  provider: ModelProvider;
  transcript: string;
  system: string;
  signal?: AbortSignal;
}): Promise<{ text: string; provider: ModelProvider }> {
  const timeout = input.signal
    ? AbortSignal.any([AbortSignal.timeout(25_000), input.signal])
    : AbortSignal.timeout(25_000);
  if (input.provider === "openai") {
    const key = hasOpenAi() ? process.env.OPENAI_API_KEY : undefined;
    if (!key) throw new Error("OpenAI está desligado ou não tem uma chave API configurada.");
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-6-luna",
        instructions: input.system,
        input: input.transcript,
        reasoning: { effort: "low" },
        max_output_tokens: 1200,
        store: false,
      }),
      cache: "no-store",
      signal: timeout,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("OpenAI indisponível: " + (data?.error?.message || response.status));
    const text = (typeof data?.output_text === "string" ? data.output_text : Array.isArray(data?.output) ? data.output.flatMap((item: any) => item?.type === "message" && Array.isArray(item.content) ? item.content.filter((part: any) => part.type === "output_text").map((part: any) => part.text || "") : []).join("\n") : "").trim();
    if (!text) throw new Error("OpenAI devolveu uma resposta vazia.");
    return { text, provider: "openai" };
  }
  if (input.provider === "groq") {
    const key = hasGroqKey() ? process.env.GROQ_API_KEY : undefined;
    if (!key) throw new Error("Groq não configurado.");
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
        messages: [{ role: "system", content: input.system }, { role: "user", content: input.transcript }],
        max_tokens: 1200,
      }),
      cache: "no-store",
      signal: timeout,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Groq indisponível: " + (data?.error?.message || response.status));
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (typeof text !== "string" || !text) throw new Error("Groq devolveu uma resposta vazia.");
    return { text, provider: "groq" };
  }
  if (input.provider === "claude") {
    const key = hasClaudeKey() ? process.env.CLAUDE_API_KEY : undefined;
    const model = process.env.CLAUDE_MODEL;
    if (!key || !model) throw new Error("Claude não configurado.");
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 1200, system: input.system, messages: [{ role: "user", content: input.transcript }] }),
      cache: "no-store",
      signal: timeout,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Claude indisponível: " + (data?.error?.message || response.status));
    const text = Array.isArray(data?.content) ? data.content.filter((part: any) => part.type === "text").map((part: any) => part.text).join("\n").trim() : "";
    if (!text) throw new Error("Claude devolveu uma resposta vazia.");
    return { text, provider: "claude" };
  }
  if (input.provider === "muse") {
    const key = hasMuseKey() ? process.env.MODEL_API_KEY : undefined;
    if (!key) throw new Error("Muse não configurado.");
    const response = await fetch("https://api.meta.ai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify({ model: process.env.MUSE_MODEL || "muse-spark-1.3", messages: [{ role: "system", content: input.system }, { role: "user", content: input.transcript }] }),
      cache: "no-store",
      signal: timeout,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Muse indisponível: " + (data?.error?.message || response.status));
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (typeof text !== "string" || !text) throw new Error("Muse devolveu uma resposta vazia.");
    return { text, provider: "muse" };
  }

  if (input.provider === "cloudflare") {
    const { callCloudflareAi } = await import("./cloudflare-ai.ts");
    const text = await callCloudflareAi({ transcript: input.transcript, system: input.system });
    return { text, provider: "cloudflare" };
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("A chave Gemini não está configurada no servidor.");
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      input: input.transcript,
      system_instruction: input.system,
      store: false,
      generation_config: { temperature: 0.7, max_output_tokens: 1200 },
    }),
    cache: "no-store",
    signal: timeout,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || "Erro ao contactar Gemini.");
  const text = (data?.output_text || data?.steps?.filter((step: any) => step.type === "model_output").flatMap((step: any) => step.content || []).map((part: any) => part.text || "").join("") || "").trim();
  if (!text) throw new Error("Gemini devolveu uma resposta vazia.");
  return { text, provider: "gemini" };
}
