import test from "node:test";
import assert from "node:assert/strict";
import { isWithinRescheduleWindow } from "../lib/reschedule-time.ts";

test("allows a task fully inside the Lisbon work window", () => {
  assert.equal(isWithinRescheduleWindow(new Date("2026-12-17T09:00:00Z"), new Date("2026-12-17T10:00:00Z")), true);
});

test("allows a task ending exactly at 21:00 Lisbon time", () => {
  assert.equal(isWithinRescheduleWindow(new Date("2026-12-17T20:45:00Z"), new Date("2026-12-17T21:00:00Z")), true);
});

test("rejects a task extending beyond 21:00 Lisbon time", () => {
  assert.equal(isWithinRescheduleWindow(new Date("2026-12-17T20:30:00Z"), new Date("2026-12-17T21:30:00Z")), false);
});

test("rejects a task crossing midnight even if its end clock time is earlier", () => {
  assert.equal(isWithinRescheduleWindow(new Date("2026-12-17T20:30:00Z"), new Date("2026-12-18T00:30:00Z")), false);
});

test("rejects a task starting before 08:00 Lisbon time", () => {
  assert.equal(isWithinRescheduleWindow(new Date("2026-12-17T07:45:00Z"), new Date("2026-12-17T08:15:00Z")), false);
});

test("rejects invalid and zero-length intervals", () => {
  assert.equal(isWithinRescheduleWindow(new Date("invalid"), new Date("2026-12-17T09:00:00Z")), false);
  assert.equal(isWithinRescheduleWindow(new Date("2026-12-17T09:00:00Z"), new Date("2026-12-17T09:00:00Z")), false);
});
