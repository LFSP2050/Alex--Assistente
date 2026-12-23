import test from "node:test";
import assert from "node:assert/strict";
import {
  appendRunEventWithStore,
  executeTrackedReadOnlyRun,
  hashRunOwner,
  listRecentRunsWithStore,
  reserveJarvisRunWithStore,
} from "../lib/jarvis-run-store.ts";

const runId = "550e8400-e29b-41d4-a716-446655440000";

test("multi-agent.read capability is accepted by reservation, event and history validation", async () => {
  const owner = "owner@example.com";
  const stores = new Map();
  const createOnly = async (pathname, value) => {
    if (stores.has(pathname)) throw new Error("already exists");
    stores.set(pathname, value);
  };
  const readExisting = async (pathname) => stores.get(pathname) || null;
  const reservation = await reserveJarvisRunWithStore(
    owner,
    "550e8400-e29b-41d4-a716-446655440301",
    createOnly,
    readExisting,
    { environment: "cloudflare", now: 1797465600000, runId, capabilityId: "multi-agent.read", agent: "ALEX Multi-Agent Orchestrator" },
  );
  assert.equal(reservation.duplicate, false);
  assert.equal(reservation.reservation.capabilityId, "multi-agent.read");

  const event = await appendRunEventWithStore(
    owner,
    runId,
    { eventType: "run.started", capabilityId: "multi-agent.read", agent: "ALEX Multi-Agent Orchestrator" },
    createOnly,
    { environment: "cloudflare", now: 1797465600000, eventId: "550e8400-e29b-41d4-a716-446655440302" },
  );
  assert.equal(event.capabilityId, "multi-agent.read");

  const reservationPath = [...stores.keys()].find(key => key.includes("/requests/"));
  const history = await listRecentRunsWithStore(
    owner,
    10,
    async () => [],
    async () => { throw new Error("no event expected"); },
    async () => [{ pathname: reservationPath, uploadedAt: new Date(1797465600000) }],
    async pathname => stores.get(pathname),
    { now: 1797465600000, environment: "cloudflare" },
  );
  assert.equal(history.length, 1);
  assert.equal(history[0].capabilityId, "multi-agent.read");
  assert.equal(history[0].agent, "ALEX Multi-Agent Orchestrator");
  assert.equal(history[0].status, "reserved");
});

test("run events use owner-hashed private paths and create-only immutable writes", async () => {
  let saved;
  const event = await appendRunEventWithStore(
    "owner@example.com",
    runId,
    { eventType: "run.started", capabilityId: "calendar.read", agent: "Google Calendar" },
    async (pathname, value) => { saved = { pathname, value }; },
    { environment: "preview", now: 1797465600000, eventId: "550e8400-e29b-41d4-a716-446655440001" }
  );
  assert.match(saved.pathname, new RegExp(hashRunOwner("owner@example.com")));
  assert.match(saved.pathname, /preview/);
  assert.doesNotMatch(saved.pathname, /owner@example\.com/);
  assert.equal(JSON.parse(saved.value).ownerHash, hashRunOwner("owner@example.com"));
  assert.equal(event.eventType, "run.started");
  assert.equal(event.runId, runId);
  assert.equal(saved.pathname.includes("550e8400-e29b-41d4-a716-446655440001"), true);
});

test("run event validation rejects malformed identifiers, event types and sensitive fields", async () => {
  const write = async () => {};
  await assert.rejects(() => appendRunEventWithStore("owner", "not-a-uuid", { eventType: "run.started", capabilityId: "calendar.read", agent: "Google Calendar" }, write), /run ID/i);
  await assert.rejects(() => appendRunEventWithStore("owner", runId, { eventType: "token.saved", capabilityId: "calendar.read", agent: "Google Calendar" }, write), /event type/i);
  await assert.rejects(() => appendRunEventWithStore("owner", runId, { eventType: "run.completed", capabilityId: "calendar.read", agent: "Google Calendar", durationMs: -1 }, write), /duration/i);
});

test("tracked execution writes start and completion events without recording request or response content", async () => {
  const events = [];
  let tick = 100;
  const result = await executeTrackedReadOnlyRun({
    owner: "owner@example.com",
    capabilityId: "research.search",
    agent: "Firecrawl",
    runId,
    now: () => tick,
    append: async (_runId, event) => { events.push(event); },
    execute: async () => { tick = 145; return { status: 200, body: "private search content" }; },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(events.map((event) => event.eventType), ["run.started", "run.completed"]);
  assert.equal(events[1].durationMs, 45);
  assert.equal(events[1].httpStatus, 200);
  assert.equal(JSON.stringify(events).includes("private search content"), false);
  assert.equal(JSON.stringify(events).includes("owner@example.com"), false);
});

test("tracked execution fails closed if the initial audit record cannot be persisted", async () => {
  let executed = false;
  await assert.rejects(() => executeTrackedReadOnlyRun({
    owner: "owner@example.com",
    capabilityId: "model.chat",
    agent: "Gemini",
    append: async () => { throw new Error("storage unavailable"); },
    execute: async () => { executed = true; return "should not run"; },
  }), /storage unavailable/);
  assert.equal(executed, false);
});

test("tracked execution records generic failure metadata without leaking exception messages", async () => {
  const events = [];
  await assert.rejects(() => executeTrackedReadOnlyRun({
    owner: "owner@example.com",
    capabilityId: "calendar.read",
    agent: "Google Calendar",
    runId,
    now: () => 200,
    append: async (_runId, event) => { events.push(event); },
    execute: async () => { throw new Error("refresh_token=secret-value"); },
  }), /refresh_token=secret-value/);
  assert.deepEqual(events.map((event) => event.eventType), ["run.started", "run.failed"]);
  assert.equal(events[1].failureCode, "handler_error");
  assert.equal(JSON.stringify(events).includes("secret-value"), false);
});

test("history is owner-scoped, ordered and exposes only sanitized run summaries", async () => {
  const ownerHash = hashRunOwner("owner@example.com");
  const blobs = [
    { pathname: "event-start", uploadedAt: "2026-12-17T00:00:00.000Z" },
    { pathname: "event-finish", uploadedAt: "2026-12-17T00:00:01.000Z" },
    { pathname: "event-other-owner", uploadedAt: "2026-12-17T00:00:02.000Z" },
  ];
  const records = {
    "event-start": { schemaVersion: 1, runId, ownerHash, eventType: "run.started", capabilityId: "agents.list", agent: "ALEX Core", occurredAt: "2026-12-17T00:00:00.000Z" },
    "event-finish": { schemaVersion: 1, runId, ownerHash, eventType: "run.completed", capabilityId: "agents.list", agent: "ALEX Core", occurredAt: "2026-12-17T00:00:01.000Z", durationMs: 12, httpStatus: 200 },
    "event-other-owner": { schemaVersion: 1, runId: "550e8400-e29b-41d4-a716-446655440099", ownerHash: "another-owner", eventType: "run.completed", capabilityId: "agents.list", agent: "ALEX Core", occurredAt: "2026-12-17T00:00:02.000Z" },
  };
  let requestedPrefix = "";
  const result = await listRecentRunsWithStore(
    "owner@example.com",
    10,
    async (prefix) => { requestedPrefix = prefix; return blobs; },
    async (pathname) => JSON.stringify(records[pathname]),
  );
  assert.match(requestedPrefix, new RegExp(ownerHash));
  assert.equal(result.length, 1);
  assert.equal(result[0].status, "completed");
  assert.equal(result[0].durationMs, 12);
  assert.equal(result[0].httpStatus, 200);
  assert.equal("ownerHash" in result[0], false);
});


test("JARVIS idempotency reservations are owner-scoped and create-only", async () => {
  const writes = [];
  const existing = new Map();
  const createOnly = async (pathname, value) => {
    if (existing.has(pathname)) throw new Error("already exists");
    existing.set(pathname, value);
    writes.push(pathname);
  };
  const readExisting = async (pathname) => existing.get(pathname) || null;
  const first = await reserveJarvisRunWithStore(
    "owner@example.com",
    "550e8400-e29b-41d4-a716-446655440123",
    createOnly,
    readExisting,
    { environment: "preview", now: 1797465600000, runId }
  );
  assert.equal(first.duplicate, false);
  assert.equal(first.reservation.runId, runId);
  assert.match(writes[0], /preview/);
  assert.doesNotMatch(writes[0], /owner@example\.com/);

  const replay = await reserveJarvisRunWithStore(
    "owner@example.com",
    "550e8400-e29b-41d4-a716-446655440123",
    createOnly,
    readExisting,
    { environment: "preview", now: 1797465605000 }
  );
  assert.equal(replay.duplicate, true);
  assert.equal(replay.reservation.runId, runId);
  assert.equal(writes.length, 1);

  const otherOwner = await reserveJarvisRunWithStore(
    "other@example.com",
    "550e8400-e29b-41d4-a716-446655440123",
    createOnly,
    readExisting,
    { environment: "preview" }
  );
  assert.equal(otherOwner.duplicate, false);
  assert.equal(writes.length, 2);
});

test("JARVIS idempotency reservations fail closed when storage is unavailable or malformed", async () => {
  await assert.rejects(
    () => reserveJarvisRunWithStore("owner", "too-short", async () => {}, async () => null),
    /idempotency key/i
  );
  await assert.rejects(
    () => reserveJarvisRunWithStore("owner", "550e8400-e29b-41d4-a716-446655440123", async () => { throw new Error("storage down"); }, async () => null),
    /storage down/i
  );
  await assert.rejects(
    () => reserveJarvisRunWithStore("owner", "550e8400-e29b-41d4-a716-446655440123", async () => { throw new Error("collision"); }, async () => "{bad json"),
    /reservation is invalid/i
  );
});

test("duplicate idempotency reservation prevents tracked execution from being started", async () => {
  const existing = new Map();
  const key = "550e8400-e29b-41d4-a716-446655440124";
  const createOnly = async (pathname, value) => {
    if (existing.has(pathname)) throw new Error("already exists");
    existing.set(pathname, value);
  };
  const readExisting = async (pathname) => existing.get(pathname) || null;
  await reserveJarvisRunWithStore("owner", key, createOnly, readExisting, { runId });
  const replay = await reserveJarvisRunWithStore("owner", key, createOnly, readExisting);
  let executed = false;
  if (!replay.duplicate) {
    await executeTrackedReadOnlyRun({
      owner: "owner",
      capabilityId: "model.chat",
      agent: "Gemini",
      runId: replay.reservation.runId,
      append: async () => {},
      execute: async () => { executed = true; },
    });
  }
  assert.equal(replay.duplicate, true);
  assert.equal(executed, false);
});

test("concurrent JARVIS requests with the same idempotency key admit only one winner", async () => {
  const existing = new Map();
  const key = "550e8400-e29b-41d4-a716-446655440125";
  const createOnly = async (pathname, value) => {
    if (existing.has(pathname)) throw new Error("already exists");
    existing.set(pathname, value);
  };
  const readExisting = async (pathname) => existing.get(pathname) || null;
  const results = await Promise.all([
    reserveJarvisRunWithStore("owner", key, createOnly, readExisting),
    reserveJarvisRunWithStore("owner", key, createOnly, readExisting),
  ]);
  assert.equal(results.filter((item) => !item.duplicate).length, 1);
  assert.equal(results.filter((item) => item.duplicate).length, 1);
  assert.equal(results[0].reservation.runId, results[1].reservation.runId);
  assert.equal(existing.size, 1);
});

test("JARVIS reservations are isolated between Preview and Production", async () => {
  const paths = [];
  const createOnly = async (pathname) => { paths.push(pathname); };
  const readExisting = async () => null;
  const key = "550e8400-e29b-41d4-a716-446655440126";
  await reserveJarvisRunWithStore("owner", key, createOnly, readExisting, { environment: "preview" });
  await reserveJarvisRunWithStore("owner", key, createOnly, readExisting, { environment: "production" });
  assert.match(paths[0], /\/preview\//);
  assert.match(paths[1], /\/production\//);
  assert.notEqual(paths[0], paths[1]);
});

test("run history distinguishes recent active runs from stale interrupted runs", async () => {
  const ownerHash = hashRunOwner("owner@example.com");
  const now = Date.now();
  const recentId = "550e8400-e29b-41d4-a716-446655440127";
  const staleId = "550e8400-e29b-41d4-a716-446655440128";
  const records = {
    recent: { schemaVersion: 1, runId: recentId, ownerHash, eventType: "run.started", capabilityId: "model.chat", agent: "Gemini", occurredAt: new Date(now - 30_000).toISOString() },
    stale: { schemaVersion: 1, runId: staleId, ownerHash, eventType: "run.started", capabilityId: "research.search", agent: "Firecrawl", occurredAt: new Date(now - 6 * 60_000).toISOString() },
  };
  const result = await listRecentRunsWithStore(
    "owner@example.com",
    10,
    async () => [
      { pathname: "recent", uploadedAt: new Date(now - 30_000) },
      { pathname: "stale", uploadedAt: new Date(now - 6 * 60_000) },
    ],
    async (pathname) => JSON.stringify(records[pathname]),
  );
  assert.equal(result.find((run) => run.runId === recentId).status, "running");
  assert.equal(result.find((run) => run.runId === staleId).status, "interrupted");
});


test("JARVIS history reconciles orphaned reservations without claiming they were never executed", async () => {
  const owner = "owner@example.com";
  const ownerHash = hashRunOwner(owner);
  const now = 1797465600000;
  const reservations = {
    recent: {
      schemaVersion: 1, runId: "550e8400-e29b-41d4-a716-446655440201",
      ownerHash, idempotencyHash: "a".repeat(64), createdAt: new Date(now - 60_000).toISOString(),
      capabilityId: "calendar.read", agent: "Google Calendar",
    },
    stale: {
      schemaVersion: 1, runId: "550e8400-e29b-41d4-a716-446655440202",
      ownerHash, idempotencyHash: "b".repeat(64), createdAt: new Date(now - 6 * 60_000).toISOString(),
      capabilityId: "research.search", agent: "Firecrawl",
    },
    old: {
      schemaVersion: 1, runId: "550e8400-e29b-41d4-a716-446655440203",
      ownerHash, idempotencyHash: "c".repeat(64), createdAt: new Date(now - 8 * 24 * 60 * 60_000).toISOString(),
      capabilityId: "model.chat", agent: "Gemini",
    },
    otherOwner: {
      schemaVersion: 1, runId: "550e8400-e29b-41d4-a716-446655440204",
      ownerHash: "different-owner", idempotencyHash: "d".repeat(64), createdAt: new Date(now - 60_000).toISOString(),
      capabilityId: "model.chat", agent: "Gemini",
    },
  };
  const result = await listRecentRunsWithStore(
    owner,
    10,
    async () => [],
    async () => { throw new Error("no event expected"); },
    async () => Object.keys(reservations).map((pathname) => ({ pathname, uploadedAt: new Date(now) })),
    async (pathname) => JSON.stringify(reservations[pathname]),
    { now },
  );
  assert.equal(result.length, 2);
  assert.equal(result.find((run) => run.runId === reservations.recent.runId).status, "reserved");
  assert.equal(result.find((run) => run.runId === reservations.stale.runId).status, "reservation_uncertain");
  assert.equal(result.some((run) => run.runId === reservations.old.runId), false);
  assert.equal(result.some((run) => run.runId === reservations.otherOwner.runId), false);
});

test("JARVIS reservation reconciliation does not duplicate runs that already have audit events", async () => {
  const owner = "owner@example.com";
  const ownerHash = hashRunOwner(owner);
  const runId = "550e8400-e29b-41d4-a716-446655440205";
  const now = 1797465600000;
  const event = {
    schemaVersion: 1, runId, ownerHash, eventType: "run.started",
    capabilityId: "calendar.read", agent: "Google Calendar",
    occurredAt: new Date(now - 6 * 60_000).toISOString(),
  };
  const reservation = {
    schemaVersion: 1, runId, ownerHash, idempotencyHash: "e".repeat(64),
    createdAt: new Date(now - 6 * 60_000).toISOString(),
    capabilityId: "calendar.read", agent: "Google Calendar",
  };
  const result = await listRecentRunsWithStore(
    owner, 10,
    async () => [{ pathname: "event", uploadedAt: new Date(now - 6 * 60_000) }],
    async () => JSON.stringify(event),
    async () => [{ pathname: "reservation", uploadedAt: new Date(now - 6 * 60_000) }],
    async () => JSON.stringify(reservation),
    { now },
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].status, "interrupted");
});
