import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { ALEX_AGENTS } from "@/lib/agents";
import { createExecutionPlan } from "@/lib/orchestrator-core";
import { getGoogleSession, getGoogleSessionOrPersistent, savePersistentGoogleSession, googleCalendarRequest, setSessionCookie } from "@/lib/google-auth";
import { getTodoistSessionOrPersistent, todoistRequest, setTodoistSessionCookie } from "@/lib/todoist-auth";
import { callMetricoolToolByAliases, extractMetricoolToolContent, getMetricoolMcpSession } from "@/lib/metricool-mcp";
import { normalizeMetricoolNetworks, normalizeMetricoolProfiles, selectMetricoolProfile } from "@/lib/metricool";
import { readBusinessState } from "@/lib/business-manager";
import { listLearningMemories } from "@/lib/learning-memory";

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


  const limited = enforceRateLimit(request, "commands", 30, 60_000);
  if (limited) return limited;

  try {
    const body = await readBoundedJson(request, 4_000) as { command?: unknown };
    if (typeof body?.command !== "string" || !body.command.trim() || body.command.length > 300) {
      return NextResponse.json({ error: "Envia um comando válido (máximo 300 caracteres)." }, { status: 400 });
    }

    const command = resolveSafeCommand(body.command);
    const plan = createExecutionPlan(body.command);
    if (plan.capability === "learning.read") {
      const google = await getGoogleSessionOrPersistent(request);
      const todoist = google ? await getTodoistSessionOrPersistent(request) : null;
      const owner = google?.sub || null;
      if (!owner) return NextResponse.json({ error: "Liga primeiro uma conta Google ou Todoist autorizada ao ALEX." }, { status: 401 });
      const memories = await listLearningMemories(owner, 50);
      return NextResponse.json({ status: "completed", executed: true, intent: "learning", memories, count: memories.length, policy: "read_only" }, { headers: { "Cache-Control": "no-store" } });
    }
    if (plan.capability === "business.read") {
      const normalized = body.command.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (/\b(cria|criar|adiciona|adicionar|apaga|apagar|elimina|eliminar|remove|remover|altera|alterar|edita|editar|atualiza|atualizar|modifica|modificar|marca|marcar|move|mover|reagenda|reagendar|agendar|agenda|cancela|cancelar|desliga|desligar|liga|ligar|transfere|transferir|envia|enviar|publica|publicar|partilha|partilhar|compra|comprar|vende|vender|paga|pagar)\b/.test(normalized)) {
        return NextResponse.json({ status: "not_enabled", executed: false, message: "Este pedido pode alterar o teu negócio. Nenhuma alteração foi executada.", policy: "read_only" }, { status: 400 });
      }
      const google = await getGoogleSessionOrPersistent(request);
      const todoist = google ? await getTodoistSessionOrPersistent(request) : null;
      const owner = google?.email || null;
      if (!owner) return NextResponse.json({ error: "Liga primeiro uma conta Google ou Todoist autorizada ao ALEX." }, { status: 401 });
      const state = await readBusinessState(owner);
      return NextResponse.json({
        status: "completed",
        executed: true,
        intent: "business",
        business: {
          idea: state.idea,
          plan: state.plan,
          planUpdatedAt: state.planUpdatedAt,
          products: state.products.slice(0, 50).map(product => ({ title: product.title, description: product.description, status: product.status, createdAt: product.createdAt })),
          totalProducts: state.products.length,
          updatedAt: state.updatedAt,
        },
        policy: "read_only",
      }, { headers: { "Cache-Control": "no-store" } });
    }
    if (plan.capability === "metricool.read") {
      const normalized = body.command.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (/\b(cria|criar|adiciona|adicionar|apaga|apagar|elimina|eliminar|remove|remover|altera|alterar|edita|editar|atualiza|atualizar|modifica|modificar|marca|marcar|move|mover|reagenda|reagendar|agendar|agenda|cancela|cancelar|desliga|desligar|liga|ligar|transfere|transferir|envia|enviar|publica|publicar|partilha|partilhar|compra|comprar|vende|vender|paga|pagar)\b/.test(normalized)) {
        return NextResponse.json({ status: "not_enabled", executed: false, message: "Este pedido pode alterar dados. Nenhuma publicação foi criada ou agendada.", policy: "read_only" }, { status: 400 });
      }
      const google = await getGoogleSessionOrPersistent(request);
      if (!google) return NextResponse.json({ error: "Liga primeiro a conta Google autorizada ao ALEX." }, { status: 401 });
      const session = await getMetricoolMcpSession(google.sub);
      if (!session) return NextResponse.json({ connected: false, error: "Liga primeiro a conta Metricool ao ALEX." }, { status: 401 });
      const { result: brandsResult } = await callMetricoolToolByAliases(google.sub, ["get_brands", "getBrands", "getBrandSettings"]);
      const brands = normalizeMetricoolProfiles(extractMetricoolToolContent(brandsResult));
      const selected = selectMetricoolProfile(brands);
      if (!selected) return NextResponse.json({ status: "completed", executed: true, connected: true, brand: null, brands: [], policy: "read_only" }, { headers: { "Cache-Control": "no-store" } });
      const brandId = String(selected.id ?? selected.blogId ?? selected.brandId ?? "");
      const brand = {
        id: brandId,
        name: String(selected.label ?? selected.name ?? "Marca Metricool"),
        networks: normalizeMetricoolNetworks(selected),
      };
      const wantsPosts = /\b(publicacoes|posts|publicados|agendados|planeador)\b/.test(normalized);
      if (!wantsPosts) {
        return NextResponse.json({ status: "completed", executed: true, connected: true, brand, brands: brands.map(item => ({ id: String(item.id ?? item.blogId ?? item.brandId ?? ""), name: String(item.label ?? item.name ?? "Marca Metricool") })), policy: "read_only" }, { headers: { "Cache-Control": "no-store" } });
      }
      if (!/^\d+$/.test(brandId)) return NextResponse.json({ error: "A conta Metricool não devolveu uma marca válida." }, { status: 502 });
      const now = new Date();
      const from = now.toISOString();
      const to = new Date(now.getTime() + 30 * 86400000).toISOString();
      const { result: postsResult } = await callMetricoolToolByAliases(google.sub, ["get_scheduled_posts", "getScheduledPosts"], {
        brandId, blogId: brandId, from, fromDate: from, to, toDate: to, timezone: "Europe/Lisbon", extendedRange: false,
      });
      return NextResponse.json({ status: "completed", executed: true, connected: true, brand, posts: extractMetricoolToolContent(postsResult), window: { from, to, timezone: "Europe/Lisbon" }, policy: "read_only" }, { headers: { "Cache-Control": "no-store" } });
    }
    if (plan.capability === "calendar.read" || plan.capability === "todoist.read") {
      const normalized = body.command.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (/\b(cria|criar|adiciona|adicionar|apaga|apagar|elimina|eliminar|remove|remover|altera|alterar|edita|editar|atualiza|atualizar|modifica|modificar|marca|marcar|move|mover|reagenda|reagendar|agendar|cancela|cancelar|desliga|desligar|liga|ligar|transfere|transferir|envia|enviar|publica|publicar|partilha|partilhar|compra|comprar|vende|vender|paga|pagar)\b/.test(normalized)) {
        return NextResponse.json({ status: "not_enabled", executed: false, message: "Este pedido pode alterar dados. Nenhuma alteração foi executada.", policy: "read_only" }, { status: 400 });
      }
      const wantsCalendar = plan.capability === "calendar.read" || /\b(agenda|calendario|compromissos|eventos|reunioes)\b/.test(normalized);
      const wantsTodoist = plan.capability === "todoist.read" || /\b(tarefas|todoist|lista de tarefas|minhas tarefas|to-do)\b/.test(normalized);
      const googleCookie = getGoogleSession(request);
      const googleSession = (wantsCalendar || wantsTodoist) ? await getGoogleSessionOrPersistent(request) : null;
      const candidateTodoistSession = wantsTodoist && googleSession ? await getTodoistSessionOrPersistent(request) : null;
      const todoistSession = candidateTodoistSession && googleSession &&
        candidateTodoistSession.owner_email.trim().toLowerCase() === googleSession.email.trim().toLowerCase()
        ? candidateTodoistSession : null;
      if ((wantsCalendar || wantsTodoist) && !googleSession) return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX e liga as integrações." }, { status: 401 });
      if (wantsCalendar && !googleSession) return NextResponse.json({ error: "Liga primeiro o Google Calendar ao ALEX." }, { status: 401 });
      if (wantsTodoist && !todoistSession) return NextResponse.json({ error: "Liga o Todoist à mesma conta proprietária do ALEX." }, { status: 401 });
      const result: Record<string, unknown> = { status: "completed", executed: true, intent: wantsCalendar && wantsTodoist ? "calendar_and_tasks" : wantsCalendar ? "calendar" : "tasks", policy: "read_only" };
      let refreshedGoogle: Awaited<ReturnType<typeof googleCalendarRequest>>["session"] | null = null;
      let refreshedTodoist: Awaited<ReturnType<typeof todoistRequest>>["session"] | null = null;
      if (wantsCalendar && googleSession) {
        const now = new Date();
        const q = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: "50", timeMin: new Date(now.getTime() - 7*86400000).toISOString(), timeMax: new Date(now.getTime() + 30*86400000).toISOString() });
        const r = await googleCalendarRequest(googleSession, "/calendars/primary/events?" + q.toString(), { signal: AbortSignal.timeout(9000) });
        refreshedGoogle = r.session;
        result.events = (Array.isArray(r.data?.items) ? r.data.items : []).slice(0,50).map((e: any) => ({ id: e.id, title: typeof e.summary === "string" ? e.summary : "(Sem título)", start: e.start?.dateTime || e.start?.date || null, end: e.end?.dateTime || e.end?.date || null, location: typeof e.location === "string" ? e.location : undefined, status: e.status }));
      }
      if (wantsTodoist && todoistSession) {
        const r = await todoistRequest(todoistSession, "/tasks?limit=50", { signal: AbortSignal.timeout(9000) });
        refreshedTodoist = r.session;
        const source = Array.isArray(r.data) ? r.data : Array.isArray(r.data?.results) ? r.data.results : [];
        result.tasks = source.slice(0,50).map((t: any) => ({ id: t.id, content: typeof t.content === "string" ? t.content : "(Sem título)", due: t.due?.date || t.due?.datetime || null, priority: t.priority ?? null, isCompleted: Boolean(t.is_completed ?? t.isCompleted) }));
      }
      const response = NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
      if (refreshedGoogle && refreshedGoogle !== googleCookie) { await savePersistentGoogleSession(refreshedGoogle).catch(() => undefined); setSessionCookie(response, refreshedGoogle); }
      if (refreshedTodoist) setTodoistSessionCookie(response, refreshedTodoist);
      return response;
    }
    if (!command) {
      return NextResponse.json({
        status: "not_enabled",
        executed: false,
        message: "Ainda não existe um executor ativo para este pedido. Estão disponíveis consultas de agenda, tarefas, Metricool e Business Manager, ajuda, agentes e estado do sistema. Nenhuma ação foi executada.",
        availableCommands: ["ajuda", "agentes", "estado do sistema", "consulta a minha agenda", "mostra as minhas tarefas", "mostra o estado da Metricool", "mostra o meu negócio"],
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
      summary: { total: agents.length, active: active.length, partial: agents.length - active.length - planned.length, planned: planned.length, connectivity: "not_checked" },
      statusNote: "Os estados ativo/parcial/planeado descrevem apenas a implementação. A conectividade real das contas e serviços não foi testada.",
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
