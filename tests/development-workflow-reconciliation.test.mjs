import test from "node:test";
import assert from "node:assert/strict";
import { isFailedWorkflowStatus } from "../lib/development-workflow-reconciliation.ts";

test("only errored or terminated Workflow instances are treated as failed", () => {
  assert.equal(isFailedWorkflowStatus("errored"), true);
  assert.equal(isFailedWorkflowStatus("terminated"), true);
  assert.equal(isFailedWorkflowStatus("complete"), false);
  assert.equal(isFailedWorkflowStatus("running"), false);
  assert.equal(isFailedWorkflowStatus("waiting"), false);
});
