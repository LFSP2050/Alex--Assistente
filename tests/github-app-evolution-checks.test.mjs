import test from "node:test";
import assert from "node:assert/strict";
import { evaluateEvolutionCheckRuns } from "../lib/github-app-evolution.ts";

const passed = (suiteId, name = "validate") => ({ name, status: "completed", conclusion: "success", check_suite: { id: suiteId } });

test("requires the actual Cloudflare validation workflow, not an arbitrary number of workflows", () => {
  assert.deepEqual(evaluateEvolutionCheckRuns([]), { state: "pending", total: 0 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(1)]), { state: "success", total: 1 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(1, "d1-private-store")]), { state: "pending", total: 1 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(1), passed(2, "d1-private-store")]), { state: "success", total: 2 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(1), passed(1, "additional-job")]), { state: "success", total: 2 });
});

test("does not treat skipped or neutral checks as successful", () => {
  assert.equal(evaluateEvolutionCheckRuns([passed(1), { ...passed(2, "d1-private-store"), conclusion: "skipped" }]).state, "failed");
  assert.equal(evaluateEvolutionCheckRuns([passed(1), { ...passed(2, "d1-private-store"), conclusion: "neutral" }]).state, "failed");
});

test("waits while any reported check is still running", () => {
  assert.equal(evaluateEvolutionCheckRuns([passed(1), { ...passed(2, "d1-private-store"), status: "in_progress" }]).state, "pending");
});

test("waits if a check suite identity is missing or malformed", () => {
  assert.equal(evaluateEvolutionCheckRuns([passed(1), { name: "d1-private-store", status: "completed", conclusion: "success" }]).state, "pending");
  assert.equal(evaluateEvolutionCheckRuns([passed(1), { ...passed(2, "d1-private-store"), check_suite: { id: 0 } }]).state, "pending");
});

test("rejects failed, cancelled and timed-out check runs", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "action_required", "startup_failure"]) {
    assert.equal(evaluateEvolutionCheckRuns([passed(1), { ...passed(2, "d1-private-store"), conclusion }]).state, "failed", conclusion);
  }
});
