import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { createAgentPlan } from "@/lib/agent-planner";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { getTodoistSession, getTodoistSessionOrPersistent } from "@/lib/todoist-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function responseError(message: string, status: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * Authenticated, deterministic planning endpoint.
 * It returns an allow-listed plan only; it never invokes agents or providers,
 * consumes research credits, writes data, or schedules external actions.
 */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const limited = await enforceDistributedRateLimit(request, "orchestrator-plan", 20, 60_000);
  if (limited) return limited;

  const google = await getGoogleSessionOrPersistent(request);
  // Unlike the Google helper, the Todoist persistent-session helper can fall back\n  // to a server-side token without proving browser ownership. Require the\n  // encrypted owner cookie before considering that integration authenticated.\n  const todoistBrowser = getTodoistSession(request);\n  const todoist = todoistBrowser ? await getTodoistSessionOrPersistent(request) : null;
  if (!google && !todoist) {
    return responseError("Liga uma conta Google ou Todoist autorizada ao ALEX para criar um plano.", 401);
  }

  try {
    const body = await readBoundedJson(request, 4_000) as { goal?: unknown };
    if (typeof body?.goal !== "string") {
      return responseError("O pedido tem de incluir um objetivo em texto.", 400);
    }
    const goal = body.goal.trim();
    if (!goal || goal.length > 2_000) {
      return responseError("O objetivo tem de ter entre 1 e 2.000 caracteres.", 400);
    }

    const plan = createAgentPlan(goal);
    return NextResponse.json({
      ...plan,
      generatedAt: new Date().toISOString(),
      execution: "not_started",
      message: "Plano preparado. Nenhum agente foi executado e nenhuma alteração foi efetuada.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return responseError("Não foi possível preparar o plano. Nenhuma ação foi executada.", 400);
  }
}
