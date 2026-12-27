import test from "node:test";
import assert from "node:assert/strict";
import { formatJarvisAgentLabel, parseJarvisMessage } from "../lib/jarvis-message-format.ts";

test("does not duplicate the ALEX prefix for durable workflow messages", () => {
  assert.equal(formatJarvisAgentLabel("ALEX · Desenvolvimento"), "ALEX · Desenvolvimento");
  assert.equal(formatJarvisAgentLabel("ALEX · Execução"), "ALEX · Execução");
  assert.equal(formatJarvisAgentLabel("Metricool · Confirmação"), "ALEX · Metricool · Confirmação");
  assert.equal(formatJarvisAgentLabel(undefined), "ALEX");
});

test("parses headings, emphasis, lists, horizontal rules and tables without trusting raw HTML", () => {
  const blocks = parseJarvisMessage([
    "## 📋 Resumo do Dia",
    "",
    "### 📅 Agenda",
    "- **Nenhum evento agendado** para hoje",
    "",
    "---",
    "",
    "### ✅ Tarefas",
    "| Prioridade | Tarefa | Data |",
    "|---|---|---|",
    "| 🔴 4 | Verificar alerta | Sem data |"
  ].join("\n"));
  assert.deepEqual(blocks.map(block => block.type), [
    "heading", "heading", "list", "divider", "heading", "table"
  ]);
  assert.equal(blocks[0].level, 2);
  assert.equal(blocks[2].items[0], "**Nenhum evento agendado** para hoje");
  assert.deepEqual(blocks[5].rows, [
    ["Prioridade", "Tarefa", "Data"],
    ["🔴 4", "Verificar alerta", "Sem data"]
  ]);
});

test("treats HTML and malformed table separators as plain text", () => {
  const blocks = parseJarvisMessage("<script>alert(1)</script>\n| only | one |\nnormal text");
  assert.equal(blocks.some(block => block.type === "html"), false);
  assert.equal(blocks[0].type, "paragraph");
  assert.ok(blocks[0].text.includes("<script>alert(1)</script>"));
});
