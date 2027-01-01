export type PublicAppUrlEnvironment = {
  d1Enabled: boolean;
  alexAppUrl?: string;
  vercelEnv?: string;
  vercelBranchUrl?: string;
};

function parseHttpsOrigin(value: string) {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("ALEX_APP_URL não é um URL válido.");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("ALEX_APP_URL tem de ser uma origem HTTPS válida.");
  }
  return parsed.origin;
}

/** Resolve the public OAuth origin for Cloudflare or Vercel without build-time URLs. */
export function resolvePublicAppBaseUrl(environment: PublicAppUrlEnvironment) {
  if (environment.d1Enabled) {
    const raw = (environment.alexAppUrl || "").trim();
    if (!raw) throw new Error("ALEX_APP_URL não está configurado no runtime Cloudflare.");
    return parseHttpsOrigin(raw);
  }

  if (environment.vercelEnv === "production") {
    return "https://alex-assistente.vercel.app";
  }

  if (environment.vercelEnv === "preview") {
    const host = (environment.vercelBranchUrl || "").trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.vercel\.app$/.test(host)) {
      throw new Error("O domínio estável da branch Preview do ALEX não está disponível.");
    }
    return "https://" + host;
  }

  throw new Error("É necessário um domínio HTTPS publicado do ALEX.");
}
