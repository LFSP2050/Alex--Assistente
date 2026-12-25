import { isAllowedMetricoolMediaUrl, isMetricoolMediaCompatible, parseMetricoolLocalDateTime } from "@/lib/metricool";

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


export type MetricoolPostDraft = {
  text: string;
  dateTime: string;
  providers: string[];
  media: string[];
  brandId: string;
  youtubeTitle?: string;
  youtubeType?: "video" | "short";
  youtubeMadeForKids?: boolean;
};

/**
 * Parses one fully labelled Metricool scheduling command. It never infers
 * networks, dates, media, brand, or YouTube audience from surrounding prose.
 * The API still issues a one-use confirmation token before any publication.
 */
export function parseMetricoolPostDraft(value: string, now = Date.now()): MetricoolPostDraft | null {
  if (typeof value !== "string" || value.length > 8_000) return null;
  const match = value.trim().match(/^(?:agenda|prepara|cria)\s+(?:uma\s+)?publica[cç][aã]o\s+(?:no\s+)?metricool\s*:\s*(.+)$/i);
  if (!match) return null;
  const fields = match[1].split(";").map(part => part.trim());
  const postText = fields.shift() || "";
  if (!postText || postText.length > 5_000) return null;

  let dateTime = "";
  let providers: string[] = [];
  let media: string[] = [];
  let brandId = "8979655";
  let youtubeTitle = "";
  let youtubeType: "video" | "short" = "video";
  let youtubeMadeForKids: boolean | undefined;
  const seen = new Set<string>();
  for (const field of fields) {
    const pair = field.match(/^([^:]+):\s*(.+)$/);
    if (!pair) return null;
    const key = pair[1].trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const raw = pair[2].trim();
    if (seen.has(key)) return null;
    seen.add(key);
    if (key === "data" || key === "data/hora") dateTime = raw;
    else if (key === "redes") providers = raw.split(",").map(item => item.trim().toLowerCase());
    else if (key === "media") media = raw.split(",").map(item => item.trim());
    else if (key === "marca") brandId = raw;
    else if (key === "titulo youtube") youtubeTitle = raw;
    else if (key === "tipo youtube") {
      if (raw.toLowerCase() !== "video" && raw.toLowerCase() !== "short") return null;
      youtubeType = raw.toLowerCase() as "video" | "short";
    } else if (key === "publico infantil" || key === "público infantil") {
      if (/^(sim|yes|true)$/i.test(raw)) youtubeMadeForKids = true;
      else if (/^(nao|não|no|false)$/i.test(raw)) youtubeMadeForKids = false;
      else return null;
    } else return null;
  }

  const allowed = new Set(["facebook", "instagram", "tiktok", "youtube", "linkedin", "twitter", "threads", "bluesky"]);
  const timestamp = parseMetricoolLocalDateTime(dateTime);
  if (!Number.isFinite(timestamp) || timestamp <= now || !/^\d+$/.test(brandId) ||
      providers.length < 1 || providers.length > 5 ||
      !providers.every(network => allowed.has(network)) || new Set(providers).size !== providers.length ||
      media.length > 10 || !media.every(url => isAllowedMetricoolMediaUrl(url) && isMetricoolMediaCompatible(url, providers))) return null;
  if (providers.some(network => ["instagram", "tiktok", "youtube"].includes(network)) && media.length === 0) return null;
  if (providers.includes("youtube") &&
      (!youtubeTitle || youtubeTitle.length > 100 || youtubeMadeForKids === undefined ||
       !media.some(url => /\.(mp4|mov)(\?|#|$)/i.test(url)))) return null;
  if (!providers.includes("youtube") && (youtubeTitle || seen.has("tipo youtube") || seen.has("publico infantil"))) return null;
  if (providers.includes("bluesky") && postText.length > 300) return null;

  return {
    text: postText, dateTime, providers, media, brandId,
    ...(providers.includes("youtube") ? { youtubeTitle, youtubeType, youtubeMadeForKids } : {}),
  };
}
