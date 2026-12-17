import test from "node:test";
import assert from "node:assert/strict";
import { consumeChatRateLimit } from "../lib/chat-rate-limit.mjs";

const unique = () => "test:" + Math.random().toString(36).slice(2);

test("allows the configured number of chat requests and blocks the next", () => {
  const key = unique();
  for (let i = 0; i < 20; i += 1) assert.equal(consumeChatRateLimit(key, 1_000).allowed, true);
  const blocked = consumeChatRateLimit(key, 1_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSeconds, 60);
});

test("resets the bucket after its time window", () => {
  const key = unique();
  for (let i = 0; i < 20; i += 1) consumeChatRateLimit(key, 1_000);
  assert.equal(consumeChatRateLimit(key, 61_000).allowed, true);
});

test("keeps independent keys isolated", () => {
  const first = unique(), second = unique();
  for (let i = 0; i < 20; i += 1) consumeChatRateLimit(first, 1_000);
  assert.equal(consumeChatRateLimit(second, 1_000).allowed, true);
});

test("supports a stricter notification-test limit", () => {
  const key = unique();
  assert.equal(consumeChatRateLimit(key, 1_000, 2, 300_000).allowed, true);
  assert.equal(consumeChatRateLimit(key, 1_000, 2, 300_000).allowed, true);
  const blocked = consumeChatRateLimit(key, 1_000, 2, 300_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 300);
  assert.equal(consumeChatRateLimit(key, 301_000, 2, 300_000).allowed, true);
});
