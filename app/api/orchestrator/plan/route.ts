import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { ALEX_AGENTS } from "@/lib/agents";
import { requireAlexRequest } from "@/lib/alex-auth";
import { issueFirecrawlTaskToken } from "@/lib/orchestrator-task";

export const runtime = "nodejs";

type PlannerOutput = {
  summary?: string;
  agents?: string[];
  action?: "read" | "write" | "external";
  reason?: string;
};

const ROUTABLE_AGENT_IDS = new Set(["firecrawl", "google-calendar", "todoist"]);

function extractJson(value: string): PlannerOutput | null {
  const cleaned = value.trim().replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "");
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === "object" ? parsed as PlannerOutput : null;
  } catch {
    return null;
  }
}

/** Produces a validated plan. It never executes agents. */
export async function POST(request: NextRequest) {
  const authError = requireAlexRequest(request);
  if (authError) return authError;

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "O motor de planeamento não está configurado." }, { status: 503 });

    const body = await request.json();
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (message.length < 2 || message.length > 2000) {
      return NextResponse.json({ error: "O pedido deve ter entre 2 e 2000 caracteres." }, { status: 400 });
    }

    const availableAgents = ALEX_AGENTS
      .filter((agent) => ROUTABLE_AGENT_IDS.has(agent.id) && agent.implementation === "active")
      .map((agent) => ({
        id: agent.id,
        name: agent.name,
        description: agent.description,
        capabilities: agent.capabilities,
        permissions: agent.permissions,
      }));

    const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        model: "gemini-3.5-flash-lite",
        input: JSON.stringify({ userRequest: message, availableAgents }),
        system_instruction: [
          "És o planeador de tarefas do ALEX. Não executas ações nem afirmas que foram executadas.",
          "Escolhe apenas agentes adequados de availableAgents. Nunca inventes agentes ou capacidades.",
          "Google Calendar e Todoist podem alterar dados: classifica esses pedidos como write.",
          "Firecrawl é apenas leitura/pesquisa: classifica esses pedidos como read.",
          "Se o pedido exigir um agente que não esteja na lista, devolve agents vazio e explica a limitação.",
          "Devolve exclusivamente JSON válido, sem Markdown, com as propriedades: summary (string curta em português de Portugal), agents (array de IDs), action (read, write ou external), reason (string curta).",
        ].join(" "),
        generation_config: { temperature: 0.1, max_output_tokens: 400 },
        store: false,
      }),
      cache: "no-store",
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return NextResponse.json({ error: data?.error?.message || "Não foi possível planear o pedido." }, { status: upstream.status });
    }

    const outputText = (
      data?.output_text ||
      data?.steps?.filter((step: any) => step.type === "model_output")
        .flatMap((step: any) => step.content || [])
        .map((item: any) => item.text || "")
        .join("") || ""
    ).trim();

    const proposed = extractJson(outputText);
    if (!proposed || !Array.isArray(proposed.agents)) {
      return NextResponse.json({ error: "O planeador devolveu um plano inválido. Nenhuma ação foi executada." }, { status: 502 });
    }

    const selected = [...new Set(proposed.agents)]
      .filter((id): id is string => typeof id === "string" && ROUTABLE_AGENT_IDS.has(id))
      .map((id) => ALEX_AGENTS.find((agent) => agent.id === id))
      .filter((agent) => agent && agent.implementation === "active");

    const action = proposed.action === "write" || proposed.action === "external" ? proposed.action : "read";
    const requiresConfirmation =
      action !== "read" ||
      selected.some((agent) => agent?.permissions === "write_with_confirmation");

    const taskId = randomUUID();
    const firecrawlTask = selected.some((agent) => agent?.id === "firecrawl")
      ? issueFirecrawlTaskToken(taskId)
      : null;

    return NextResponse.json({
      plan: {
        taskId,
        taskToken: firecrawlTask?.token,
        taskExpiresAt: firecrawlTask?.expiresAt,
        summary: typeof proposed.summary === "string" ? proposed.summary.slice(0, 300) : "Plano preparado.",
        agents: selected.map((agent) => ({
          id: agent!.id,
          name: agent!.name,
          permissions: agent!.permissions,
        })),
        action,
        reason: typeof proposed.reason === "string" ? proposed.reason.slice(0, 500) : "",
        requiresConfirmation,
        execution: "not_executed",
      },
      notice: "Este endpoint apenas prepara e valida o plano. Não consulta contas, não altera dados e não executa agentes.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Erro interno ao preparar o plano. Nenhuma ação foi executada." }, { status: 500 });
  }
}
