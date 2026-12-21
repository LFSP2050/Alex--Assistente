import { isPublicHttpUrl } from "./public-url.ts";

export type RemoteBrowserConfig = { endpoint?: string; token?: string };
export type RemoteBrowserResult = {
  title: string; url: string; status: number | null; text: string; truncated: boolean;
  links: Array<{ text: string; url: string }>; mode: "read_only"; provider: "remote-playwright";
};
const MAX_RESPONSE_BYTES = 160_000;
const MAX_TEXT_LENGTH = 24_000;
const TIMEOUT_MS = 25_000;

/** Provider-neutral, read-only adapter for an optional self-hosted Playwright service. */
export async function readWithRemoteBrowser(rawUrl: string, config: RemoteBrowserConfig): Promise<RemoteBrowserResult | null> {
  if (!config.endpoint || !config.token) return null;
  const target = isPublicHttpUrl(rawUrl);
  if (!target) throw new Error("URL inválido ou endereço não público.");
  let endpoint: URL;
  try { endpoint = new URL(config.endpoint); } catch { throw new Error("O endpoint do browser remoto não é válido."); }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) throw new Error("O browser remoto tem de usar um endpoint HTTPS válido.");

  const response = await fetch(endpoint.toString(), {
    method: "POST", redirect: "error",
    headers: { "content-type": "application/json", "accept": "application/json", "authorization": "Bearer " + config.token },
    body: JSON.stringify({ operation: "read", url: target.toString(), limits: { textCharacters: MAX_TEXT_LENGTH, links: 40, timeoutMs: TIMEOUT_MS } }),
    cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("O browser remoto respondeu com HTTP " + response.status + ".");
  if (!/application\/json/i.test(response.headers.get("content-type") || "") || !response.body) throw new Error("O browser remoto devolveu uma resposta inválida.");

  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error("A resposta do browser remoto excedeu o limite permitido."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }

  let data: any;
  try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("O browser remoto devolveu JSON inválido."); }
  const finalUrl = typeof data?.url === "string" ? data.url : target.toString();
  const checkedFinalUrl = isPublicHttpUrl(finalUrl);
  if (!checkedFinalUrl || checkedFinalUrl.hostname !== target.hostname) throw new Error("O browser remoto tentou devolver um destino fora do domínio autorizado.");

  const text = typeof data?.text === "string" ? data.text.slice(0, MAX_TEXT_LENGTH) : "";
  const links = Array.isArray(data?.links) ? data.links.slice(0, 40).flatMap((link: any) => {
    if (typeof link?.text !== "string" || typeof link?.url !== "string") return [];
    const checked = isPublicHttpUrl(link.url);
    if (!checked || checked.hostname !== target.hostname) return [];
    return [{ text: link.text.slice(0, 160), url: checked.toString() }];
  }) : [];
  return {
    title: typeof data?.title === "string" ? data.title.slice(0, 300) : "",
    url: checkedFinalUrl.toString(), status: Number.isInteger(data?.status) ? data.status : null,
    text, truncated: Boolean(data?.truncated) || (typeof data?.text === "string" && data.text.length > MAX_TEXT_LENGTH),
    links, mode: "read_only", provider: "remote-playwright",
  };
}
