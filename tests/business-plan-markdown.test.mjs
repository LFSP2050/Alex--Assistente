import test from "node:test";
import assert from "node:assert/strict";
import { parseBusinessPlanMarkdown } from "../lib/business-plan-markdown.ts";

test("parses headings, paragraphs, bold and italic", () => {
  const blocks = parseBusinessPlanMarkdown('### Conceito\n\n**Nome:** Organiza 30\n\nTexto *prático* e simples.');
  assert.deepEqual(blocks, [
    { type: "heading", level: 3, content: [{ type: "text", value: "Conceito" }] },
    { type: "paragraph", content: [{ type: "bold", value: "Nome:" }, { type: "text", value: " Organiza 30" }] },
    { type: "paragraph", content: [{ type: "text", value: "Texto " }, { type: "italic", value: "prático" }, { type: "text", value: " e simples." }] },
  ]);
});
test("groups unordered and ordered lists and joins wrapped paragraph lines", () => {
  const blocks = parseBusinessPlanMarkdown('Linha um\ncontinuação\n\n- Primeiro\n- **Segundo**\n\n1. Passo um\n2. Passo dois');
  assert.equal(blocks[0].type, "paragraph");
  assert.equal(blocks[0].content.map(x => x.value).join(""), "Linha um continuação");
  assert.deepEqual(blocks[1], { type: "list", ordered: false, items: [[{type:"text",value:"Primeiro"}],[{type:"bold",value:"Segundo"}]] });
  assert.deepEqual(blocks[2], { type: "list", ordered: true, items: [[{type:"text",value:"Passo um"}],[{type:"text",value:"Passo dois"}]] });
});
test("supports inline code and keeps HTML as inert text", () => {
  const blocks = parseBusinessPlanMarkdown('Usa `checklist` e <script>alert(1)</script>.');
  assert.deepEqual(blocks[0].content, [
    { type: "text", value: "Usa " }, { type: "code", value: "checklist" },
    { type: "text", value: " e <script>alert(1)</script>." },
  ]);
});
