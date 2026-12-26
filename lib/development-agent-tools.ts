import type { DevelopmentTool } from "./development-agent.ts";
import type { GitHubAppRuntimeConfig } from "./github-app-evolution.ts";
import { validateEvolutionPatch, type PatchFile } from "./autoevolution-executor.ts";

const BRANCH = "cloudflare/metricool-port";
const WRITE_BASE = BRANCH;
const ALLOWED_ROOTS = new Set(["app", "lib", "tests", "docs", "migrations"]);

function validateRepoPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 240 ||
      value.startsWith("/") || value.includes("\\") || value.includes("..") ||
      value.includes("%") || value.includes(":") || value.includes("\0")) return false;
  const parts = value.split("/");
  return parts.length >= 2 && ALLOWED_ROOTS.has(parts[0]) &&
    parts.every(part => /^[A-Za-z0-9._-]+$/.test(part)) &&
    !parts.some(part => part.startsWith(".") || part.toLowerCase().includes("secret") || part.toLowerCase().includes("credential"));
}


export type DevelopmentRepoToolDependencies = {
  readFile(path: string, branch: string, config?: GitHubAppRuntimeConfig): Promise<unknown>;
  listFiles(branch: string, config?: GitHubAppRuntimeConfig): Promise<unknown>;
  getPullRequestValidation(branch: string, baseBranch: string, config?: GitHubAppRuntimeConfig): Promise<unknown>;
  createPullRequest(jobId: string, branch: string, patch: PatchFile[], baseBranch: string, config?: GitHubAppRuntimeConfig): Promise<{ number: number; url: string; headSha: string }>;
  verifyGitHubApp(config?: GitHubAppRuntimeConfig): Promise<{ authenticated: true; repository: string; appPermissions: Record<string, "read" | "write">; repositoryMetadataReadable: true; contentsReadable: boolean; pullRequestsReadable: boolean | null }>;
  config?: GitHubAppRuntimeConfig;
};

export function createDevelopmentRepoTools(deps: DevelopmentRepoToolDependencies): DevelopmentTool[] {

  return [
    {
      name: "github_app.verify_runtime",
      access: "read",
      description: "Verify the configured GitHub App from the live server runtime: issue an installation token and perform a read-only GET of the fixed ALEX repository. Returns only authentication status and repository permissions; never returns tokens or secrets.",
      inputSchema: { type: "object", additionalProperties: false, properties: {}, required: [] },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length) return { ok: false, reason: "This tool takes no arguments." };
        return { ok: true, value: {} };
      },
      async execute(_input, _context) {
        return deps.verifyGitHubApp(deps.config);
      }
    },
    {
      name: "repo.read_file",
      access: "read",
      description: "Read one text file from the fixed isolated ALEX development branch. Only app, lib, tests, docs and migrations paths are allowed.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { path: { type: "string", minLength: 1, maxLength: 240 } },
        required: ["path"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Expected an object." };
        const value = input as Record<string, unknown>;
        if (Object.keys(value).length !== 1 || !validateRepoPath(value.path)) return { ok: false, reason: "Path outside the permitted repository roots." };
        return { ok: true, value: { path: value.path } };
      },
      async execute(input, _context) {
        try { return await deps.readFile(String(input.path), BRANCH, deps.config); }
        catch (error) {
          if (error instanceof Error && error.message.includes("GitHub API 404:")) return { error: "File not found on the configured development branch." };
          throw error;
        }
      }
    },
    {
      name: "repo.list_files",
      access: "read",
      description: "List up to 100 tracked files in the fixed ALEX development branch, limited to app, lib, tests, docs and migrations.",
      inputSchema: { type: "object", additionalProperties: false, properties: {}, required: [] },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length) return { ok: false, reason: "This tool takes no arguments." };
        return { ok: true, value: {} };
      },
      async execute(_input, _context) {
        return deps.listFiles(BRANCH, deps.config);
      }
    },
    {
      name: "repo.read_pull_request_checks",
      access: "read",
      description: "Read check conclusions, GitHub Actions workflow runs, job statuses and individual step results for this task's own isolated Draft pull request. If Actions read permission is unavailable, report that limitation; never infer missing logs or tests.",
      inputSchema: { type: "object", additionalProperties: false, properties: {}, required: [] },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length) return { ok: false, reason: "This tool takes no arguments." };
        return { ok: true, value: {} };
      },
      async execute(_input, context) {
        const branch = "alex/evolution/" + context.taskId;
        return deps.getPullRequestValidation(branch, WRITE_BASE, deps.config);
      }
    },
    {
      name: "repo.create_draft_pull_request",
      access: "isolated_write",
      description: "Apply one bounded batch of source changes to a new isolated branch and open a Draft pull request against the current development-agent branch. Never merges or deploys.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          files: {
            type: "array", minItems: 1, maxItems: 20,
            items: {
              type: "object", additionalProperties: false,
              properties: {
                path: { type: "string", minLength: 1, maxLength: 180 },
                operation: { type: "string", enum: ["add", "update"] },
                content: { type: "string", maxLength: 65536 }
              },
              required: ["path", "operation", "content"]
            }
          }
        },
        required: ["files"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Expected a patch object." };
        const value = input as Record<string, unknown>;
        if (Object.keys(value).length !== 1 || !Array.isArray(value.files)) return { ok: false, reason: "Expected only a files array." };
        const files = value.files as PatchFile[];
        if (files.some(file => !file || typeof file !== "object" || Array.isArray(file) ||
            Object.keys(file).sort().join(",") !== "content,operation,path")) {
          return { ok: false, reason: "Each patch file must contain only path, operation and content." };
        }
        const validation = validateEvolutionPatch(files);
        if (!validation.valid) return { ok: false, reason: validation.reason };
        return { ok: true, value: { files } };
      },
      async execute(input, context) {
        if (!/^[A-Za-z0-9_-]{20,40}$/.test(context.taskId)) throw new Error("Task ID cannot be used as an isolated branch identity.");
        const branch = "alex/evolution/" + context.taskId;
        const pr = await deps.createPullRequest(context.taskId, branch, input.files as PatchFile[], WRITE_BASE, deps.config);
        return { pullRequest: pr.url, number: pr.number, branch, base: WRITE_BASE, draft: true, merged: false, deployed: false };
      }
    }
  ];

}
