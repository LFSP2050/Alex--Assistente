export type JarvisChatMessage = {
  role: "user" | "assistant";
  content: string;
  agent?: string;
};

const STORAGE_VERSION = 1;
const MAX_MESSAGES = 60;
const MAX_CONTENT_CHARS = 8_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/**
 * Restore only display-safe chat content. Confirmation bearer tokens and
 * executable action payloads are deliberately never read back from storage.
 */
export function restoreJarvisChatHistory(raw: string | null): JarvisChatMessage[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== STORAGE_VERSION || !Array.isArray(parsed.messages)) return [];
    return parsed.messages
      .filter((item): item is Record<string, unknown> =>
        isRecord(item) && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
      .slice(-MAX_MESSAGES)
      .map((item) => {
        let content = String(item.content).slice(0, MAX_CONTENT_CHARS);
        const pendingCalendar = isRecord(item.pendingCalendar) && item.pendingCalendar.status === "pending";
        const pendingTodoist = isRecord(item.pendingTodoist) && item.pendingTodoist.status === "pending";
        const pendingMetricool = isRecord(item.pendingMetricool) && item.pendingMetricool.status === "pending";
        if (pendingCalendar || pendingTodoist || pendingMetricool) {
          content += "\n\nA confirmação expirou ao atualizar a página. Se ainda pretendes executar esta ação, pede ao ALEX para a preparar novamente.";
        }
        return {
          role: item.role as "user" | "assistant",
          content,
          ...(typeof item.agent === "string" ? { agent: item.agent.slice(0, 100) } : {}),
        };
      });
  } catch {
    return [];
  }
}

/** Persist a bounded transcript without action tokens, payloads, or approval controls. */
export function serializeJarvisChatHistory(messages: Array<Record<string, unknown>>): string {
  const safeMessages = messages
    .filter((item) => isRecord(item) && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
    .slice(-MAX_MESSAGES)
    .map((item) => ({
      role: item.role,
      content: String(item.content).slice(0, MAX_CONTENT_CHARS),
      ...(typeof item.agent === "string" ? { agent: item.agent.slice(0, 100) } : {}),
      ...(isRecord(item.pendingCalendar) && item.pendingCalendar.status === "pending" ? { pendingCalendar: { status: "pending" } } : {}),
      ...(isRecord(item.pendingTodoist) && item.pendingTodoist.status === "pending" ? { pendingTodoist: { status: "pending" } } : {}),
      ...(isRecord(item.pendingMetricool) && item.pendingMetricool.status === "pending" ? { pendingMetricool: { status: "pending" } } : {}),
    }));
  return JSON.stringify({ version: STORAGE_VERSION, messages: safeMessages });
}
