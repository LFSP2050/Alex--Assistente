import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { readPublicPage, validatePublicUrl } from "@/lib/public-browser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

type BrowserWorkerResponse = {
  agent?: string;
  status?: string;
  mode?: string;
  page?: { title?: string; url?: string; text?: string };
  notice?: string;
  error?: string;
};

async function readRenderedPage(url: string) {
  const endpoint = process.env.ALEX_BROWSER_URL;
  const token = process.env.ALEX_BROWSER_TOKEN;
  if (!endpoint || !token) return null;

  let workerUrl: URL;
  try {
    workerUrl = new URL(endpoint);
  } catch {
    throw new Error("A configuração do ALEX Browser remoto é inválida.");
  }
  if (workerUrl.protocol !== "https:" || workerUrl.username || workerUrl.password) {
    throw new Error("O endpoint remoto do ALEX Browser tem de ser HTTPS.");
  }

  const response = await fetch(workerUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify({ url }),
    cache: "no-store",
    signal: AbortSignal.timeout(13_000),
  });

  const result = await response.json().catch(() => null) as BrowserWorkerResponse | null;
  if (!response.ok || result?.status !== "success" || !result.page) {
    throw new Error(result?.error || "O browser remoto não conseguiu abrir esta página.");
  }

  const finalUrl = validatePublicUrl(result.page.url || "");
  const requestedUrl = new URL(url);
  if (finalUrl.hostname !== requestedUrl.hostname) {
    throw new Error("O destino mudou de domínio durante a navegação; pedido bloqueado.");
  }

  return {
    agent: "ALEX Browser",
    mode: "rendered_read_only",
    title: String(result.page.title || finalUrl.hostname).slice(0, 200),
    url: finalUrl.toString(),
    text: String(result.page.text || "").slice(0, 12_000),
    characters: String(result.page.text || "").slice(0, 12_000).length,
    notice: result.notice || "Conteúdo externo não fiável. Apenas leitura; sem início de sessão ou ações.",
  };
}

/** Authenticated public-page reader. Remote Chromium is used only when Preview/Production secrets are configured. */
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

    const url = validatePublicUrl(body.url).toString();
    const rendered = await readRenderedPage(url);
    if (rendered) {
      return NextResponse.json(rendered, { headers: { "Cache-Control": "no-store" } });
    }

    const page = await readPublicPage(url);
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
