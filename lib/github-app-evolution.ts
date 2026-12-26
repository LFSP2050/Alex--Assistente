import { createPrivateKey, createSign } from "node:crypto";
import type { PatchFile } from "./autoevolution-executor.ts";

const API = "https://api.github.com";
const REPOSITORY = "LFSP2050/Alex--Assistente";
const BASE = "cloudflare/metricool-port";

export type GitHubAppRuntimeConfig = {
  ALEX_GITHUB_APP_ID: string;
  ALEX_GITHUB_APP_INSTALLATION_ID: string;
  ALEX_GITHUB_APP_PRIVATE_KEY: string;
};

function b64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}
function required(name: keyof GitHubAppRuntimeConfig, config?: GitHubAppRuntimeConfig) {
  const value = (config ? config[name] : process.env[name])?.trim();
  if (!value) throw new Error("GitHub App configuration is incomplete: " + name);
  return value;
}
export function parseGitHubAppPrivateKey(value: string) {
  let pem = value.replace(/^\uFEFF/, "").trim();
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) {
    pem = pem.slice(1, -1).trim();
  }
  const slash = String.fromCharCode(92);
  pem = pem.replaceAll(slash + "r" + slash + "n", "\n").replaceAll(slash + "n", "\n").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  pem = pem.trim();

  // Accept a base64-encoded PEM as well as the normal PEM secret format.
  if (!pem.includes("-----BEGIN") && /^[A-Za-z0-9+/=\s]+$/.test(pem)) {
    try {
      const decoded = Buffer.from(pem.replace(/\s/g, ""), "base64").toString("utf8");
      if (decoded.includes("-----BEGIN") && decoded.includes("PRIVATE KEY-----")) pem = decoded.trim();
    } catch {
      // Keep the original value; createPrivateKey below returns a safe validation error.
    }
  }

  if (!/^-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+-----END (?:RSA )?PRIVATE KEY-----$/.test(pem)) {
    throw new Error("GitHub App private key is not valid PEM. Check that the complete .pem key, including BEGIN/END lines, is stored in the Cloudflare secret.");
  }
  try {
    return createPrivateKey(pem);
  } catch {
    throw new Error("GitHub App private key could not be parsed. Recheck the Cloudflare secret format; the key contents were not logged.");
  }
}
function appJwt(config?: GitHubAppRuntimeConfig) {
  const appId = required("ALEX_GITHUB_APP_ID", config);
  const privateKey = parseGitHubAppPrivateKey(required("ALEX_GITHUB_APP_PRIVATE_KEY", config));
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
    b64url(JSON.stringify({ iat: now - 30, exp: now + 540, iss: appId }));
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return unsigned + "." + signer.sign(privateKey).toString("base64url");
}

async function installationToken(config?: GitHubAppRuntimeConfig): Promise<{ token: string; permissions: Record<string, "read" | "write"> }> {
  const jwt = appJwt(config);
  const installationId = required("ALEX_GITHUB_APP_INSTALLATION_ID", config);
  const response = await fetch(API + "/app/installations/" + encodeURIComponent(installationId) + "/access_tokens", {
    method: "POST",
    headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + jwt, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ALEX-Autoevolution" },
    cache: "no-store",
  });
  const raw = await response.text();
  let data: { token?: string; expires_at?: string; permissions?: Record<string, unknown>; message?: string } | null = null;
  try {
    data = raw ? JSON.parse(raw) as { token?: string; expires_at?: string; permissions?: Record<string, unknown>; message?: string } : null;
  } catch {
    const contentType = response.headers.get("content-type") || "unknown";
    const requestId = response.headers.get("x-github-request-id") || "unavailable";
    const preview = raw.replace(/\s+/g, " ").slice(0, 120);
    throw new Error(
      "GitHub App token endpoint returned non-JSON (HTTP " + response.status +
      ", content-type " + contentType + ", request " + requestId + "): " + preview
    );
  }
  if (!response.ok || typeof data?.token !== "string" || typeof data.expires_at !== "string") {
    const detail = typeof data?.message === "string" ? ": " + data.message.slice(0, 160) : "";
    throw new Error("GitHub App installation token could not be issued (HTTP " + response.status + ")" + detail);
  }
  const permissions: Record<string, "read" | "write"> = {};
  if (data.permissions && typeof data.permissions === "object" && !Array.isArray(data.permissions)) {
    for (const [name, level] of Object.entries(data.permissions)) {
      if (/^[a-z_]{1,64}$/.test(name) && (level === "read" || level === "write")) permissions[name] = level;
    }
  }
  return { token: data.token, permissions };
}


/**
 * Safe, read-only runtime diagnostic. It exercises the real App JWT -> installation
 * token -> repository API path without returning or logging any credential.
 */
export async function verifyGitHubAppRuntime(config?: GitHubAppRuntimeConfig): Promise<{
  authenticated: true;
  repository: string;
  repositoryReadable: true;
  appPermissions: Record<string, "read" | "write">;
  repositoryMetadataReadable: true;
  contentsReadable: boolean;
  pullRequestsReadable: boolean | null;
}> {
  const issued = await installationToken(config);
  const token = issued.token;
  const response = await fetch(API + "/repos/" + REPOSITORY, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "ALEX-Autoevolution",
    },
    cache: "no-store",
  });
  const raw = await response.text();
  let data: any = null;
  try { data = raw ? JSON.parse(raw) : null; }
  catch { throw new Error("GitHub repository verification returned invalid JSON (HTTP " + response.status + ")."); }
  if (!response.ok || data?.full_name !== REPOSITORY) {
    const message = typeof data?.message === "string" ? data.message.slice(0, 160) : "Repository verification failed.";
    throw new Error("GitHub repository verification failed (HTTP " + response.status + "): " + message);
  }
  const contentsLevel = issued.permissions.contents;
  const pullRequestsLevel = issued.permissions.pull_requests;
  let contentsReadable = false;
  if (contentsLevel === "read" || contentsLevel === "write") {
    const contentsResponse = await fetch(API + "/repos/" + REPOSITORY + "/contents?ref=" + encodeURIComponent(BASE), {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "ALEX-Autoevolution",
      },
      cache: "no-store",
    });
    contentsReadable = contentsResponse.ok;
    if (!contentsReadable) throw new Error("GitHub contents read check failed (HTTP " + contentsResponse.status + ").");
  }
  let pullRequestsReadable: boolean | null = null;
  if (pullRequestsLevel === "read" || pullRequestsLevel === "write") {
    const pullsResponse = await fetch(API + "/repos/" + REPOSITORY + "/pulls?per_page=1", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "ALEX-Autoevolution",
      },
      cache: "no-store",
    });
    pullRequestsReadable = pullsResponse.ok;
    if (!pullRequestsReadable) throw new Error("GitHub pull requests read check failed (HTTP " + pullsResponse.status + ").");
  }
  return {
    authenticated: true,
    repository: REPOSITORY,
    repositoryReadable: true,
    appPermissions: issued.permissions,
    repositoryMetadataReadable: true,
    contentsReadable,
    pullRequestsReadable,
  };
}

async function github(path: string, init: RequestInit = {}, config?: GitHubAppRuntimeConfig) {
  const issued = await installationToken(config);
  const token = issued.token;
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

async function findExistingPullRequest(branch: string, baseBranch = BASE, config?: GitHubAppRuntimeConfig): Promise<GitHubEvolutionPullRequest | null> {
  const query = "/repos/" + REPOSITORY + "/pulls?state=all&head=" +
    encodeURIComponent("LFSP2050:" + branch) + "&base=" + encodeURIComponent(baseBranch) + "&per_page=100";
  const prs = await github(query, {}, config);
  if (!Array.isArray(prs)) throw new Error("GitHub pull request lookup returned an invalid response.");
  const match = prs.find((pr: any) => pr?.head?.ref === branch && pr?.base?.ref === baseBranch && pr?.state === "open");
  if (!match) return null;
  if (!Number.isSafeInteger(match.number) || typeof match.html_url !== "string" ||
      typeof match.head?.sha !== "string" || !/^[a-f0-9]{40}$/.test(match.head.sha)) {
    throw new Error("Existing GitHub pull request metadata is invalid.");
  }
  return { number: match.number, url: match.html_url, headSha: match.head.sha };
}

async function getBranchRef(branch: string, config?: GitHubAppRuntimeConfig) {
  try {
    return await github("/repos/" + REPOSITORY + "/git/ref/heads%2F" + encodeURIComponent(branch), {}, config);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("GitHub API 404:")) return null;
    throw error;
  }
}

export type GitHubEvolutionPullRequest = { number: number; url: string; headSha: string };
export async function readEvolutionFile(path: string, branch = BASE, config?: GitHubAppRuntimeConfig) {
  if (!/^[A-Za-z0-9._/-]{1,240}$/.test(path) || path.includes("..") || path.startsWith("/") || path.endsWith("/")) {
    throw new Error("Repository file path is invalid.");
  }
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const file = await github("/repos/" + REPOSITORY + "/contents/" + encoded + "?ref=" + encodeURIComponent(branch), {}, config);
  if (file?.type !== "file" || file?.encoding !== "base64" || typeof file.content !== "string" ||
      typeof file.size !== "number" || file.size > 48_000) {
    throw new Error("GitHub file is not a supported text file or exceeds the 48 KB limit.");
  }
  const decoded = Buffer.from(file.content.replace(/\\s/g, ""), "base64").toString("utf8");
  return { path: file.path, branch, content: decoded };
}

export async function listEvolutionFiles(branch = BASE, config?: GitHubAppRuntimeConfig) {
  const tree = await github("/repos/" + REPOSITORY + "/git/trees/" + encodeURIComponent(branch) + "?recursive=1", {}, config);
  const files = (Array.isArray(tree?.tree) ? tree.tree : [])
    .filter((item: any) => item?.type === "blob" && typeof item.path === "string")
    .filter((item: any) => {
      const parts = item.path.split("/");
      return parts.length >= 2 && ["app", "lib", "tests", "docs", "migrations"].includes(parts[0]) &&
        parts.every((part: string) => /^[A-Za-z0-9._-]+$/.test(part)) &&
        !parts.some((part: string) => part.startsWith(".") || /secret|credential/i.test(part));
    })
    .slice(0, 100)
    .map((item: any) => item.path);
  return { branch, files, truncated: Boolean(tree?.truncated) || files.length === 100 };
}


/**
 * Idempotently resumes a job after a Worker interruption. Reuses its unique
 * branch, skips files already committed with the exact requested content,
 * and recovers an already-created PR before attempting another one.
 */
export async function createEvolutionPullRequest(jobId: string, branch: string, patch: PatchFile[], baseBranch = BASE, config?: GitHubAppRuntimeConfig): Promise<GitHubEvolutionPullRequest> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(jobId) || branch !== "alex/evolution/" + jobId ||
      typeof baseBranch !== "string" || !/^[A-Za-z0-9._/-]{1,100}$/.test(baseBranch) ||
      baseBranch.includes("..") || baseBranch.startsWith("/") || baseBranch.endsWith("/")) {
    throw new Error("Evolution branch identity is invalid.");
  }

  // Keep applying corrected patches to the same deterministic branch after a
  // Draft PR exists; otherwise the agent could never iterate on its own fixes.
  const baseRef = await github("/repos/" + REPOSITORY + "/git/ref/heads%2F" + encodeURIComponent(baseBranch), {}, config);
  const baseSha = baseRef?.object?.sha;
  if (typeof baseSha !== "string" || !/^[a-f0-9]{40}$/.test(baseSha)) {
    throw new Error("ALEX base branch could not be verified.");
  }

  let branchRef = await getBranchRef(branch, config);
  if (!branchRef) {
    try {
      await github("/repos/" + REPOSITORY + "/git/refs", {
        method: "POST",
        body: JSON.stringify({ ref: "refs/heads/" + branch, sha: baseSha }),
      }, config);
    } catch (error) {
      // A concurrent retry may have created the same deterministic branch.
      branchRef = await getBranchRef(branch, config);
      if (!branchRef) throw error;
    }
  }

  for (const file of patch) {
    const path = file.path.split("/").map(encodeURIComponent).join("/");
    let existing: any = null;
    try {
      existing = await github("/repos/" + REPOSITORY + "/contents/" + path + "?ref=" + encodeURIComponent(branch), {}, config);
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith("GitHub API 404:")) throw error;
    }

    if (existing) {
      if (typeof existing.sha !== "string" || typeof existing.content !== "string") {
        throw new Error("Existing branch file metadata is invalid.");
      }
      const currentContent = Buffer.from(existing.content.replace(/\s/g, ""), "base64").toString("utf8");
      if (currentContent === file.content) continue;
      if (file.operation === "add") {
        throw new Error("Patch add operation conflicts with different content already on its isolated branch.");
      }
    } else if (file.operation === "update") {
      throw new Error("Patch update operation targets a missing file on its isolated branch.");
    }

    await github("/repos/" + REPOSITORY + "/contents/" + path, {
      method: "PUT",
      body: JSON.stringify({
        message: "ALEX isolated evolution: " + jobId,
        content: Buffer.from(file.content, "utf8").toString("base64"),
        branch,
        ...(existing?.sha ? { sha: existing.sha } : {}),
      }),
    }, config);
  }

  // A retry after GitHub accepted the PR but before D1 persisted it must reuse it.
  const recoveredPr = await findExistingPullRequest(branch, baseBranch, config);
  if (recoveredPr) return recoveredPr;

  try {
    const pr = await github("/repos/" + REPOSITORY + "/pulls", {
      method: "POST",
      body: JSON.stringify({
        title: "ALEX: proposta de evolução " + jobId.slice(0, 8),
        head: branch,
        base: baseBranch,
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
    }, config);
    if (!Number.isSafeInteger(pr?.number) || typeof pr?.html_url !== "string" ||
        typeof pr?.head?.sha !== "string" || !/^[a-f0-9]{40}$/.test(pr.head.sha)) {
      throw new Error("GitHub did not return a valid pull request.");
    }
    return { number: pr.number, url: pr.html_url, headSha: pr.head.sha };
  } catch (error) {
    const recovered = await findExistingPullRequest(branch, baseBranch, config);
    if (recovered) return recovered;
    throw error;
  }
}

export function evaluateEvolutionCheckRuns(checks: Array<{ name?: string; status?: string; conclusion?: string; check_suite?: { id?: number } }> | null | undefined) {
  const runs = Array.isArray(checks) ? checks : [];
  if (!runs.length) return { state: "pending" as const, total: 0 };
  const suiteIds = runs.map((check) => check.check_suite?.id);
  if (suiteIds.some((id) => typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0)) {
    return { state: "pending" as const, total: runs.length };
  }
  // The Cloudflare validation workflow is the required gate for source patches.
  // D1/private-store and other checks are additionally enforced whenever GitHub
  // reports them, but are not mandatory when their path filters do not match.
  if (!runs.some((check) => check.name === "validate")) {
    return { state: "pending" as const, total: runs.length };
  }
  if (runs.some((check) => check.status !== "completed")) {
    return { state: "pending" as const, total: runs.length };
  }
  // Skipped/neutral/cancelled/timed_out/action_required are never approvals.
  if (runs.some((check) => check.conclusion !== "success")) {
    return { state: "failed" as const, total: runs.length };
  }
  return { state: "success" as const, total: runs.length };
}

export async function getEvolutionPullRequestChecks(headSha: string, config?: GitHubAppRuntimeConfig) {
  if (!/^[a-f0-9]{40}$/.test(headSha)) throw new Error("Pull request head SHA is invalid.");
  const data = await github("/repos/" + REPOSITORY + "/commits/" + headSha + "/check-runs?filter=latest&per_page=100", {}, config);
  return evaluateEvolutionCheckRuns(Array.isArray(data?.check_runs) ? data.check_runs : []);
}

export async function getEvolutionPullRequestValidation(branch: string, baseBranch = BASE, config?: GitHubAppRuntimeConfig) {
  if (!/^alex\/evolution\/[A-Za-z0-9_-]{20,40}$/.test(branch)) {
    throw new Error("Evolution branch identity is invalid.");
  }
  const pullRequest = await findExistingPullRequest(branch, baseBranch, config);
  if (!pullRequest) return { state: "not_found" as const, pullRequest: null, checks: [] as Array<Record<string, unknown>> };

  const data = await github("/repos/" + REPOSITORY + "/commits/" + pullRequest.headSha + "/check-runs?filter=latest&per_page=100", {}, config);
  const rawChecks = Array.isArray(data?.check_runs) ? data.check_runs.slice(0, 30) : [];
  const state = evaluateEvolutionCheckRuns(rawChecks);
  const checks = await Promise.all(rawChecks.map(async (check: any) => {
    const item: Record<string, unknown> = {
      name: typeof check.name === "string" ? check.name.slice(0, 100) : "unknown",
      status: typeof check.status === "string" ? check.status : "unknown",
      conclusion: typeof check.conclusion === "string" ? check.conclusion : null,
      detailsUrl: typeof check.html_url === "string" ? check.html_url : null,
      summary: typeof check.output?.summary === "string" ? check.output.summary.slice(0, 3000) : null,
      title: typeof check.output?.title === "string" ? check.output.title.slice(0, 300) : null,
    };
    if (check.status === "completed" && check.conclusion !== "success" &&
        Number.isSafeInteger(check.id) && check.id > 0) {
      try {
        const annotations = await github("/repos/" + REPOSITORY + "/check-runs/" + check.id + "/annotations", {}, config);
        item.annotations = (Array.isArray(annotations) ? annotations : []).slice(0, 20).map((annotation: any) => ({
          path: typeof annotation.path === "string" ? annotation.path.slice(0, 240) : null,
          line: Number.isSafeInteger(annotation.start_line) ? annotation.start_line : null,
          message: typeof annotation.message === "string" ? annotation.message.slice(0, 1500) : null,
          level: typeof annotation.annotation_level === "string" ? annotation.annotation_level : null,
        }));
      } catch {
        item.annotations = [];
      }
    }
    return item;
  }));
  // Actions job summaries provide actionable failure context without exposing
  // raw runner logs or requiring the model to infer failures from a green check.
  let actions: { state: "available" | "permission_missing" | "not_found"; runs: Array<Record<string, unknown>> } = {
    state: "not_found", runs: []
  };
  try {
    const runData = await github("/repos/" + REPOSITORY + "/actions/runs?head_sha=" +
      encodeURIComponent(pullRequest.headSha) + "&per_page=10", {}, config);
    const matchingRuns = (Array.isArray(runData?.workflow_runs) ? runData.workflow_runs : [])
      .filter((run: any) => Array.isArray(run.pull_requests) &&
        run.pull_requests.some((item: any) => item?.number === pullRequest.number))
      .slice(0, 5);
    actions.runs = await Promise.all(matchingRuns.map(async (run: any) => {
      const summary: Record<string, unknown> = {
        id: Number.isSafeInteger(run.id) ? run.id : null,
        name: typeof run.name === "string" ? run.name.slice(0, 120) : null,
        event: typeof run.event === "string" ? run.event : null,
        status: typeof run.status === "string" ? run.status : "unknown",
        conclusion: typeof run.conclusion === "string" ? run.conclusion : null,
        headSha: typeof run.head_sha === "string" ? run.head_sha : null,
        url: typeof run.html_url === "string" ? run.html_url : null,
        jobs: [] as Array<Record<string, unknown>>,
      };
      if (!Number.isSafeInteger(run.id) || run.id <= 0) return summary;
      const jobData = await github("/repos/" + REPOSITORY + "/actions/runs/" + run.id + "/jobs?per_page=50", {}, config);
      summary.jobs = (Array.isArray(jobData?.jobs) ? jobData.jobs : []).slice(0, 20).map((job: any) => ({
        name: typeof job.name === "string" ? job.name.slice(0, 120) : "unknown",
        status: typeof job.status === "string" ? job.status : "unknown",
        conclusion: typeof job.conclusion === "string" ? job.conclusion : null,
        url: typeof job.html_url === "string" ? job.html_url : null,
        steps: (Array.isArray(job.steps) ? job.steps : []).slice(0, 40).map((step: any) => ({
          name: typeof step.name === "string" ? step.name.slice(0, 120) : "unknown",
          status: typeof step.status === "string" ? step.status : "unknown",
          conclusion: typeof step.conclusion === "string" ? step.conclusion : null,
        })),
      }));
      return summary;
    }));
    actions.state = "available";
  } catch (error) {
    actions.state = error instanceof Error && error.message.startsWith("GitHub API 403:")
      ? "permission_missing" : "not_found";
  }
  return {
    state: state.state,
    total: state.total,
    pullRequest: { number: pullRequest.number, url: pullRequest.url, headSha: pullRequest.headSha },
    checks,
    actions,
  };
}
