import type { DevelopmentMessage, DevelopmentTaskState } from "./development-agent.ts";

const MAX_CONTEXT_MESSAGES = 20;
const MAX_CONTEXT_MESSAGE_CHARS = 4_000;
const MAX_CONTEXT_TOTAL_CHARS = 24_000;

/** Copies only bounded conversational text from a terminal task owned by this user. */
export function buildDevelopmentTaskContext(
  previous: DevelopmentTaskState,
  ownerId: string,
  mode: "development" | "assistant",
  prompt: string,
): DevelopmentMessage[] | null {
  if (!previous || previous.schemaVersion !== 1 ||
      previous.ownerId !== ownerId ||
      previous.workflowMode !== mode ||
      !["completed", "failed"].includes(previous.status) ||
      previous.pendingApproval || previous.approvedCallId ||
      typeof prompt !== "string" || !prompt.trim() || prompt.length > 8_000 ||
      !Array.isArray(previous.messages)) return null;

  const safe: DevelopmentMessage[] = [];
  let total = 0;
  for (const message of previous.messages) {
    if (!message || (message.role !== "user" && message.role !== "assistant") ||
        typeof message.content !== "string") continue;
    const content = message.content.slice(0, MAX_CONTEXT_MESSAGE_CHARS);
    if (!content.trim()) continue;
    if (total + content.length > MAX_CONTEXT_TOTAL_CHARS) break;
    safe.push({ role: message.role, content });
    total += content.length;
  }
  const bounded = safe.slice(-MAX_CONTEXT_MESSAGES);
  bounded.push({ role: "user", content: prompt.trim() });
  return bounded;
}
