import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import type { D1Database } from "./d1-private-store.ts";
import { createD1DevelopmentTaskStore } from "./development-task-store.ts";
import { createCloudflareDevelopmentModel } from "./development-agent-cloudflare.ts";
import { runDevelopmentAgent } from "./development-agent.ts";
import { createDevelopmentRepoTools } from "./development-agent-tools.ts";
import {
  createEvolutionPullRequest,
  getEvolutionPullRequestValidation,
  listEvolutionFiles,
  readEvolutionFile,
  verifyGitHubAppRuntime,
  type GitHubAppRuntimeConfig,
} from "./github-app-evolution.ts";

export type AlexDevelopmentWorkflowParams = {
  taskId: string;
  ownerKey: string;
  approvedCallId?: string;
};

type Env = {
  ALEX_DB: D1Database;
  AI: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
  AUTH_SECRET: string;
  ALEX_GITHUB_APP_ID: string;
  ALEX_GITHUB_APP_INSTALLATION_ID: string;
  ALEX_GITHUB_APP_PRIVATE_KEY: string;
};

function validatePayload(value: unknown): value is AlexDevelopmentWorkflowParams {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (Object.keys(item).sort().join(",") === "ownerKey,taskId" || Object.keys(item).sort().join(",") === "approvedCallId,ownerKey,taskId") &&
    typeof item.taskId === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(item.taskId) &&
    typeof item.ownerKey === "string" && /^[a-f0-9]{64}$/.test(item.ownerKey) &&
    (item.approvedCallId === undefined || (typeof item.approvedCallId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(item.approvedCallId)));
}

/**
 * Durable executor. Every external model/tool call is an individual Workflow
 * checkpoint; D1 remains the encrypted source of truth for task state.
 */
export class AlexDevelopmentWorkflow extends WorkflowEntrypoint<Env, AlexDevelopmentWorkflowParams> {
  async run(event: WorkflowEvent<AlexDevelopmentWorkflowParams>, step: WorkflowStep) {
    const payload: unknown = event.payload;
    if (!validatePayload(payload)) throw new Error("Invalid ALEX development workflow payload.");
    if (!this.env.ALEX_DB || !this.env.AI || !this.env.AUTH_SECRET || this.env.AUTH_SECRET.length < 32) {
      throw new Error("ALEX development workflow bindings are incomplete.");
    }

    const config: GitHubAppRuntimeConfig = {
      ALEX_GITHUB_APP_ID: this.env.ALEX_GITHUB_APP_ID,
      ALEX_GITHUB_APP_INSTALLATION_ID: this.env.ALEX_GITHUB_APP_INSTALLATION_ID,
      ALEX_GITHUB_APP_PRIVATE_KEY: this.env.ALEX_GITHUB_APP_PRIVATE_KEY,
    };
    const model = createCloudflareDevelopmentModel({
      binding: this.env.AI,
      model: "@cf/zai-org/glm-4.7-flash",
    });
    const store = createD1DevelopmentTaskStore(this.env.ALEX_DB, this.env.AUTH_SECRET);
    const approvedState = payload.approvedCallId
      ? await store.load(payload.taskId, payload.ownerKey)
      : null;
    const pending = approvedState?.state.pendingApproval;
    if (payload.approvedCallId) {
      if (!approvedState || (approvedState.state.status !== "needs_approval" && approvedState.state.status !== "running") ||
          approvedState.state.approvedCallId !== payload.approvedCallId ||
          !pending || pending.callId !== payload.approvedCallId) {
        throw new Error("Persisted approval does not match the pending protected operation.");
      }
    }

    const tools = createDevelopmentRepoTools({
      readFile: readEvolutionFile,
      listFiles: listEvolutionFiles,
      getPullRequestValidation: getEvolutionPullRequestValidation,
      createPullRequest: createEvolutionPullRequest,
      verifyGitHubApp: verifyGitHubAppRuntime,
      config,
    });

    return runDevelopmentAgent({
      ownerId: payload.ownerKey,
      taskId: payload.taskId,
      prompt: "Retoma a tarefa persistida em D1.",
      model,
      tools,
      store,
      maxSteps: 8,
      ...(pending && payload.approvedCallId ? { approvedToolCall: { callId: pending.callId, tool: pending.tool, input: pending.input } } : {}),
      durableStep: {
        do: <T>(name: string, callback: () => Promise<T>) => step.do(name, callback),
      },
    });
  }
}
