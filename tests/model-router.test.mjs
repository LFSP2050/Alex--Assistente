import test from "node:test";
import assert from "node:assert/strict";
import { chooseModel } from "../lib/model-router.ts";

const keys = ["OPENAI_API_KEY", "OPENAI_ENABLED", "OPENAI_MODEL", "GEMINI_API_KEY", "CLAUDE_API_KEY", "CLAUDE_MODEL", "MODEL_API_KEY", "META_MODEL_API_KEY", "CLAUDE_ENABLED", "MUSE_ENABLED", "GROQ_API_KEY", "GROQ_ENABLED", "GROQ_MODEL", "CLOUDFLARE_AI_ENABLED", "CLOUDFLARE_AI_MODEL"];
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

test.after(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

test("general requests use Gemini", () => {
  for (const key of keys) delete process.env[key];
  assert.equal(chooseModel("Olá, como estás?").provider, "gemini");
});

test("coding requests use Gemini when no optional coding provider is configured", () => {
  for (const key of keys) delete process.env[key];
  const choice = chooseModel("Ajuda-me a corrigir este bug em TypeScript");
  assert.equal(choice.provider, "gemini");
  assert.equal(choice.task, "coding");
  assert.equal(choice.configured, false);
});

test("OpenAI GPT-6 is not selected unless both key and explicit enable flag exist", () => {
  for (const key of keys) delete process.env[key];
  process.env.OPENAI_API_KEY = "test-only-not-a-real-key";
  assert.equal(chooseModel("Ajuda-me a corrigir este bug em TypeScript").provider, "gemini");
  process.env.OPENAI_ENABLED = "true";
  assert.equal(chooseModel("Ajuda-me a corrigir este bug em TypeScript").provider, "openai");
  assert.equal(chooseModel("Faz uma análise complexa desta estratégia").provider, "openai");
  assert.equal(chooseModel("Olá, como estás?").provider, "gemini");
});

test("coding requests select Claude only when both server settings exist", () => {
  for (const key of keys) delete process.env[key];
  process.env.CLAUDE_API_KEY = "test-only-not-a-real-key";
  process.env.CLAUDE_MODEL = "test-model";
  assert.equal(chooseModel("Revê a arquitetura da API").provider, "gemini");
  process.env.CLAUDE_ENABLED = "true";
  assert.equal(chooseModel("Revê a arquitetura da API").provider, "claude");
});

test("Groq is selected for coding and reasoning only when explicitly enabled", () => {
  for (const key of keys) delete process.env[key];
  process.env.GROQ_API_KEY = "test-only-not-a-real-key";
  assert.equal(chooseModel("Ajuda-me a corrigir este bug em TypeScript").provider, "gemini");
  process.env.GROQ_ENABLED = "true";
  assert.equal(chooseModel("Ajuda-me a corrigir este bug em TypeScript").provider, "groq");
  assert.equal(chooseModel("Faz uma análise complexa desta estratégia").provider, "groq");
});

test("complex reasoning selects Muse only when a server key exists", () => {
  for (const key of keys) delete process.env[key];
  assert.equal(chooseModel("Faz uma análise complexa desta estratégia").provider, "gemini");
  process.env.MODEL_API_KEY = "test-only-not-a-real-key";
  assert.equal(chooseModel("Faz uma análise complexa desta estratégia").provider, "gemini");
  process.env.MUSE_ENABLED = "true";
  assert.equal(chooseModel("Faz uma análise complexa desta estratégia").provider, "muse");
});

test("Cloudflare Workers AI is selected as the free fallback only when enabled and Gemini is missing", () => {
  for (const key of keys) delete process.env[key];
  process.env.CLOUDFLARE_AI_ENABLED = "true";
  assert.equal(chooseModel("Olá, como estás?").provider, "cloudflare");
  assert.equal(chooseModel("Ajuda-me a corrigir este bug em TypeScript").provider, "cloudflare");
  assert.equal(chooseModel("Faz uma análise complexa desta estratégia").provider, "cloudflare");
  assert.equal(chooseModel("Olá, como estás?").configured, true);
  process.env.GEMINI_API_KEY = "test-only-not-a-real-key";
  assert.equal(chooseModel("Olá, como estás?").provider, "gemini");
});
