/**
 * A completed Cloudflare Workflow can be observed just before the final D1
 * state becomes visible to a polling request. Do not convert that transient
 * mismatch into a user-visible failure. Only explicit failed terminal states
 * are authoritative failure signals.
 */
export function isFailedWorkflowStatus(status: string): boolean {
  return status === "errored" || status === "terminated";
}
