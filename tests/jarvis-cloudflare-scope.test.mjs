import test from "node:test";
import assert from "node:assert/strict";
import {
  appendRunEventWithStore,
  reserveJarvisRunWithStore,
} from "../lib/jarvis-run-store.ts";

test("Jarvis events and idempotency reservations use an isolated Cloudflare scope", async () => {
  const values = new Map();
  const createOnly = async (key, value) => {
    if (values.has(key)) throw new Error("already exists");
    values.set(key, value);
  };
  const readExisting = async key => values.get(key) || null;
  const runId = "123e4567-e89b-42d3-a456-426614174000";

  await appendRunEventWithStore(
    "owner@example.test",
    runId,
    { eventType: "run.started", capabilityId: "calendar.read", agent: "Calendar" },
    createOnly,
    { environment: "cloudflare", now: 1_800_000_000_000, eventId: "123e4567-e89b-42d3-a456-426614174001" },
  );
  const reservation = await reserveJarvisRunWithStore(
    "owner@example.test",
    "idempotency-key-123456",
    createOnly,
    readExisting,
    { environment: "cloudflare", runId },
  );

  assert.equal(reservation.duplicate, false);
  assert.equal([...values.keys()].every(key => key.includes("/cloudflare/")), true);
});
