import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import https from "node:https";
import type { IncomingHttpHeaders } from "node:http";

const MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 10_000;

function ipv4Number(address: string): number {
  return address.split(".").reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0);
}

function inV4(address: string, network: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ipv4Number(address) & mask) === (ipv4Number(network) & mask);
}

function ipv6Groups(address: string): number[] | null {
  let value = address.toLowerCase().split("%")[0];
  if (value.includes(".")) {
    const index = value.lastIndexOf(":");
    const v4 = value.slice(index + 1);
    if (isIP(v4) !== 4) return null;
    const n = ipv4Number(v4);
    value = value.slice(0, index) + ":" + ((n >>> 16) & 0xffff).toString(16) + ":" + (n & 0xffff).toString(16);
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const parts = [...left, ...Array(missing).fill("0"), ...right];
  if (parts.length !== 8 || parts.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  return parts.map((part) => parseInt(part, 16));
}

export function isPublicIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const blocked: Array<[string, number]> = [
      ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
      ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.88.99.0", 24],
      ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
      ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
    ];
    return !blocked.some(([network, bits]) => inV4(address, network, bits));
  }
  if (family === 6) {
    const groups = ipv6Groups(address);
    if (!groups) return false;
    const globalUnicast = groups[0] >= 0x2000 && groups[0] <= 0x3fff; // 2000::/3
    const specialPurpose = groups[0] === 0x2001 && groups[1] <= 0x01ff;
    const documentation = groups[0] === 0x2001 && groups[1] === 0x0db8;
    const sixToFour = groups[0] === 0x2002;
    const ipv6Documentation = groups[0] === 0x3fff && groups[1] <= 0x0fff;
    return globalUnicast && !specialPurpose && !documentation && !sixToFour && !ipv6Documentation;
  }
  return false;
}

export function validatePublicUrl(input: string): URL {
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("URL inválido."); }
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") {
    throw new Error("Só são permitidos endereços HTTPS públicos, sem credenciais nem portas alternativas.");
  }
  if (!url.hostname || url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local")) {
    throw new Error("Destino local não permitido.");
  }
  if (isIP(url.hostname)) throw new Error("Endereços IP literais não são permitidos.");
  url.hash = "";
  return url;
}

async function resolvePublicHost(hostname: string): Promise<string> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some((record) => !isPublicIp(record.address))) {
    throw new Error("O domínio resolve para um endereço não público; pedido bloqueado.");
  }
  return records[0].address;
}

function requestPinned(url: URL, address: string): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = https.request({
      protocol: "https:",
      hostname: url.hostname,
      port: 443,
      path: url.pathname + url.search,
      method: "GET",
      servername: url.hostname,
      lookup: (_hostname, _options, callback) => callback(null, address, isIP(address)),
      headers: { "User-Agent": "ALEX-PublicReader/1.0", Accept: "text/html,text/plain;q=0.9", "Accept-Encoding": "identity" },
    }, (res) => {
      const chunks: Buffer[] = [];
      let total = 0;
      res.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_BYTES) {
          req.destroy(new Error("A página excede o limite de 1 MB."));
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        clearTimeout(deadline);
        resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) });
      });
      res.on("error", (error) => {
        clearTimeout(deadline);
        reject(error);
      });
    });
    // Socket inactivity timeout plus an absolute deadline: a peer must not keep this request alive by dripping bytes.
    const deadline = setTimeout(() => req.destroy(new Error("Tempo limite total de navegação excedido.")), REQUEST_TIMEOUT_MS);
    req.setTimeout(REQUEST_TIMEOUT_MS, () => req.destroy(new Error("Tempo limite de navegação excedido.")));
    req.on("error", (error) => {
      clearTimeout(deadline);
      reject(error);
    });
    req.end();
  });
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
}

export function extractReadableText(html: string): string {
  return decodeEntities(html
    .replace(/<(script|style|noscript|svg|canvas|iframe|form|nav|footer|header)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--([\s\S]*?)-->/g, " ")
    .replace(/<(br|\/p|\/div|\/article|\/section|\/h[1-6]|\/li|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\t\r ]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .replace(/\n{3,}/g, "\n\n"))
    .trim().slice(0, 20_000);
}

/** Fetches only public HTTPS pages. Each redirect is revalidated and DNS-pinned. */
export async function readPublicPage(input: string): Promise<{ url: string; title: string; text: string }> {
  let url = validatePublicUrl(input);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const address = await resolvePublicHost(url.hostname);
    const response = await requestPinned(url, address);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.location;
      if (!location || redirects === MAX_REDIRECTS) throw new Error("Redirecionamento não permitido ou limite excedido.");
      url = validatePublicUrl(new URL(location, url).toString());
      continue;
    }
    if (response.status < 200 || response.status >= 300) throw new Error("O site respondeu com o estado HTTP " + response.status + ".");
    const contentType = String(response.headers["content-type"] || "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.includes("text/plain")) {
      throw new Error("Só é possível ler páginas HTML ou texto.");
    }
    const source = response.body.toString("utf8");
    const title = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim().slice(0, 200) || url.hostname;
    const text = contentType.includes("text/html") ? extractReadableText(source) : source.slice(0, 20_000);
    return { url: url.toString(), title: decodeEntities(title), text };
  }
  throw new Error("Não foi possível ler a página.");
}
