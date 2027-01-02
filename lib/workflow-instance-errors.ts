/** Return true only when Cloudflare explicitly reports a missing Workflow instance. */
export function isWorkflowInstanceNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown };
  if (candidate.status === 404 || candidate.statusCode === 404 || candidate.code === 404) return true;
  if (typeof candidate.message !== "string") return false;
  return /(?:workflow\s+instance|instance|workflow).{0,80}(?:not found|does not exist)|(?:not found|does not exist).{0,80}(?:workflow\s+instance|instance|workflow)/i.test(candidate.message);
}
