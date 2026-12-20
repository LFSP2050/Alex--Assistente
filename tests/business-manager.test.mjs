import test from "node:test";
import assert from "node:assert/strict";
import { validateBusinessIdea, validateProductDraft } from "../lib/business-manager-core.ts";

test("accepts and trims a valid product draft", () => {
  assert.deepEqual(validateProductDraft({ title: "  Guia digital  ", description: "  Um guia prático para organizar a casa.  " }), {
    title: "Guia digital",
    description: "Um guia prático para organizar a casa."
  });
});

test("rejects product drafts outside the documented bounds", () => {
  assert.throws(() => validateProductDraft({ title: "ab", description: "Descrição suficientemente longa." }), /título/);
  assert.throws(() => validateProductDraft({ title: "Produto válido", description: "curta" }), /descrição/);
  assert.throws(() => validateProductDraft({ title: "Produto válido", description: "x".repeat(2001) }), /descrição/);
});

test("accepts a bounded business idea and rejects missing or oversized input", () => {
  assert.equal(validateBusinessIdea("  Produto digital útil  "), "Produto digital útil");
  assert.throws(() => validateBusinessIdea("curto"), /ideia/);
  assert.throws(() => validateBusinessIdea("x".repeat(501)), /ideia/);
});


test("central Business Manager command is owner-bound and read-only", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../app/api/commands/route.ts", import.meta.url), "utf8");
  const page = await fs.readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const start = route.indexOf('if (plan.capability === "business.read")');
  const end = route.indexOf('if (plan.capability === "metricool.read")', start);
  assert.ok(start >= 0 && end > start);
  const handler = route.slice(start, end);
  assert.match(handler, /const google = googleSession;/);
  assert.match(handler, /const todoist = todoistSession;/);
  assert.match(handler, /google\?\.email \|\| todoist\?\.owner_email/);
  assert.match(handler, /readBusinessState\(owner\)/);
  assert.match(handler, /policy: "read_only"/);
  assert.doesNotMatch(handler, /saveBusinessState|callCloudflareAi|generate-plan|add-product-draft/);
  assert.match(handler, /executed: true/);
  assert.match(page, /"business.read"/);
  assert.match(page, /if\(data.business\)/);
});


test("central learning memory command is owner-scoped and read-only", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../app/api/commands/route.ts", import.meta.url), "utf8");
  const page = await fs.readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const memory = await fs.readFile(new URL("../lib/learning-memory.ts", import.meta.url), "utf8");
  const start = route.indexOf('if (plan.capability === "learning.read")');
  const end = route.indexOf('if (plan.capability === "business.read")', start);
  assert.ok(start >= 0 && end > start);
  const handler = route.slice(start, end);
  assert.match(handler, /const google = googleSession;/);
  assert.match(handler, /const todoist = todoistSession;/);
  assert.match(handler, /google\?\.sub \|\| todoist\?\.owner_email\?\.toLowerCase\(\)/);
  assert.match(handler, /listLearningMemories\(owner, 50\)/);
  assert.match(handler, /policy: "read_only"/);
  assert.doesNotMatch(handler, /createOnly|seal\(|saveLearning|POST\(/);
  assert.match(memory, /store\.listPrefix\("learning:" \+ ownerHash\(owner\)/);
  assert.match(memory, /payload\.confidence !== "user_confirmed"/);
  assert.match(page, /"learning.read"/);
  assert.match(page, /Array\.isArray\(data\.memories\)/);
});
