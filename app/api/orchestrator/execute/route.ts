import { NextRequest, NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json.mjs";
import { createHash } from "node:crypto";
import { insertPrivateRecordIfAbsent } from "@/lib/persistent-store";
import { requireAlexRequest } from "@/lib/alex-auth";
import { verifyFirecrawlTaskToken } from "@/lib/orchestrator-task";
import { getGoogleSession, googleCalendarRequest, savePersistentGoogleSession } from "@/lib/google-auth";
import { getTodoistSession, getTodoistSessionOrPersistent, todoistRequest } from "@/lib/todoist-auth";

export const runtime = "nodejs";

const FIRECRAWL_SEARCH_CREDITS = 2;
const TASK_CREDIT_LIMIT = 25;
const TASK_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Executes only explicit read operations for connected agents. Writes remain disabled. */
export async function POST(request: NextRequest) {
  const authError = await requireAlexRequest(request);
  if (authError) return authError;

  try {
    const parsedBody = await readBoundedJson(request, 8192);
  if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
  const body = parsedBody.data as any;
    if (body?.operation !== "read") {
      return NextResponse.json({ error: "O executor central só permite operações de leitura. As alterações continuam bloqueadas." }, { status: 403 });
    }

    if (body?.agentId === "google-calendar") {
      const session = getGoogleSession(request);
      if (!session) return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
      const now = new Date();
      const timeMin = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const timeMax = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString();
      const query = new URLSearchParams({
        maxResults: "100",
        orderBy: "startTime",
        singleEvents: "true",
        timeMin,
        timeMax,
      });
      const { data, session: valid } = await googleCalendarRequest(
        session,
        "/calendars/primary/events?" + query.toString(),
        { method: "GET" },
      );
      if (valid !== session) await savePersistentGoogleSession(valid);
      const events = Array.isArray(data?.items) ? data.items.slice(0, 100).map((event: any) => ({
        id: typeof event.id === "string" ? event.id : "",
        summary: typeof event.summary === "string" ? event.summary : "(Sem título)",
        start: event.start?.dateTime || event.start?.date || null,
        end: event.end?.dateTime || event.end?.date || null,
        location: typeof event.location === "string" ? event.location : undefined,
        status: typeof event.status === "string" ? event.status : undefined,
      })) : [];
      return NextResponse.json({
        agent: "google-calendar",
        mode: "read_only",
        events,
        window: { from: timeMin, to: timeMax },
        execution: "completed",
      }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body?.agentId === "todoist") {
      if (!getTodoistSession(request)) return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX neste navegador." }, { status: 401 });
      const session = await getTodoistSessionOrPersistent(request);
      if (!session) return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX." }, { status: 401 });
      const { data } = await todoistRequest(session, "/tasks?limit=100", { method: "GET" });
      const tasks = Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
      return NextResponse.json({
        agent: "todoist",
        mode: "read_only",
        tasks: tasks.slice(0, 100).map((task: any) => ({
          id: typeof task.id === "string" ? task.id : "",
          content: typeof task.content === "string" ? task.content : "",
          description: typeof task.description === "string" ? task.description : undefined,
          due: task.due?.date || null,
          priority: typeof task.priority === "number" ? task.priority : undefined,
          isCompleted: Boolean(task.is_completed ?? task.completed),
          projectId: task.project_id || undefined,
        })),
        execution: "completed",
      }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body?.agentId !== "firecrawl") {
      return NextResponse.json({ error: "Agente não autorizado neste executor." }, { status: 403 });
    }

    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "Firecrawl ainda não está configurado no servidor." }, { status: 503 });

    const taskId = typeof body.taskId === "string" ? body.taskId : "";
    if (!TASK_ID_PATTERN.test(taskId)) {
      return NextResponse.json({ error: "ID de tarefa inválido. Cria primeiro um plano no ALEX." }, { status: 400 });
    }
    if (!verifyFirecrawlTaskToken(taskId, body.taskToken)) {
      return NextResponse.json({ error: "Token de tarefa inválido ou expirado. Prepara um novo plano no ALEX." }, { status: 403 });
    }

    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 3 || query.length > 500) {
      return NextResponse.json({ error: "A pesquisa deve ter entre 3 e 500 caracteres." }, { status: 400 });
    }

    const taskKey = createHash("sha256").update(taskId).digest("hex");
    const markerPath = `alex/private/orchestrator/firecrawl/${taskKey}.json`;
    try {
      const reserved = await insertPrivateRecordIfAbsent(markerPath, JSON.stringify({
        agent: "firecrawl",
        estimatedCredits: FIRECRAWL_SEARCH_CREDITS,
        taskLimit: TASK_CREDIT_LIMIT,
        reservedAt: new Date().toISOString(),
      }));
      if (!reserved) {
        return NextResponse.json({
          error: "Esta tarefa já consumiu a sua pesquisa Firecrawl. Cria uma nova tarefa para continuar.",
        }, { status: 409 });
      }
    } catch {
      return NextResponse.json({
        error: "Esta tarefa já consumiu a sua pesquisa Firecrawl ou não foi possível reservar o limite. Cria uma nova tarefa para continuar.",
      }, { status: 409 });
    }

    const upstream = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ query, limit: 10, sources: ["web"] }),
      cache: "no-store",
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return NextResponse.json({
        error: data?.error || data?.message || "Firecrawl não conseguiu concluir a pesquisa. O crédito reservado não será reutilizado automaticamente.",
      }, { status: upstream.status });
    }
    const rawResults = Array.isArray(data?.data?.web)
      ? data.data.web
      : Array.isArray(data?.data) ? data.data : [];
    const results = rawResults.slice(0, 10).map((item: any) => ({
      title: typeof item.title === "string" ? item.title : "Resultado sem título",
      url: typeof item.url === "string" ? item.url : "",
      description: typeof item.description === "string" ? item.description : typeof item.snippet === "string" ? item.snippet : "",
    })).filter((item: any) => item.url);

    return NextResponse.json({
      agent: "firecrawl",
      mode: "read_only",
      query,
      results,
      credits: { estimated: FIRECRAWL_SEARCH_CREDITS, taskLimit: TASK_CREDIT_LIMIT, remainingWithinLimit: TASK_CREDIT_LIMIT - FIRECRAWL_SEARCH_CREDITS },
      execution: "completed",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Erro interno ao executar a tarefa. Nenhuma alteração externa foi feita.",
    }, { status: 500 });
  }
}
