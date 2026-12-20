export type BusinessPlanInline = { type: "text" | "bold" | "italic" | "code"; value: string };
export type BusinessPlanBlock =
  | { type: "heading"; level: 2 | 3 | 4; content: BusinessPlanInline[] }
  | { type: "paragraph"; content: BusinessPlanInline[] }
  | { type: "list"; ordered: boolean; items: BusinessPlanInline[][] };

export function parseBusinessPlanMarkdown(markdown: string): BusinessPlanBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: BusinessPlanBlock[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const inline = (source: string): BusinessPlanInline[] => {
    const tokens: BusinessPlanInline[] = [];
    const pattern = /\*\*(.+?)\*\*|__(.+?)__|\*(?!\*)(.+?)\*|_(.+?)_|\x60([^\x60]+)\x60/g;
    let last = 0;
    for (const match of source.matchAll(pattern)) {
      const index = match.index ?? 0;
      if (index > last) tokens.push({ type: "text", value: source.slice(last, index) });
      if (match[1] || match[2]) tokens.push({ type: "bold", value: match[1] || match[2] });
      else if (match[3] || match[4]) tokens.push({ type: "italic", value: match[3] || match[4] });
      else if (match[5]) tokens.push({ type: "code", value: match[5] });
      last = index + match[0].length;
    }
    if (last < source.length) tokens.push({ type: "text", value: source.slice(last) });
    return tokens;
  };
  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ type: "paragraph", content: inline(paragraph.join(" ").trim()) });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) { blocks.push({ type: "list", ordered: list.ordered, items: list.items.map(inline) }); list = null; }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushParagraph(); flushList(); continue; }
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph(); flushList();
      const level = Math.min(4, Math.max(2, heading[1].length)) as 2 | 3 | 4;
      blocks.push({ type: "heading", level, content: inline(heading[2].replace(/\s+#+$/, "")) });
      continue;
    }
    const unordered = /^(?:[-+*])\s+(.+)$/.exec(line);
    const ordered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (unordered || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (list && list.ordered !== isOrdered) flushList();
      if (!list) list = { ordered: isOrdered, items: [] };
      list.items.push((unordered || ordered)![1]);
      continue;
    }
    flushList(); paragraph.push(line);
  }
  flushParagraph(); flushList();
  return blocks;
}
