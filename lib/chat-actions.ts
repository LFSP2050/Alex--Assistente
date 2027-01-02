import { isAllowedMetricoolMediaUrl, isMetricoolMediaCompatible, parseMetricoolLocalDateTime } from "./metricool.ts";

/** Isolated Cloudflare rollout: explicit Todoist chat writes require a one-use confirmation. */
export type TodoistChatDraft = {
  content: string;
  dueString?: string;
  priority?: "p1" | "p2" | "p3" | "p4";
};

/** Only parse an explicit, bounded Todoist task command; never infer a write from free-form chat. */
export function parseTodoistChatDraft(value: string): TodoistChatDraft | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const input = value.trim();

  // Natural-language form for an explicit, single Todoist task request.
  // Quoted title + numeric Todoist priority are required; "sem prazo" means
  // that no due date is sent. The confirmation UI remains the only write gate.
  const natural = input.match(
    /^cria(?:r)?\s+(?:uma\s+)?tarefa\s+no\s+todoist\s+com\s+o\s+t[ií]tulo\s+[«“"]([^»”"]{1,500})[»”"]\s*,?\s*(?:sem\s+prazo\s*,?\s*)?(?:e\s+)?com\s+prioridade\s+([1-4])(?:\s*[.!]?)(?:\s+apresenta\s+primeiro\s+a\s+proposta\s+e\s+aguarda\s+(?:a\s+)?minha\s+confirma[cç][aã]o\s+antes\s+de\s+criar\s*[.!]?)?$/i
  );
  if (natural) {
    const content = natural[1].trim();
    if (!content) return null;
    return { content, priority: ("p" + natural[2]) as TodoistChatDraft["priority"] };
  }

  // Compact command syntax remains supported for deliberate, labelled fields.
  const match = input.match(/^(?:adiciona|cria|regista)\s+(?:uma\s+)?tarefa(?:\s+no\s+todoist)?\s*:\s*(.+)$/i);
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


export type TodoistUpdateDraft = { originalContent: string; content: string; priority: "p1" | "p2" | "p3" | "p4" };

/** Parse an explicit Todoist task update with exact existing title, new title and priority. */
export function parseTodoistUpdateDraft(value: string): TodoistUpdateDraft | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const match = value.trim().match(/^edita(?:r)?\s+(?:a\s+)?tarefa\s+existente\s+[«“"]([^»”"]{1,500})[»”"]\s*\.?\s*altera\s+o\s+t[ií]tulo\s+para\s+[«“"]([^»”"]{1,500})[»”"]\s+e\s+a\s+prioridade\s+para\s+p([1-4])\s*\.?\s*(?:apresenta\s+(?:primeiro\s+)?a\s+proposta\s+e\s+aguarda\s+(?:a\s+)?minha\s+confirma[cç][aã]o(?:\s+antes\s+de\s+executar\s+a\s+altera[cç][aã]o)?\s*\.?\s*)?$/i);
  if (!match) return null;
  const originalContent = match[1].trim(), content = match[2].trim();
  if (!originalContent || !content) return null;
  return { originalContent, content, priority: ("p" + match[3]) as TodoistUpdateDraft["priority"] };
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

/** Convert a Lisbon wall-clock date/time to an ISO timestamp with an explicit offset. */
function lisbonWallTimeToIso(year: number, month: number, day: number, hour: number, minute: number): string | null {
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (utcGuess.getUTCFullYear() !== year || utcGuess.getUTCMonth() !== month - 1 ||
      utcGuess.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  const offsetName = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Lisbon", timeZoneName: "longOffset", hour: "2-digit",
  }).formatToParts(utcGuess).find(part => part.type === "timeZoneName")?.value || "";
  const offset = offsetName === "GMT" ? ["GMT", "+", "00", "00"] : offsetName.match(/^GMT([+-])(\\d{2}):(\\d{2})$/);
  if (!offset) return null;
  const sign = offset[1] === "-" ? "-" : "+";
  const date = String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  const time = String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
  return date + "T" + time + ":00" + sign + offset[2] + ":" + offset[3];
}

const portugueseMonths: Record<string, number> = {
  janeiro: 1, fevereiro: 2, março: 3, marco: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
};



/** Parse a fully specified Calendar write; natural language must name Lisbon/Portugal time. */
export function parseCalendarCreateDraft(value: string): CalendarCreateDraft | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const input = value.trim();

  const natural = input.match(
    /^(?:cria|adiciona|marca)\s+(?:um\s+)?evento\s+no\s+google\s+calendar\s+com\s+o\s+t[ií]tulo\s+[«“"]([^»”"]{1,200})[»”"]\s*,?\s*in[ií]cio\s+em\s+(\d{1,2})\s+de\s+([\p{L}]+)\s+de\s+(\d{4})\s+às\s+(\d{1,2}):(\d{2})\s+e\s+fim\s+às\s+(\d{1,2}):(\d{2})\s*,?\s*hora\s+de\s+portugal\s*\.?\s*(?:apresenta\s+primeiro\s+a\s+proposta\s+e\s+aguarda\s+a\s+minha\s+confirma[cç][aã]o\s+antes\s+de\s+criar\s*\.?\s*)?$/iu
  );
  if (natural) {
    const summary = natural[1].trim();
    const day = Number(natural[2]), month = portugueseMonths[natural[3].toLocaleLowerCase("pt-PT")];
    const year = Number(natural[4]), startHour = Number(natural[5]), startMinute = Number(natural[6]);
    const endHour = Number(natural[7]), endMinute = Number(natural[8]);
    if (!month || !summary) return null;
    const start = lisbonWallTimeToIso(year, month, day, startHour, startMinute);
    const end = lisbonWallTimeToIso(year, month, day, endHour, endMinute);
    if (!start || !end || Date.parse(end) <= Date.parse(start)) return null;
    return { summary, start, end };
  }

  const match = input.match(/^(?:cria|adiciona|marca)\s+(?:um\s+)?evento(?:\s+no\s+google\s+calendar)?\s*:\s*(.+)$/i);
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


export type CalendarUpdateDraft = { originalSummary: string; summary: string };
export type CalendarDeleteDraft = { summary: string };

/** Parse a deliberate Calendar event rename; exact existing title is required. */
export function parseCalendarUpdateDraft(value: string): CalendarUpdateDraft | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const match = value.trim().match(/^edita(?:r)?\s+(?:o\s+)?evento\s+[«“"]([^»”"]{1,200})[»”"]\s+no\s+google\s+calendar\s*\.\s*altera\s+o\s+t[ií]tulo\s+para\s+[«“"]([^»”"]{1,200})[»”"]\s*\.?(?:\s*apresenta\s+primeiro\s+a\s+proposta\s+e\s+aguarda\s+a\s+minha\s+confirma[cç][aã]o\s+antes\s+de\s+executar\s+a\s+altera[cç][aã]o\s*\.?)?$/i);
  if (!match) return null;
  const originalSummary = match[1].trim(), summary = match[2].trim();
  return originalSummary && summary ? { originalSummary, summary } : null;
}

/** Parse an explicit Calendar deletion; exact existing title is required. */
export function parseCalendarDeleteDraft(value: string): CalendarDeleteDraft | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const match = value.trim().match(/^(?:elimina|apaga|remove)\s+(?:o\s+)?evento\s+[«“"]([^»”"]{1,200})[»”"]\s+do\s+google\s+calendar\s*\.?(?:\s*apresenta\s+primeiro\s+a\s+proposta\s+e\s+aguarda\s+a\s+minha\s+confirma[cç][aã]o\s+antes\s+de\s+eliminar\s*\.?)?$/i);
  const summary = match?.[1]?.trim() || "";
  return summary ? { summary } : null;
}

export type MetricoolChatDraft = {
  text: string;
  dateTime: string;
  providers: Array<"facebook" | "instagram" | "tiktok" | "youtube" | "linkedin" | "twitter" | "threads" | "bluesky">;
  media: string[];
  brandId: string;
  youtubeTitle?: string;
  youtubeType?: "video" | "short";
  youtubeMadeForKids?: boolean;
};

/**
 * Parse a deliberately explicit Metricool scheduling command. Ambiguous prose,
 * unsupported networks, invalid Lisbon wall-clock times and incompatible media
 * stay in normal chat and never create a post.
 */
export function parseMetricoolPostDraft(value: string, now = Date.now()): MetricoolChatDraft | null {
  if (typeof value !== "string" || value.length > 8_000) return null;
  const match = value.trim().match(/^(?:agenda|agendar|prepara|cria)\s+(?:uma\s+)?(?:publica[cç][aã]o\s+)?(?:no\s+)?metricool\s*:\s*(.+)$/i);
  if (!match) return null;

  const parts = match[1].split(";").map(part => part.trim());
  const postText = parts.shift() || "";
  if (!postText || postText.length > 5_000) return null;

  const fields = new Map<string, string>();
  for (const part of parts) {
    const field = part.match(/^([^:]+):\s*(.+)$/);
    if (!field) return null;
    const key = field[1].trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (fields.has(key) || !field[2].trim()) return null;
    fields.set(key, field[2].trim());
  }

  const dateTime = fields.get("data") || fields.get("data/hora") || "";
  const timestamp = parseMetricoolLocalDateTime(dateTime);
  if (!Number.isFinite(timestamp) || timestamp <= now) return null;

  const allowed = new Set(["facebook", "instagram", "tiktok", "youtube", "linkedin", "twitter", "threads", "bluesky"]);
  const providers = (fields.get("redes") || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  if (providers.length < 1 || providers.length > 5 || new Set(providers).size !== providers.length ||
      !providers.every(provider => allowed.has(provider))) return null;

  const media = (fields.get("media") || "").split(",").map(value => value.trim()).filter(Boolean);
  const brandId = fields.get("marca") || "";
  const youtubeTitle = fields.get("titulo youtube") || "";
  const youtubeType = fields.get("tipo youtube") || "video";
  const audience = (fields.get("publico infantil") || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const youtubeMadeForKids = audience === "sim" || audience === "yes" || audience === "true"
    ? true
    : audience === "nao" || audience === "no" || audience === "false"
      ? false
      : undefined;
  const allowedFields = new Set(["data", "data/hora", "redes", "media", "marca", "titulo youtube", "tipo youtube", "publico infantil"]);
  if ([...fields.keys()].some(key => !allowedFields.has(key)) ||
      !/^\d+$/.test(brandId) || !fields.has("marca") || media.length > 10 ||
      !media.every(url => isAllowedMetricoolMediaUrl(url) && isMetricoolMediaCompatible(url, providers)) ||
      (providers.some(provider => ["instagram", "tiktok", "youtube"].includes(provider)) && media.length === 0)) return null;

  if (providers.includes("youtube")) {
    if (!youtubeTitle || youtubeTitle.length > 100 || youtubeMadeForKids === undefined ||
        !["video", "short"].includes(youtubeType) ||
        !media.some(url => /\.(mp4|mov)(\?|#|$)/i.test(url))) return null;
  } else if (youtubeTitle || fields.has("tipo youtube") || fields.has("publico infantil")) {
    return null;
  }
  if (providers.includes("bluesky") && postText.length > 300) return null;

  return {
    text: postText,
    dateTime,
    providers: providers as MetricoolChatDraft["providers"],
    media,
    brandId,
    ...(providers.includes("youtube") ? {
      youtubeTitle,
      youtubeType: youtubeType as "video" | "short",
      youtubeMadeForKids,
    } : {}),
  };
}
