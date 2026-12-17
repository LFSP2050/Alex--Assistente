import { NextRequest, NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json.mjs";
import { getTodoistSession, getTodoistSessionOrPersistent, todoistRequest } from "@/lib/todoist-auth";
import { requireAlexRequest } from "@/lib/alex-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const authError = await requireAlexRequest(request);
  if (authError) return authError;
  if (!getTodoistSession(request)) return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX neste navegador." }, { status: 401 });
  const session = await getTodoistSessionOrPersistent(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX." }, { status: 401 });
  try {
    const { data } = await todoistRequest(session, "/tasks?limit=100");
    return NextResponse.json({ tasks: Array.isArray(data) ? data : data?.results || [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível carregar tarefas do Todoist." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireAlexRequest(request);
  if (authError) return authError;
  if (!getTodoistSession(request)) return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX neste navegador." }, { status: 401 });
  const session = await getTodoistSessionOrPersistent(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX." }, { status: 401 });
  try {
    const parsedBody = await readBoundedJson(request, 16384);
    if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
    const body = parsedBody.data as any;
    const content = typeof body.content === "string" ? body.content.trim().slice(0, 500) : "";
    if (!content) return NextResponse.json({ error: "Escreve o nome da tarefa." }, { status: 400 });
    const payload: Record<string, unknown> = { content };
    if (typeof body.projectId === "string" && body.projectId) payload.project_id = body.projectId;
    if (typeof body.dueString === "string" && body.dueString.trim()) payload.due_string = body.dueString.trim();
    if (["p1","p2","p3","p4"].includes(body.priority)) payload.priority = Number(String(body.priority).slice(1));
    const { data } = await todoistRequest(session, "/tasks", { method: "POST", body: JSON.stringify(payload) });
    return NextResponse.json({ task: data }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível criar a tarefa no Todoist." }, { status: 502 });
  }
}
