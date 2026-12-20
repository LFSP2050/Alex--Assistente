import { createHash, createSign } from "node:crypto";
import type { PatchFile } from "./autoevolution-executor.ts";

const API = "https://api.github.com";
const REPOSITORY = "LFSP2050/Alex--Assistente";
const BASE = "cloudflare/metricool-port";

function b64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}
function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("GitHub App configuration is incomplete: " + name);
  return value;
}
function appJwt() {
  const appId = required("ALEX_GITHUB_APP_ID");
  const pem = required("ALEX_GITHUB_APP_PRIVATE_KEY").replace(/\\n/g, "\n");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
    b64url(JSON.stringify({ iat: now - 30, exp: now + 540, iss: appId }));
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return unsigned + "." + signer.sign(pem).toString("base64url");
}

async function github(path: string, init: RequestInit = {}) {
  const token = await installationToken();
  const response = await fetch(API + path, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "ALEX-Autoevolution",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  const raw = await response.text();
  let data: any = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { throw new Error("GitHub API returned invalid JSON."); }
  if (!response.ok) {
    const message = typeof data?.message === "string" ? data.message : "GitHub API request failed.";
    throw new Error("GitHub API " + response.status + ": " + message.slice(0, 180));
  }
  return data;
}

let cachedToken: { value: string; expiresAt: number } | null = null;
async function installationToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const jwt = appJwt();
  const installationId = required("ALEX_GITHUB_APP_INSTALLATION_ID");
  const response = await fetch(API + "/app/installations/" + encodeURIComponent(installationId) + "/access_tokens", {
    method: "POST",
    headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + jwt, "X-GitHub-Api-Version": "2022-11-28" },
    cache: "no-store",
  });
  const data = await response.json() as { token?: string; expires_at?: string; message?: string };
  if (!response.ok || typeof data.token !== "string" || typeof data.expires_at !== "string") {
    throw new Error("GitHub App installation token could not be issued.");
  }
  cachedToken = { value: data.token, expiresAt: Date.parse(data.expires_at) };
  return data.token;
}

export type GitHubEvolutionPullRequest = { number: number; url: string; headSha: string };

export async function createEvolutionPullRequest(jobId: string, branch: string, patch: PatchFile[]): Promise<GitHubEvolutionPullRequest> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(jobId) || branch !== "alex/evolution/" + jobId) {
    throw new Error("Evolution branch identity is invalid.");
  }
  const baseRef = await github("/repos/" + REPOSITORY + "/git/ref/heads/" + BASE);
  const baseSha = baseRef?.object?.sha;
  if (typeof baseSha !== "string" || !/^[a-f0-9]{40}$/.test(baseSha)) throw new Error("ALEX base branch could not be verified.");

  await github("/repos/" + REPOSITORY + "/git/refs", {
    method: "POST",
    body: JSON.stringify({ ref: "refs/heads/" + branch, sha: baseSha }),
  });

  for (const file of patch) {
    const path = file.path.split("/").map(encodeURIComponent).join("/");
    let existingSha: string | undefined;
    try {
      const existing = await github("/repos/" + REPOSITORY + "/contents/" + path + "?ref=" + encodeURIComponent(branch));
      if (typeof existing?.sha === "string") existingSha = existing.sha;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith("GitHub API 404:")) throw error;
    }
    if (file.operation === "add" && existingSha) throw new Error("Patch add operation would overwrite an existing file.");
    if (file.operation === "update" && !existingSha) throw new Error("Patch update operation targets a missing file.");
    await github("/repos/" + REPOSITORY + "/contents/" + path, {
      method: "PUT",
      body: JSON.stringify({
        message: "ALEX isolated evolution: " + jobId,
        content: Buffer.from(file.content, "utf8").toString("base64"),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });
  }

  const pr = await github("/repos/" + REPOSITORY + "/pulls", {
    method: "POST",
    body: JSON.stringify({
      title: "ALEX: proposta de evolução " + jobId.slice(0, 8),
      head: branch,
      base: BASE,
      draft: true,
      body: [
        "## Alteração proposta pelo executor isolado do ALEX",
        "",
        "- Job: `" + jobId + "`",
        "- Branch: `" + branch + "`",
        "- Criada automaticamente por GitHub App com permissões limitadas.",
        "- PR Draft: requer revisão humana; nunca faz merge nem deployment.",
        "- CI deve validar a alteração antes de qualquer decisão.",
      ].join("\n"),
    }),
  });
  if (!Number.isSafeInteger(pr?.number) || typeof pr?.html_url !== "string" || typeof pr?.head?.sha !== "string") {
    throw new Error("GitHub did not return a valid pull request.");
  }
  return { number: pr.number, url: pr.html_url, headSha: pr.head.sha };
}

export async function getEvolutionPullRequestChecks(headSha: string) {
  if (!/^[a-f0-9]{40}$/.test(headSha)) throw new Error("Pull request head SHA is invalid.");
  const data = await github("/repos/" + REPOSITORY + "/commits/" + headSha + "/check-runs?filter=latest&per_page=100");
  const checks = Array.isArray(data?.check_runs) ? data.check_runs : [];
  if (!checks.length) return { state: "pending" as const, total: 0 };
  if (checks.some((check: any) => check.status !== "completed")) return { state: "pending" as const, total: checks.length };
  if (checks.some((check: any) => check.conclusion !== "success" && check.conclusion !== "skipped" && check.conclusion !== "neutral")) {
    return { state: "failed" as const, total: checks.length };
  }
  return { state: "success" as const, total: checks.length };
}
