import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { callCloudflareAi } from "@/lib/cloudflare-ai";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { emptyBusinessState, readBusinessState, saveBusinessState, validateProductDraft } from "@/lib/business-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function ownerFor(request: NextRequest) {
  const google = getGoogleSession(request);
  const todoist = getTodoistSession(request);
  return google?.email || todoist?.owner_email || null;
}

export async function GET(request: NextRequest) {
  const owner = ownerFor(request);
  if (!owner) return NextResponse.json({ error: "Liga a tua conta Google ou Todoist ao ALEX para abrir o gestor de negócio." }, { status: 401 });
  try {
    const state = await readBusinessState(owner);
    return NextResponse.json({ state, mode: "draft_only", aiProvider: "cloudflare_workers_ai" }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível carregar o negócio." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "business-manager", 5, 60_000);
  if (limited) return limited;
  const owner = ownerFor(request);
  if (!owner) return NextResponse.json({ error: "Liga a tua conta Google ou Todoist ao ALEX antes de gerir o negócio." }, { status: 401 });

  try {
    const body = await readBoundedJson(request, 8_000) as { action?: unknown; idea?: unknown; title?: unknown; description?: unknown };
    const state = await readBusinessState(owner);

    if (body.action === "generate-plan") {
      const idea = typeof body.idea === "string" ? body.idea.trim() : state.idea;
      if (idea.length < 10 || idea.length > 500) {
        return NextResponse.json({ error: "A ideia deve ter entre 10 e 500 caracteres." }, { status: 400 });
      }
      const system = [
        "És o diretor de estratégia do ALEX Business Manager.",
        "Responde exclusivamente em português de Portugal, com linguagem prática e concreta.",
        "Objetivo: desenhar um micro-negócio digital que possa começar sem investimento inicial, sem stock físico e sem logística.",
        "Usa apenas ferramentas gratuitas. Não recomendes subscrições, anúncios pagos, compras, empréstimos ou serviços pagos.",
        "Não afirmes que existe procura, concorrência, preço ideal ou vendas sem evidência. Identifica hipóteses que precisam de validação.",
        "Não publiques produtos, não contactes clientes, não aceites pagamentos e não assumas compromissos legais ou fiscais.",
        "Estrutura a resposta com: conceito, cliente-alvo, problema, produto mínimo digital, índice/conteúdo, canais orgânicos gratuitos, plano de validação de 7 dias, custos (separar 0€ de custos variáveis/plataforma), riscos e próximos passos.",
        "Prioriza um produto simples que possa ser criado e gerido a partir de um iPhone. Evita promessas de rendimento garantido."
      ].join("\n");
      const prompt = "Desenvolve o plano inicial para esta ideia: " + idea +
        "\n\nContexto: proprietário em Portugal, quer rendimento complementar passivo, não quer investimento inicial nem logística física. Faz um plano executável e assinala o que ainda depende de validação.";
      const plan = await callCloudflareAi({ transcript: prompt, system });
      const next = await saveBusinessState(owner, { ...state, idea, plan, planUpdatedAt: new Date().toISOString() });
      return NextResponse.json({ state: next, message: "Plano gerado e guardado em privado.", provider: "cloudflare_workers_ai" }, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (body.action === "add-product-draft") {
      const product = validateProductDraft({ title: body.title, description: body.description });
      if (state.products.length >= 100) return NextResponse.json({ error: "Limite de rascunhos atingido." }, { status: 409 });
      const next = await saveBusinessState(owner, {
        ...state,
        products: [...state.products, { id: randomUUID(), ...product, status: "draft", createdAt: new Date().toISOString() }],
      });
      return NextResponse.json({ state: next, message: "Rascunho guardado. Ainda não foi publicado." }, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (body.action === "update-idea") {
      const idea = typeof body.idea === "string" ? body.idea.trim() : "";
      if (idea.length < 10 || idea.length > 500) return NextResponse.json({ error: "A ideia deve ter entre 10 e 500 caracteres." }, { status: 400 });
      const next = await saveBusinessState(owner, { ...state, idea });
      return NextResponse.json({ state: next, message: "Ideia guardada." }, { headers: { "Cache-Control": "no-store" } });
    }

    return NextResponse.json({ error: "Ação não reconhecida." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível concluir a operação.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
