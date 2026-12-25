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


export type CalendarDeleteDraft = { summary: string };
export function parseCalendarDeleteDraft(value: string): CalendarDeleteDraft | null {
  if (typeof value !== "string" || value.length > 700) return null;
  const match = value.trim().match(/^(?:elimina|apaga|cancela)\s+(?:o\s+)?evento(?:\s+no\s+google\s+calendar)?\s*:\s*(.+)$/i);
  const summary = match?.[1]?.trim() || "";
  return summary && summary.length <= 200 ? { summary } : null;
}

export type CalendarUpdateDraft = { currentSummary: string; summary?: string; start?: string; end?: string };
export function parseCalendarUpdateDraft(value: string): CalendarUpdateDraft | null {
  if (typeof value !== "string" || value.length > 1_000) return null;
  const match = value.trim().match(/^(?:altera|edita|atualiza|reagenda)\s+(?:o\s+)?evento(?:\s+no\s+google\s+calendar)?\s*:\s*(.+)$/i);
  if (!match) return null;
  const parts = match[1].split(";").map(part => part.trim());
  if (parts.length < 2 || parts.length > 4) return null;
  const currentSummary = parts.shift() || "";
  if (!currentSummary || currentSummary.length > 200) return null;
  const result: CalendarUpdateDraft = { currentSummary };
  let start = "", end = "";
  for (const part of parts) {
    const title = part.match(/^(?:novo\s+)?t[ií]tulo\s*:\s*(.+)$/i);
    const startMatch = part.match(/^(?:novo\s+)?in[ií]cio\s*:\s*(.+)$/i);
    const endMatch = part.match(/^(?:novo\s+)?fim\s*:\s*(.+)$/i);
    if (title && !result.summary && title[1].trim().length <= 200) result.summary = title[1].trim();
    else if (startMatch && !start) start = startMatch[1].trim();
    else if (endMatch && !end) end = endMatch[1].trim();
    else return null;
  }
  if (!result.summary && (!start || !end)) return null;
  if (start || end) {
    const zonedIso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i;
    if (!start || !end || !zonedIso.test(start) || !zonedIso.test(end) ||
        !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) return null;
    result.start = start; result.end = end;
  }
  return result;
}
