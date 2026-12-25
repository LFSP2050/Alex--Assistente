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
