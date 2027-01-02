import type { launch } from "@cloudflare/playwright";
import { isPublicHttpUrl } from "./public-url.ts";

export type BrowserBinding = Parameters<typeof launch>[0];

const MAX_TEXT_LENGTH = 24_000;
const MAX_HTML_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 12_000;
const NAVIGATION_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;

type PageLink = { text: string; url: string };
type PageReadResult = {
  title: string;
  url: string;
  status: number | null;
  text: string;
  truncated: boolean;
  links: PageLink[];
  mode: "read_only";
  provider: "direct-fetch" | "cloudflare-browser-run";
  steps?: Array<{ title: string; url: string; status: number | null; provider: string }>;
  followedLink?: string;
};

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)));
}

function plainText(html: string): string {
  return decodeHtml(html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(header|footer|nav)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|article|section|h[1-6]|li|tr|br|main)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\t\r ]+/g, " ")
    .replace(/\n\s+/g, "\n")
  ).trim().slice(0, MAX_TEXT_LENGTH);
}

function extractLinks(html: string, baseUrl: string): PageLink[] {
  const links: PageLink[] = [];
  const anchors = html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi);
  for (const match of anchors) {
    const href = match[1].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    const label = plainText(match[2]).slice(0, 160);
    if (!href || !label || href.startsWith("#") || /^javascript:/i.test(href)) continue;
    try {
      const target = new URL(decodeHtml(href), baseUrl);
      if (!isPublicHttpUrl(target.toString())) continue;
      if (!links.some((item) => item.url === target.toString())) links.push({ text: label, url: target.toString() });
    } catch { /* Ignore malformed links. */ }
    if (links.length >= 40) break;
  }
  return links;
}

async function fetchPublicHtml(startUrl: URL) {
  let target = startUrl;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    if (!isPublicHttpUrl(target.toString())) throw new Error("A navegação foi bloqueada porque o destino não é público.");
    const response = await fetch(target.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "Accept": "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; ALEXAssistant/1.0)",
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirects === MAX_REDIRECTS) throw new Error("A página excedeu o limite de redirecionamentos.");
      target = new URL(location, target);
      continue;
    }
    if (!response.ok) throw new Error("O site respondeu com HTTP " + response.status + ".");
    const contentType = response.headers.get("content-type") || "";
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      throw new Error("O endereço não devolveu uma página HTML.");
    }
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > MAX_HTML_BYTES) throw new Error("A página excedeu o tamanho máximo permitido.");
    if (!response.body) throw new Error("O site não devolveu conteúdo legível.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    let receivedBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        receivedBytes += value.byteLength;
        if (receivedBytes > MAX_HTML_BYTES) {
          await reader.cancel();
          throw new Error("A página excedeu o tamanho máximo permitido.");
        }
        html += decoder.decode(value, { stream: true });
      }
      html += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    return { html, url: target.toString(), status: response.status };
  }
  throw new Error("Não foi possível concluir a navegação.");
}

async function readWithFetch(initialUrl: URL) {
  const { html, url, status } = await fetchPublicHtml(initialUrl);
  const title = decodeHtml(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").trim().slice(0, 300);
  const text = plainText(html);
  const links = extractLinks(html, url);
  // A small text payload with an application shell usually needs JavaScript rendering.
  const needsBrowser = text.length < 500 && /<script\b/i.test(html);
  return {
    result: {
      title,
      url,
      status,
      text,
      truncated: text.length >= MAX_TEXT_LENGTH,
      links,
      mode: "read_only" as const,
      provider: "direct-fetch" as const,
    },
    needsBrowser,
  };
}

/**
 * Provider-independent, read-only public page reader.
 * Direct fetch is the default and consumes no Browser Run minutes.
 * Chromium is an optional fallback for JavaScript-rendered pages only.
 * No form submission, clicking, downloads, uploads or authenticated profiles.
 */
export async function readPublicPage(browserBinding: BrowserBinding | undefined, rawUrl: string, followText?: string): Promise<PageReadResult> {
  const initialUrl = isPublicHttpUrl(rawUrl);
  if (!initialUrl) throw new Error("URL inválido ou endereço não público. Só são permitidos sites HTTP/HTTPS públicos.");

  let fetchedResult: PageReadResult | null = null;
  let needsBrowser = false;
  try {
    const fetched = await readWithFetch(initialUrl);
    fetchedResult = fetched.result;
    needsBrowser = fetched.needsBrowser;
  } catch (error) {
    if (!browserBinding) throw error;
  }

  if (fetchedResult && (!needsBrowser || !browserBinding)) {
    if (!followText) return fetchedResult;
    return followPublicLink(browserBinding, fetchedResult, followText);
  }

  if (!browserBinding) throw new Error("A leitura direta não conseguiu obter a página e não existe um motor de browser alternativo configurado.");

  // Keep the Cloudflare-only provider out of the Next.js Node build graph.
  const playwrightModule = "@cloudflare/playwright";
  const { launch } = await import(/* webpackIgnore: true */ playwrightModule);
  const browser = await launch(browserBinding, {
    guardrails: { allowedDomains: [initialUrl.hostname, `*.${initialUrl.hostname}`] },
  });
  try {
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS);
    await page.route("**/*", async (route: {
      request(): { url(): string };
      abort(errorCode?: string): Promise<void>;
      continue(): Promise<void>;
    }) => {
      const target = isPublicHttpUrl(route.request().url());
      if (!target) return route.abort("blockedbyclient");
      return route.continue();
    });

    const response = await page.goto(initialUrl.toString(), { waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS });
    const title = await page.title().catch(() => "");
    const finalUrl = page.url();
    if (!isPublicHttpUrl(finalUrl)) throw new Error("A navegação foi bloqueada porque o site redirecionou para um endereço não público.");
    const content = await page.locator("body").innerText({ timeout: 5_000 }).catch(() => "");
    const rawLinks = await page.locator("a[href]").evaluateAll((anchors: HTMLAnchorElement[]) =>
      anchors.slice(0, 40).map((anchor) => ({
        text: (anchor.innerText || anchor.getAttribute("aria-label") || "").trim().slice(0, 160),
        url: anchor.href,
      }))
    );
    const links = rawLinks.filter((link: PageLink) => link.text && Boolean(isPublicHttpUrl(link.url))).slice(0, 40);
    const result = {
      title: title.slice(0, 300),
      url: finalUrl,
      status: response?.status() ?? null,
      text: content.slice(0, MAX_TEXT_LENGTH),
      truncated: content.length > MAX_TEXT_LENGTH,
      links,
      mode: "read_only" as const,
      provider: "cloudflare-browser-run" as const,
    };
    if (!followText) return result;
    return followPublicLink(browserBinding, result, followText);
  } finally {
    await browser.close().catch(() => undefined);
  }
}


/** Follows exactly one visible public link by exact label; read-only, no form submissions. */
async function followPublicLink(
  browserBinding: BrowserBinding | undefined,
  current: PageReadResult,
  requestedLabel: string,
) {
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const needle = normalize(requestedLabel);
  if (!needle || needle.length > 120) throw new Error("Indica o texto de um link válido (máximo 120 caracteres).");
  const matches = current.links.filter((link) => normalize(link.text) === needle);
  if (matches.length !== 1) {
    throw new Error(matches.length ? "O texto do link corresponde a várias ligações; especifica um texto mais preciso." : "Não encontrei esse link na página. Consulta a lista de ligações disponíveis.");
  }
  const target = isPublicHttpUrl(matches[0].url);
  if (!target) throw new Error("A ligação foi bloqueada porque o destino não é público.");
  const next = await readPublicPage(browserBinding, target.toString());
  return {
    ...next,
    steps: [
      { title: current.title, url: current.url, status: current.status, provider: current.provider },
      { title: next.title, url: next.url, status: next.status, provider: next.provider },
    ],
    followedLink: matches[0].text,
    mode: "read_only" as const,
  };
}
