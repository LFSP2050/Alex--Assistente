import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { ALEX_AGENTS } from "@/lib/agents";
import { requireAlexRequest } from "@/lib/alex-auth";
import { issueAgentTaskToken, issueFirecrawlTaskToken } from "@/lib/orchestrator-task";

export const runtime = "nodejs";

type PlannerStep = {
  agentId: string;
  objective: string;
  operation: "read" | "write";
  dependsOn?: string[];
};

type PlannerOutput = {
  summary?: string;
  agents?: string[];
  steps?: PlannerStep[];
  action?: "read" | "write" | "external";
  reason?: string;
};

const ROUTABLE_AGENT_IDS = new Set(["firecrawl", "google-calendar", "todoist"]);
const EXECUTABLE_AGENT_IDS = new Set(["firecrawl"]);

function extractJson(value: string): PlannerOutput | null {
  const cleaned = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const parsed: unknown = JSON.parse(cleaned);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as PlannerOutput
      : null;
  } catch {
    return null;
  }
}

/** Plans and validates a multi-agent route. It never executes the plan. */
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
          "És o router de tarefas do ALEX. Preparas um plano; nunca executas ações nem afirmas que foram executadas.",
          "Divide pedidos compostos em passos pequenos e ordenados. Podes selecionar mais do que um agente quando necessário.",
          "Escolhe apenas agentes e capacidades presentes em availableAgents. Nunca inventes agentes, ferramentas ou integrações.",
          "Google Calendar e Todoist podem ler ou alterar dados. Indica operation read para consulta e write para criar, editar, eliminar, concluir ou reagendar.",
          "Firecrawl só pesquisa informação pública na Web e é read.",
          "Não atribuas tarefas de navegação/interação Web ao Firecrawl. Se não existir agente adequado, não inventes um.",
          "Os IDs dos passos são atribuídos pela ordem: step-1, step-2, ...; em dependsOn usa apenas IDs step-N de passos anteriores; se não houver dependências, usa [].",
          "Devolve exclusivamente JSON válido, sem Markdown, com summary, reason, action e steps.",
          "Cada step tem agentId, objective, operation e dependsOn. action é read, write ou external.",
          "Escreve em português de Portugal. Não incluas argumentos executáveis, URLs privadas, credenciais ou dados sensíveis.",
        ].join(" "),
        generation_config: { temperature: 0.1, max_output_tokens: 700 },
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
    if (!proposed || (!Array.isArray(proposed.steps) && !Array.isArray(proposed.agents))) {
      return NextResponse.json({ error: "O planeador devolveu um plano inválido. Nenhuma ação foi executada." }, { status: 502 });
    }

    const rawSteps = Array.isArray(proposed.steps) ? proposed.steps : [];
    const validatedStepsRaw = rawSteps.slice(0, 8).flatMap((step, index) => {
      if (!step || typeof step !== "object" || typeof step.agentId !== "string" ||
          typeof step.objective !== "string" || !["read", "write"].includes(step.operation)) return [];
      if (!ROUTABLE_AGENT_IDS.has(step.agentId)) return [];
      const agent = ALEX_AGENTS.find((candidate) => candidate.id === step.agentId && candidate.implementation === "active");
      if (!agent) return [];
      const operation = agent.permissions === "write_with_confirmation" && step.operation === "write"
        ? "write" as const
        : step.operation;
      const dependsOn = Array.isArray(step.dependsOn)
        ? step.dependsOn.filter((id): id is string => typeof id === "string" && id.length <= 40).slice(0, 8)
        : [];
      return [{
        id: `step-${index + 1}`,
        agentId: agent.id,
        agentName: agent.name,
        objective: step.objective.trim().slice(0, 240),
        operation,
        dependsOn,
        executionAvailable: EXECUTABLE_AGENT_IDS.has(agent.id),
        status: operation === "write" ? "awaiting_confirmation" : EXECUTABLE_AGENT_IDS.has(agent.id) ? "ready" : "not_yet_executable",
      }];
    }).filter((step) => step.objective.length > 0);
    // Keep only dependencies that point to an existing, earlier validated step.
    const validatedSteps = validatedStepsRaw.map((step) => {
      const currentIndex = Number(step.id.slice("step-".length));
      const earlierIds = new Set(validatedStepsRaw
        .filter((candidate) => Number(candidate.id.slice("step-".length)) < currentIndex)
        .map((candidate) => candidate.id));
      return {
        ...step,
        dependsOn: [...new Set(step.dependsOn.filter((id) => earlierIds.has(id)))],
      };
    });

    const legacyAgentIds = Array.isArray(proposed.agents)
      ? proposed.agents.filter((id): id is string => typeof id === "string" && ROUTABLE_AGENT_IDS.has(id))
      : [];
    const selectedIds = [...new Set([...validatedSteps.map((step) => step.agentId), ...legacyAgentIds])];
    const selected = selectedIds
      .map((id) => ALEX_AGENTS.find((agent) => agent.id === id && agent.implementation === "active"))
      .filter((agent) => agent !== undefined);

    const action = proposed.action === "write" || proposed.action === "external" ? proposed.action : "read";
    const requiresConfirmation = action !== "read" || validatedSteps.some((step) => step.operation === "write") ||
      selected.some((agent) => agent.permissions === "write_with_confirmation");

    const taskId = randomUUID();
    const firecrawlTask = selected.some((agent) => agent.id === "firecrawl")
      ? issueFirecrawlTaskToken(taskId)
      : null;
    const calendarTask = selected.some((agent) => agent.id === "google-calendar")
      ? issueAgentTaskToken("google-calendar", taskId)
      : null;

    return NextResponse.json({
      plan: {
        taskId,
        taskToken: firecrawlTask?.token,
        taskExpiresAt: firecrawlTask?.expiresAt,
        calendarTaskToken: calendarTask?.token,
        calendarTaskExpiresAt: calendarTask?.expiresAt,
        summary: typeof proposed.summary === "string" ? proposed.summary.slice(0, 300) : "Plano preparado.",
        agents: selected.map((agent) => ({
          id: agent.id,
          name: agent.name,
          permissions: agent.permissions,
        })),
        steps: validatedSteps,
        action,
        reason: typeof proposed.reason === "string" ? proposed.reason.slice(0, 500) : "",
        requiresConfirmation,
        execution: "not_executed",
      },
      notice: "O ALEX dividiu e validou o pedido, mas este endpoint ainda não executa Calendar ou Todoist. Só a pesquisa Firecrawl e a criação de tarefas simples no Google Calendar têm executor disponível; qualquer escrita exige confirmação explícita.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Erro interno ao preparar o plano. Nenhuma ação foi executada." }, { status: 500 });
  }
}
