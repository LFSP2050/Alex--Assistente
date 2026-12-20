import test from "node:test";
import assert from "node:assert/strict";
import { evaluateEvolutionCheckRuns } from "../lib/github-app-evolution.ts";

const passed = (suiteId) => ({ status: "completed", conclusion: "success", check_suite: { id: suiteId } });

test("requires three distinct CI check suites before accepting a job", () => {
  assert.deepEqual(evaluateEvolutionCheckRuns([]), { state: "pending", total: 0 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(1), passed(2)]), { state: "pending", total: 2 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(1), passed(1), passed(2)]), { state: "pending", total: 3 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(1), passed(2), passed(3)]), { state: "success", total: 3 });
});

test("does not treat skipped or neutral checks as successful", () => {
  assert.equal(evaluateEvolutionCheckRuns([passed(1), passed(2), { ...passed(3), conclusion: "skipped" }]).state, "failed");
  assert.equal(evaluateEvolutionCheckRuns([passed(1), passed(2), { ...passed(3), conclusion: "neutral" }]).state, "failed");
});

test("waits while any required check is still running", () => {
  assert.equal(evaluateEvolutionCheckRuns([passed(1), passed(2), { ...passed(3), status: "in_progress" }]).state, "pending");
});

test("waits if a check suite identity is missing or malformed", () => {
  assert.equal(evaluateEvolutionCheckRuns([passed(1), passed(2), { status: "completed", conclusion: "success" }]).state, "pending");
  assert.equal(evaluateEvolutionCheckRuns([passed(1), passed(2), { ...passed(3), check_suite: { id: 0 } }]).state, "pending");
});

test("rejects failed, cancelled and timed-out check runs", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "action_required", "startup_failure"]) {
    assert.equal(evaluateEvolutionCheckRuns([passed(1), passed(2), { ...passed(3), conclusion }]).state, "failed", conclusion);
  }
});
