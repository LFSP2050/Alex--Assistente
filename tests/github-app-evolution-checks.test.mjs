import test from "node:test";
import assert from "node:assert/strict";
import { evaluateEvolutionCheckRuns } from "../lib/github-app-evolution.ts";

const passed = () => ({ status: "completed", conclusion: "success" });

test("requires all three independent CI check runs before accepting a job", () => {
  assert.deepEqual(evaluateEvolutionCheckRuns([]), { state: "pending", total: 0 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(), passed()]), { state: "pending", total: 2 });
  assert.deepEqual(evaluateEvolutionCheckRuns([passed(), passed(), passed()]), { state: "success", total: 3 });
});

test("does not treat skipped or neutral checks as successful", () => {
  assert.equal(evaluateEvolutionCheckRuns([passed(), passed(), { status: "completed", conclusion: "skipped" }]).state, "failed");
  assert.equal(evaluateEvolutionCheckRuns([passed(), passed(), { status: "completed", conclusion: "neutral" }]).state, "failed");
});

test("waits while any required check is still running", () => {
  assert.equal(evaluateEvolutionCheckRuns([passed(), passed(), { status: "in_progress" }]).state, "pending");
});

test("rejects failed, cancelled and timed-out check runs", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "action_required", "startup_failure"]) {
    assert.equal(evaluateEvolutionCheckRuns([passed(), passed(), { status: "completed", conclusion }]).state, "failed", conclusion);
  }
});
