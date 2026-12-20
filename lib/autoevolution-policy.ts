export type EvolutionAction = "inspect" | "propose" | "edit_isolated_branch" | "run_tests" | "deploy_preview" | "deploy_production" | "change_secret" | "change_permissions" | "spend_money" | "publish_external" | "delete_user_data";
export type EvolutionDecision = { allowed: boolean; requiresOwnerApproval: boolean; reason: string };
export type EvolutionContext = { authenticatedOwner: boolean; isolatedBranch: boolean; testsPassed: boolean; securityReviewPassed: boolean; previewSmokeTestsPassed: boolean; explicitApproval: boolean; budgetLimitCents: number; estimatedCostCents: number };
const NEVER_AUTONOMOUS: ReadonlySet<EvolutionAction> = new Set(["deploy_production", "change_secret", "change_permissions", "spend_money", "publish_external", "delete_user_data"]);
/** Deterministic guardrail only: never edits code or executes actions. Unknown/unsafe states fail closed. */
export function evaluateEvolutionAction(action: EvolutionAction, context: EvolutionContext): EvolutionDecision {
  if (!context.authenticatedOwner) return { allowed: false, requiresOwnerApproval: true, reason: "Owner authentication is required." };
  if (!Number.isSafeInteger(context.budgetLimitCents) || context.budgetLimitCents < 0 || !Number.isSafeInteger(context.estimatedCostCents) || context.estimatedCostCents < 0) return { allowed: false, requiresOwnerApproval: true, reason: "Cost estimates must be valid non-negative integer cents." };
  if (context.estimatedCostCents > context.budgetLimitCents) return { allowed: false, requiresOwnerApproval: true, reason: "The estimated cost exceeds the configured budget." };
  if (NEVER_AUTONOMOUS.has(action)) return { allowed: context.explicitApproval, requiresOwnerApproval: true, reason: context.explicitApproval ? "Explicit owner approval recorded; use the dedicated protected workflow." : "This action is blocked from autonomous execution and requires explicit owner approval." };
  if (action === "edit_isolated_branch" && !context.isolatedBranch) return { allowed: false, requiresOwnerApproval: true, reason: "Code changes are allowed only on an isolated branch." };
  if (action === "deploy_preview" && (!context.isolatedBranch || !context.testsPassed || !context.securityReviewPassed)) return { allowed: false, requiresOwnerApproval: true, reason: "Preview requires an isolated branch, passing tests and security review." };
  if (action === "deploy_preview" && !context.previewSmokeTestsPassed) return { allowed: false, requiresOwnerApproval: true, reason: "Preview smoke tests must pass before release." };
  return { allowed: true, requiresOwnerApproval: false, reason: "This reversible development action is permitted within the authenticated owner budget." };
}
