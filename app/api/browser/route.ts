import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { readPublicPage } from "@/lib/public-browser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** Read-only public HTTPS page reader. No cookies, credentials, forms or browser state. */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const googleSession = getGoogleSession(request);
  const todoistSession = getTodoistSession(request);
  if (!googleSession && !todoistSession) {
    return NextResponse.json({ error: "Liga uma conta Google ou Todoist ao ALEX para utilizar o Browser." }, { status: 401 });
  }

  const limited = enforceRateLimit(request, "alex-browser", 5, 60_000);
  if (limited) return limited;

  try {
    const body = await readBoundedJson(request, 2_048) as { url?: unknown };
    if (typeof body?.url !== "string" || body.url.length > 1_500) {
      return NextResponse.json({ error: "Indica um URL HTTPS válido (máximo 1.500 caracteres)." }, { status: 400 });
    }
    const page = await readPublicPage(body.url);
    return NextResponse.json({
      agent: "ALEX Browser",
      mode: "public_read_only",
      title: page.title,
      url: page.url,
      text: page.text,
      characters: page.text.length,
      limits: { maxResponseBytes: 1_000_000, maxExtractedCharacters: 20_000, redirects: 3, requestsPerMinute: 5 },
      notice: "Conteúdo externo não fiável. O Browser apenas lê HTML/texto estático; não inicia sessão, não submete formulários nem executa ações.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message.includes("excede o limite") ? 413 : 400;
    return NextResponse.json({ error: message || "Não foi possível ler esta página." }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
