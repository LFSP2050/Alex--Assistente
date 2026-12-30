import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { consumeStoredActionProposal } from "@/lib/action-proposals";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SERVICES: Record<string, string[]> = {
  light: ["turn_on", "turn_off", "toggle"],
  switch: ["turn_on", "turn_off", "toggle"],
  cover: ["open_cover", "close_cover", "stop_cover"],
  climate: ["turn_off"],
  scene: ["turn_on"],
  script: ["turn_on"],
};

function homeAssistantBaseUrl(): URL | null {
  const raw = process.env.HOME_ASSISTANT_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".localhost") ||
        /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return null;
    return url;
  } catch { return null; }
}

function configured() {
  return Boolean(homeAssistantBaseUrl() && process.env.HOME_ASSISTANT_TOKEN?.trim());
}

async function haRequest(path: string, init?: RequestInit) {
  const base = homeAssistantBaseUrl();
  const token = process.env.HOME_ASSISTANT_TOKEN?.trim();
  if (!base || !token) throw new Error("Home Assistant não está configurado no Worker.");
  return fetch(new URL(path, base), {
    ...init,
    headers: { Authorization: "Bearer " + token, Accept: "application/json", ...(init?.headers || {}) },
    cache: "no-store",
    signal: init?.signal || AbortSignal.timeout(10_000),
  });
}

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "home-assistant-read", 20, 60_000);
  if (limited) return limited;
  const owner = await getGoogleSessionOrPersistent(request);
  if (!owner) return NextResponse.json({ connected: false, error: "Inicia sessão na conta proprietária do ALEX." }, { status: 401 });
  if (!configured()) return NextResponse.json({
    connected: false,
    configured: false,
    message: "Configura HOME_ASSISTANT_URL e HOME_ASSISTANT_TOKEN como secrets do Worker. Usa um endereço HTTPS público através de Home Assistant Cloud ou Cloudflare Tunnel.",
  }, { headers: { "Cache-Control": "no-store" } });
  try {
    const response = await haRequest("/api/states");
    if (!response.ok) return NextResponse.json({ connected: false, configured: true, error: "Home Assistant respondeu com HTTP " + response.status + "." }, { status: 502 });
    const data = await response.json();
    const entities = Array.isArray(data) ? data.slice(0, 250).map((item: any) => ({
      entityId: typeof item.entity_id === "string" ? item.entity_id : "",
      state: typeof item.state === "string" ? item.state : "unknown",
      name: typeof item.attributes?.friendly_name === "string" ? item.attributes.friendly_name : undefined,
    })).filter(item => item.entityId) : [];
    return NextResponse.json({ connected: true, configured: true, entities, count: entities.length }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ connected: false, configured: true, error: "Não foi possível contactar o Home Assistant. Verifica o túnel e a disponibilidade do servidor." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "home-assistant-write", 5, 60_000);
  if (limited) return limited;
  const owner = await getGoogleSessionOrPersistent(request);
  if (!owner) return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX." }, { status: 401 });
  if (!configured()) return NextResponse.json({ error: "Home Assistant não está configurado no Worker." }, { status: 503 });
  try {
    const body = await readBoundedJson(request, 8_192) as Record<string, unknown>;
    const domain = typeof body.domain === "string" ? body.domain : "";
    const service = typeof body.service === "string" ? body.service : "";
    const entityIds = Array.isArray(body.entityIds) ? body.entityIds : [];
    if (!Object.prototype.hasOwnProperty.call(SERVICES, domain) || !SERVICES[domain].includes(service) ||
        entityIds.length < 1 || entityIds.length > 20 ||
        entityIds.some(id => typeof id !== "string" || id.length > 200 || !id.startsWith(domain + "."))) {
      return NextResponse.json({ error: "Domínio, serviço ou entidades não permitidos." }, { status: 400 });
    }
    const payload = { domain, service, entityIds };
    const confirmed = await (await consumeStoredActionProposal(body.proposalId, "home.service", payload, body.confirmationToken, owner.sub)) && await consumeActionConfirmation(body.confirmationToken, "home.service", payload, owner.sub);
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Nenhum dispositivo foi alterado." }, { status: 403 });
    const response = await haRequest("/api/services/" + encodeURIComponent(domain) + "/" + encodeURIComponent(service), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entity_id: entityIds }),
    });
    if (!response.ok) return NextResponse.json({ error: "Home Assistant recusou o serviço (HTTP " + response.status + ")." }, { status: 502 });
    return NextResponse.json({ executed: true, domain, service, entityIds, confirmationRequired: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível executar o serviço Home Assistant. A ação não será repetida automaticamente." }, { status: 502 });
  }
}
