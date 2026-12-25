import test from "node:test";
import assert from "node:assert/strict";
import { restoreJarvisChatHistory, serializeJarvisChatHistory } from "../lib/jarvis-chat-history.ts";

test("round-trips the visible conversation while excluding confirmation tokens and payloads", () => {
  const serialized = serializeJarvisChatHistory([
    { role: "user", content: "Cria um evento." },
    {
      role: "assistant", content: "Confirma o evento.", agent: "Calendar",
      pendingCalendar: { token: "secret-bearer-token", payload: { summary: "Private event" }, status: "pending" }
    }
  ]);
  assert.equal(serialized.includes("secret-bearer-token"), false);
  assert.equal(serialized.includes("Private event"), false);
  const restored = restoreJarvisChatHistory(serialized);
  assert.equal(restored.length, 2);
  assert.match(restored[1].content, /confirmação expirou/);
  assert.equal("pendingCalendar" in restored[1], false);
});

test("rejects malformed or unknown-version chat storage", () => {
  assert.deepEqual(restoreJarvisChatHistory("{"), []);
  assert.deepEqual(restoreJarvisChatHistory(JSON.stringify({ version: 99, messages: [] })), []);
});

test("bounds restored history and validates message roles", () => {
  const messages = Array.from({ length: 80 }, (_, i) => ({ role: i === 0 ? "system" : "user", content: "Mensagem " + i }));
  const restored = restoreJarvisChatHistory(JSON.stringify({ version: 1, messages }));
  assert.equal(restored.length, 60);
  assert.equal(restored[0].content, "Mensagem 20");
  assert.equal(restored.every(item => item.role === "user"), true);
});



test("expires pending Metricool confirmations without persisting bearer tokens or media payloads", () => {
  const serialized = serializeJarvisChatHistory([{
    role: "assistant",
    content: "Confirma a publicação.",
    pendingMetricool: {
      token: "metricool-secret-token",
      payload: { text: "private campaign", media: ["https://cdn.example.org/private.mp4"] },
      status: "pending"
    }
  }]);
  assert.equal(serialized.includes("metricool-secret-token"), false);
  assert.equal(serialized.includes("private campaign"), false);
  assert.equal(serialized.includes("private.mp4"), false);
  const restored = restoreJarvisChatHistory(serialized);
  assert.match(restored[0].content, /confirmação expirou/);
  assert.equal("pendingMetricool" in restored[0], false);
});
