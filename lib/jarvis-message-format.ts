export type JarvisMessageBlock =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[]; ordered: boolean }
  | { type: "divider" }
  | { type: "table"; rows: string[][] };

function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = tableCells(line);
  return cells.length > 1 && cells.every(cell => /^:?-{3,}:?$/.test(cell));
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index];
  return /^#{1,6}\s+/.test(line) || /^\s*([-*_])\1\1+\s*$/.test(line) ||
    /^\s*[-*+]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line) ||
    (line.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1]));
}

/** Parse a deliberately small, safe Markdown subset; raw HTML remains text. */
export function parseJarvisMessage(source: string): JarvisMessageBlock[] {
  const lines = String(source || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: JarvisMessageBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2].trim() });
      index++; continue;
    }
    if (/^\s*([-*_])\1\1+\s*$/.test(line)) {
      blocks.push({ type: "divider" }); index++; continue;
    }
    if (line.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const rows = [tableCells(line)];
      index += 2;
      while (index < lines.length && lines[index].trim() && lines[index].includes("|")) {
        rows.push(tableCells(lines[index])); index++;
      }
      blocks.push({ type: "table", rows }); continue;
    }
    const listMatch = line.match(/^\s*([-*+]|\d+[.)])\s+(.+)$/);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[1]);
      const items: string[] = [];
      while (index < lines.length) {
        const match = lines[index].match(/^\s*([-*+]|\d+[.)])\s+(.+)$/);
        if (!match || /^\d/.test(match[1]) !== ordered) break;
        items.push(match[2].trim()); index++;
      }
      blocks.push({ type: "list", items, ordered }); continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines, index)) {
      paragraph.push(lines[index].trim()); index++;
    }
    if (!paragraph.length) { paragraph.push(line); index++; }
    blocks.push({ type: "paragraph", text: paragraph.join(" ") });
  }
  return blocks;
}

export function formatJarvisAgentLabel(agent?: string): string {
  if (!agent) return "ALEX";
  return agent.startsWith("ALEX · ") ? agent : "ALEX · " + agent;
}
