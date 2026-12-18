import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { readBoundedJson } from "@/lib/bounded-json.mjs";
import { requireAlexRequest } from "@/lib/alex-auth";
import { consumeChatRateLimit } from "@/lib/chat-rate-limit.mjs";

export const runtime = "nodejs";

const SYSTEM_PROMPT = "És o ALEX, assistente pessoal do utilizador. Responde sempre em português de Portugal, de forma clara, prática e concisa. Não afirmes que executaste ações ou consultaste contas e calendários sem ferramentas ligadas.";

function extractCloudflareReply(data: any): string {
  return (
    data?.response ||
    data?.choices?.[0]?.message?.content ||
    data?.result?.response ||
    ""
  ).trim();
}

export async function POST(request: NextRequest) {
  const authError = await requireAlexRequest(request);
  if (authError) return authError;

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limit = consumeChatRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Demasiadas mensagens. Aguarda um minuto e tenta novamente." }, {
      status: 429,
      headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" },
    });
  }

  try {
    const parsedBody = await readBoundedJson(request, 65536);
    if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
    const body = parsedBody.data as any;
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const safe = messages
      .filter((m: any) => ["user", "assistant"].includes(m?.role) && typeof m?.content === "string")
      .slice(-12);
    if (!safe.length || safe[safe.length - 1].role !== "user") {
      return NextResponse.json({ error: "Escreve uma mensagem para o ALEX." }, { status: 400 });
    }

    // Cloudflare Workers AI uses the account's included free daily allocation; no vendor API key is required.
    const context = getCloudflareContext();
    const ai = (context.env as any)?.AI;
    if (ai && typeof ai.run === "function") {
      const result = await ai.run("@cf/zai-org/glm-4.7-flash", {
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          ...safe.map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content.slice(0, 4000) })),
        ],
        max_tokens: 1024,
      });
      const reply = extractCloudflareReply(result);
      if (!reply) return NextResponse.json({ error: "O modelo Cloudflare não devolveu uma resposta." }, { status: 502 });
      return NextResponse.json({ reply });
    }

    // Optional fallback for non-Cloudflare environments.
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "O serviço de IA ainda não está disponível neste ambiente." }, { status: 503 });
    const transcript = safe.map((m: any) => (m.role === "assistant" ? "ALEX" : "UTILIZADOR") + ": " + m.content.slice(0, 4000)).join("\n\n");
    const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        model: "gemini-3.5-flash-lite",
        input: transcript,
        system_instruction: SYSTEM_PROMPT,
        store: false,
        generation_config: { temperature: 0.7, max_output_tokens: 1024 },
      }),
    });
    const data = await upstream.json();
    if (!upstream.ok) return NextResponse.json({ error: data?.error?.message || "Erro ao contactar o Gemini." }, { status: upstream.status });
    const reply = (data?.output_text || data?.steps?.filter((s: any) => s.type === "model_output").flatMap((s: any) => s.content || []).map((c: any) => c.text || "").join("") || "").trim();
    if (!reply) return NextResponse.json({ error: data?.message || "O Gemini não devolveu uma resposta." }, { status: 502 });
    return NextResponse.json({ reply });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro interno do servidor." }, { status: 500 });
  }
}
