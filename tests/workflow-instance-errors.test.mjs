import assert from "node:assert/strict";
import test from "node:test";
import { isWorkflowInstanceNotFound } from "../lib/workflow-instance-errors.ts";

test("recognizes an explicit Cloudflare 404 response", () => {
  assert.equal(isWorkflowInstanceNotFound({ status: 404 }), true);
  assert.equal(isWorkflowInstanceNotFound({ statusCode: 404 }), true);
});

test("recognizes an explicit missing Workflow instance message", () => {
  assert.equal(isWorkflowInstanceNotFound(new Error("Workflow instance not found")), true);
  assert.equal(isWorkflowInstanceNotFound(new Error("Instance does not exist")), true);
});

test("fails closed for transient, authorization and unclassified lookup errors", () => {
  assert.equal(isWorkflowInstanceNotFound(new Error("Service unavailable")), false);
  assert.equal(isWorkflowInstanceNotFound(new Error("Unauthorized")), false);
  assert.equal(isWorkflowInstanceNotFound(new Error("Rate limit exceeded")), false);
  assert.equal(isWorkflowInstanceNotFound({ code: "NOT_FOUND" }), false);
  assert.equal(isWorkflowInstanceNotFound("not found"), false);
  assert.equal(isWorkflowInstanceNotFound(null), false);
});
