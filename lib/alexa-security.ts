import { createVerify, X509Certificate } from "node:crypto";
import { rootCertificates } from "node:tls";

const CERT_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CERT_BYTES = 64 * 1024;
const MAX_CERT_CHAIN_LENGTH = 6;
const MAX_TIMESTAMP_DELTA_MS = 150_000;

type CachedCertificate = { pem: string; expiresAt: number };
const certificateCache = new Map<string, CachedCertificate>();
let trustedRoots: X509Certificate[] | undefined;

export function normalizeAlexaCertificateUrl(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("URL de certificado inválido."); }
  if (
    url.protocol.toLowerCase() !== "https:" ||
    url.hostname.toLowerCase() !== "s3.amazonaws.com" ||
    (url.port && url.port !== "443") ||
    url.username || url.password || url.search || url.hash ||
    !url.pathname.startsWith("/echo.api/") || url.pathname.includes("//")
  ) throw new Error("Origem do certificado Alexa não autorizada.");
  return url.href;
}

export function isFreshAlexaTimestamp(timestamp: unknown, now = Date.now()): boolean {
  if (typeof timestamp !== "string" || !timestamp) return false;
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) && Math.abs(now - parsed) <= MAX_TIMESTAMP_DELTA_MS;
}

export function isExpectedAlexaSkill(envelope: any, skillId: string): boolean {
  return envelope?.session?.application?.applicationId === skillId ||
    envelope?.context?.System?.application?.applicationId === skillId;
}

async function loadCertificatePem(url: string): Promise<string> {
  const cached = certificateCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.pem;
  const response = await fetch(url, {
    method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok) throw new Error("Não foi possível obter o certificado Alexa.");
  if (Number(response.headers.get("content-length") || 0) > MAX_CERT_BYTES) {
    throw new Error("Certificado Alexa excede o tamanho permitido.");
  }
  const pem = await response.text();
  if (Buffer.byteLength(pem, "utf8") > MAX_CERT_BYTES) throw new Error("Certificado Alexa excede o tamanho permitido.");
  certificateCache.set(url, { pem, expiresAt: Date.now() + CERT_CACHE_TTL_MS });
  if (certificateCache.size > 20) {
    for (const [key, value] of certificateCache) if (value.expiresAt <= Date.now()) certificateCache.delete(key);
    while (certificateCache.size > 20) {
      const oldest = certificateCache.keys().next().value;
      if (!oldest) break;
      certificateCache.delete(oldest);
    }
  }
  return pem;
}

function roots(): X509Certificate[] {
  if (!trustedRoots) trustedRoots = rootCertificates.map((pem) => new X509Certificate(pem));
  return trustedRoots;
}

function certificateIsCurrent(certificate: X509Certificate, now: number): boolean {
  const from = Date.parse(certificate.validFrom), to = Date.parse(certificate.validTo);
  return Number.isFinite(from) && Number.isFinite(to) && now >= from && now <= to;
}

function issuedAndSignedBy(child: X509Certificate, issuer: X509Certificate): boolean {
  try { return child.checkIssued(issuer) && child.verify(issuer.publicKey); } catch { return false; }
}

function validateAlexaCertificateChain(pem: string): X509Certificate {
  const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
  if (blocks.length < 1 || blocks.length > MAX_CERT_CHAIN_LENGTH) throw new Error("Cadeia de certificados Alexa inválida.");
  const certificates = blocks.map((block) => new X509Certificate(block));
  const now = Date.now();
  if (certificates.some((certificate) => !certificateIsCurrent(certificate, now))) {
    throw new Error("Certificado Alexa fora do período de validade.");
  }
  const leaf = certificates[0];
  if (leaf.ca || !leaf.checkHost("echo-api.amazon.com")) throw new Error("Certificado não pertence ao serviço Alexa.");

  const intermediates = certificates.slice(1);
  let current = leaf;
  const visited = new Set<string>();
  for (let depth = 0; depth < MAX_CERT_CHAIN_LENGTH; depth += 1) {
    if (visited.has(current.fingerprint256)) throw new Error("Ciclo na cadeia de certificados Alexa.");
    visited.add(current.fingerprint256);
    if (roots().some((root) => issuedAndSignedBy(current, root))) return leaf;
    const issuer = intermediates.find((candidate) => candidate.ca && issuedAndSignedBy(current, candidate));
    if (!issuer) break;
    current = issuer;
  }
  throw new Error("A cadeia do certificado Alexa não termina numa autoridade de confiança.");
}

export function verifyAlexaBodySignature(rawBody: string, publicKey: import("node:crypto").KeyObject, signatureHeader: string): boolean {
  const verifier = createVerify("RSA-SHA256");
  verifier.update(rawBody, "utf8");
  verifier.end();
  return verifier.verify(publicKey, signatureHeader, "base64");
}

export async function verifyAlexaRequestSignature(
  rawBody: string, certificateUrlHeader: string | null, signatureHeader: string | null,
): Promise<void> {
  if (!certificateUrlHeader || !signatureHeader) throw new Error("Cabeçalhos de assinatura Alexa em falta.");
  const certificateUrl = normalizeAlexaCertificateUrl(certificateUrlHeader);
  const leaf = validateAlexaCertificateChain(await loadCertificatePem(certificateUrl));
  if (!verifyAlexaBodySignature(rawBody, leaf.publicKey, signatureHeader)) throw new Error("Assinatura do pedido Alexa inválida.");
}

export async function readAlexaRawBody(request: Request, maxBytes: number): Promise<string> {
  if (Number(request.headers.get("content-length") || 0) > maxBytes) throw new Error("Pedido Alexa demasiado grande.");
  if (!request.body) throw new Error("Corpo do pedido Alexa em falta.");
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel(); throw new Error("Pedido Alexa demasiado grande."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
