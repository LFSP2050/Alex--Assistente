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
