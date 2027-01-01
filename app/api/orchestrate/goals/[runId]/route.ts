import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { enforceDistributedRateLimit } from "@/lib/api-security";
import { listGoalEngineEvents } from "@/lib/goal-engine-event-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ runId: string }> },
) {
  const limited = await enforceDistributedRateLimit(request, "goal-engine-history", 30, 60_000);
  if (limited) return limited;

  const session = await getGoogleSessionOrPersistent(request);
  if (!session?.sub) {
    return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX para consultar o histórico." }, {
      status: 401, headers: { "Cache-Control": "no-store" },
    });
  }

  const { runId } = await context.params;
  const rawLimit = new URL(request.url).searchParams.get("limit");
  const limit = rawLimit === null ? 100 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return NextResponse.json({ error: "O limite deve estar entre 1 e 100." }, {
      status: 400, headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const events = await listGoalEngineEvents(session.sub, runId, limit);
    const terminalEvent = [...events].reverse().find(item => item.event.type === "goal.finished")?.event;
    const status = terminalEvent?.type === "goal.finished"
      ? terminalEvent.status
      : events.length ? "running" : "not_found";
    return NextResponse.json({
      runId,
      status,
      count: events.length,
      events,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = /inválido|invalid|Limite/.test(message) ? 400 : 503;
    return NextResponse.json({ error: status === 400 ? message : "Não foi possível consultar o histórico desta execução." }, {
      status, headers: { "Cache-Control": "no-store" },
    });
  }
}
