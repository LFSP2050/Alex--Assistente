import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { ALEX_AGENTS } from "@/lib/agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SafeCommand = "help" | "agents" | "status";

function resolveSafeCommand(input: string): SafeCommand | null {
  const normalized = input.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (/^(ajuda|help|comandos|o que podes fazer)\??$/.test(normalized)) return "help";
  if (/^(agentes|lista de agentes|que agentes tens|mostrar agentes)\??$/.test(normalized)) return "agents";
  if (/^(estado|estado do sistema|status|como esta o sistema)\??$/.test(normalized)) return "status";
  return null;
}

/**
 * Safe command dispatcher foundation.
 * Only deterministic, read-only informational commands are executable here.
 * All writes, device controls, financial actions and external workflows remain disabled.
 */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  if (!getGoogleSession(request) && !getTodoistSession(request)) {
    return NextResponse.json({ error: "Liga primeiro uma conta ao ALEX." }, { status: 401 });
  }

  const limited = enforceRateLimit(request, "commands", 30, 60_000);
  if (limited) return limited;

  try {
    const body = await readBoundedJson(request, 4_000) as { command?: unknown };
    if (typeof body?.command !== "string" || !body.command.trim() || body.command.length > 300) {
      return NextResponse.json({ error: "Envia um comando válido (máximo 300 caracteres)." }, { status: 400 });
    }

    const command = resolveSafeCommand(body.command);
    if (!command) {
      return NextResponse.json({
        status: "not_enabled",
        executed: false,
        message: "Ainda não tenho um executor ativo para esse pedido. Nesta fase só posso apresentar ajuda, agentes e estado do catálogo. Nenhuma ação foi executada.",
        availableCommands: ["ajuda", "agentes", "estado do sistema"],
        policy: "read_only"
      }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }

    if (command === "help") {
      return NextResponse.json({
        status: "completed",
        executed: true,
        command,
        message: "Comandos informativos disponíveis: «agentes» mostra o catálogo; «estado do sistema» mostra o estado de implementação. Ações de escrita, financeiras e dispositivos ainda não estão ativadas.",
        policy: "read_only"
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const agents = ALEX_AGENTS.map(({ id, name, implementation, connection, permissions, notes }) => ({
      id, name, implementation, connection, permissions, ...(notes ? { notes } : {})
    }));

    if (command === "agents") {
      return NextResponse.json({
        status: "completed", executed: true, command, agents, policy: "read_only"
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const active = agents.filter((agent) => agent.implementation === "active");
    const planned = agents.filter((agent) => agent.implementation === "planned");
    return NextResponse.json({
      status: "completed",
      executed: true,
      command,
      summary: { total: agents.length, active: active.length, partial: agents.length - active.length - planned.length, planned: planned.length },
      agents,
      policy: "read_only"
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return NextResponse.json(
      { error: message.includes("tamanho permitido") ? message : "Pedido inválido ou erro interno." },
      { status: message.includes("tamanho permitido") ? 413 : 400 }
    );
  }
}
