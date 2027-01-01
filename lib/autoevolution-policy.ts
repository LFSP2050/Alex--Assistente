export type EvolutionAction = "inspect" | "propose" | "edit_isolated_branch" | "run_tests" | "deploy_preview" | "deploy_production" | "change_secret" | "change_permissions" | "spend_money" | "publish_external" | "delete_user_data";
export type EvolutionDecision = { allowed: boolean; requiresOwnerApproval: boolean; reason: string };
export type EvolutionContext = { authenticatedOwner: boolean; isolatedBranch: boolean; testsPassed: boolean; securityReviewPassed: boolean; previewSmokeTestsPassed: boolean; explicitApproval: boolean; budgetLimitCents: number; estimatedCostCents: number };
const ACTIONS: ReadonlySet<string> = new Set(["inspect", "propose", "edit_isolated_branch", "run_tests", "deploy_preview", "deploy_production", "change_secret", "change_permissions", "spend_money", "publish_external", "delete_user_data"]);
const NEVER_AUTONOMOUS: ReadonlySet<string> = new Set(["deploy_production", "change_secret", "change_permissions", "spend_money", "publish_external", "delete_user_data"]);
const DENY = (reason: string): EvolutionDecision => ({ allowed: false, requiresOwnerApproval: true, reason });
/** Deterministic guardrail only: never edits code or executes actions. Runtime inputs fail closed. */
export function evaluateEvolutionAction(action: EvolutionAction | string, context: EvolutionContext): EvolutionDecision {
  if (typeof action !== "string" || !ACTIONS.has(action)) return DENY("Unknown action; blocked by default.");
  if (!context || typeof context !== "object" || context.authenticatedOwner !== true) return DENY("Owner authentication is required.");
  if (typeof context.isolatedBranch !== "boolean" || typeof context.testsPassed !== "boolean" || typeof context.securityReviewPassed !== "boolean" || typeof context.previewSmokeTestsPassed !== "boolean" || typeof context.explicitApproval !== "boolean") return DENY("Required safety flags are missing or invalid.");
  if (!Number.isSafeInteger(context.budgetLimitCents) || context.budgetLimitCents < 0 || !Number.isSafeInteger(context.estimatedCostCents) || context.estimatedCostCents < 0) return DENY("Cost estimates must be valid non-negative integer cents.");
  if (context.estimatedCostCents > context.budgetLimitCents) return DENY("The estimated cost exceeds the configured budget.");
  if (NEVER_AUTONOMOUS.has(action)) return DENY("This action is never executed by the autonomous path; use its dedicated protected workflow.");
  if (action === "edit_isolated_branch" && !context.isolatedBranch) return DENY("Code changes are allowed only on an isolated branch.");
  if (action === "deploy_preview" && (!context.isolatedBranch || !context.testsPassed || !context.securityReviewPassed)) return DENY("Preview requires an isolated branch, passing tests and security review.");
  if (action === "deploy_preview" && !context.previewSmokeTestsPassed) return DENY("Preview smoke tests must pass before release.");
  return { allowed: true, requiresOwnerApproval: false, reason: "This reversible development action is permitted within the authenticated owner budget." };
}
