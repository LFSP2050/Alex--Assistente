import { isAllowedMetricoolMediaUrl, isMetricoolMediaCompatible, parseMetricoolLocalDateTime } from "./metricool.ts";

/** Isolated Cloudflare rollout: explicit Todoist chat writes require a one-use confirmation. */
export type TodoistChatDraft = {
  content: string;
  dueString?: string;
  priority?: "p1" | "p2" | "p3" | "p4";
};

/** Only parse an explicit, bounded Todoist task command; never infer a write from free-form chat. */
export function parseTodoistChatDraft(value: string): TodoistChatDraft | null {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(?:adiciona|cria|regista)\s+(?:uma\s+)?tarefa(?:\s+no\s+todoist)?\s*:\s*(.+)$/i);
  if (!match) return null;
  const parts = match[1].split(";").map(part => part.trim());
  const content = parts.shift() || "";
  if (!content || content.length > 500) return null;
  let dueString = "";
  let priority: TodoistChatDraft["priority"];
  for (const part of parts) {
    const due = part.match(/^prazo\s*:\s*(.{1,200})$/i);
    const level = part.match(/^prioridade\s*:\s*(p[1-4])$/i);
    if (due && !dueString) dueString = due[1].trim();
    else if (level && !priority) priority = level[1].toLowerCase() as TodoistChatDraft["priority"];
    else return null;
  }
  return { content, ...(dueString ? { dueString } : {}), ...(priority ? { priority } : {}) };
}


export function parseTodoistCompleteDraft(value: string): { content: string } | null {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(?:conclui|termina|marca\s+como\s+conclu[ií]da)\s+(?:a\s+)?tarefa(?:\s+no\s+todoist)?\s*:\s*(.+)$/i);
  if (!match) return null;
  const content = match[1].trim();
  if (!content || content.length > 500) return null;
  return { content };
}


export type CalendarCreateDraft = { summary: string; start: string; end: string };

/** Parse only a fully specified calendar write with explicit timezone offsets. */
export function parseCalendarCreateDraft(value: string): CalendarCreateDraft | null {
  if (typeof value !== "string" || value.length > 1_000) return null;
  const match = value.trim().match(/^(?:cria|adiciona|marca)\s+(?:um\s+)?evento(?:\s+no\s+google\s+calendar)?\s*:\s*(.+)$/i);
  if (!match) return null;
  const parts = match[1].split(";").map(part => part.trim());
  if (parts.length !== 3) return null;
  const summary = parts[0];
  const startMatch = parts[1].match(/^(?:in[ií]cio|come[cç]a)\s*:\s*(.+)$/i);
  const endMatch = parts[2].match(/^(?:fim|termina)\s*:\s*(.+)$/i);
  if (!summary || summary.length > 200 || !startMatch || !endMatch) return null;
  const start = startMatch[1].trim();
  const end = endMatch[1].trim();
  const zonedIso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i;
  if (!zonedIso.test(start) || !zonedIso.test(end) || !Number.isFinite(Date.parse(start)) ||
      !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) return null;
  return { summary, start, end };
}


export type MetricoolChatDraft = {
  text: string;
  dateTime: string;
  providers: Array<"facebook" | "instagram" | "tiktok" | "linkedin" | "twitter" | "threads" | "bluesky">;
  media: string[];
  brandId: string;
};

/**
 * Parse a deliberately explicit Metricool scheduling command. Ambiguous prose,
 * unsupported networks, invalid Lisbon wall-clock times and incompatible media
 * stay in normal chat and never create a post.
 */
export function parseMetricoolPostDraft(value: string): MetricoolChatDraft | null {
  if (typeof value !== "string" || value.length > 8_000) return null;
  const normalized = value.trim().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
  const match = normalized.match(/^(?:agenda|agendar|agenda publicacao)\\s+(?:uma\\s+)?(?:publicacao\\s+)?(?:no\\s+)?metricool\\s*:\\s*(.+)$/i);
  if (!match) return null;

  const parts = match[1].split(";").map(part => part.trim());
  const postText = parts.shift() || "";
  if (!postText || postText.length > 5_000) return null;

  const fields = new Map<string, string>();
  for (const part of parts) {
    const field = part.match(/^(data|redes|media|marca)\\s*:\\s*(.*)$/i);
    if (!field) return null;
    const key = field[1].toLowerCase();
    if (fields.has(key) || !field[2].trim()) return null;
    fields.set(key, field[2].trim());
  }

  const dateTime = fields.get("data") || "";
  const timestamp = parseMetricoolLocalDateTime(dateTime);
  if (!Number.isFinite(timestamp) || timestamp <= Date.now()) return null;

  const allowed = new Set(["facebook", "instagram", "tiktok", "linkedin", "twitter", "threads", "bluesky"]);
  const providers = (fields.get("redes") || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  if (providers.length < 1 || providers.length > 5 || new Set(providers).size !== providers.length ||
      !providers.every(provider => allowed.has(provider))) return null;

  const media = (fields.get("media") || "").split(",").map(value => value.trim()).filter(Boolean);
  const brandId = fields.get("marca") || "8979655";
  if (!/^\\d+$/.test(brandId) || media.length > 10 ||
      !media.every(url => isAllowedMetricoolMediaUrl(url) && isMetricoolMediaCompatible(url, providers)) ||
      (providers.some(provider => provider === "instagram" || provider === "tiktok") && media.length === 0)) return null;

  return {
    text: postText,
    dateTime,
    providers: providers as MetricoolChatDraft["providers"],
    media,
    brandId,
  };
}
