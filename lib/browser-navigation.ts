import { connect } from "@cloudflare/playwright";

export type BrowserBinding = Parameters<typeof connect>[0];

const MAX_TEXT_LENGTH = 24_000;
const NAVIGATION_TIMEOUT_MS = 20_000;

export function isPublicHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host === "metadata.google.internal" ||
      host === "metadata" ||
      host === "0.0.0.0" ||
      host === "::" ||
      host === "::1" ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Read-only public-web navigation through Cloudflare Browser Run.
 * No form submission, clicking, downloads, uploads or authenticated profiles.
 * Every requested URL is checked, including subresources and redirects.
 */
export async function readPublicPage(browserBinding: BrowserBinding, rawUrl: string) {
  const initialUrl = isPublicHttpUrl(rawUrl);
  if (!initialUrl) throw new Error("URL inválido ou endereço não público. Só são permitidos sites HTTP/HTTPS públicos.");

  const browser = await connect(browserBinding);
  try {
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS);
    await page.route("**/*", async (route) => {
      const target = isPublicHttpUrl(route.request().url());
      if (!target) return route.abort("blockedbyclient");
      return route.continue();
    });

    const response = await page.goto(initialUrl.toString(), { waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS });
    const title = await page.title().catch(() => "");
    const finalUrl = page.url();
    if (!isPublicHttpUrl(finalUrl)) throw new Error("A navegação foi bloqueada porque o site redirecionou para um endereço não público.");

    const content = await page.locator("body").innerText({ timeout: 5_000 }).catch(() => "");
    const links = await page.locator("a[href]").evaluateAll((anchors: HTMLAnchorElement[]) =>
      anchors.slice(0, 40).map((anchor) => ({
        text: (anchor.innerText || anchor.getAttribute("aria-label") || "").trim().slice(0, 160),
        url: anchor.href,
      })).filter((link) => link.text && /^https?:\/\//i.test(link.url))
    );

    return {
      title: title.slice(0, 300),
      url: finalUrl,
      status: response?.status() ?? null,
      text: content.slice(0, MAX_TEXT_LENGTH),
      truncated: content.length > MAX_TEXT_LENGTH,
      links,
      mode: "read_only",
      provider: "cloudflare-browser-run",
    };
  } finally {
    await browser.close().catch(() => undefined);
  }
}
