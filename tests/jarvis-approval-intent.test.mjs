import test from "node:test";
import assert from "node:assert/strict";
import { isExplicitJarvisApproval } from "../lib/jarvis-approval-intent.ts";

test("recognizes only standalone explicit approval replies", () => {
  assert.equal(isExplicitJarvisApproval("APROVO"), true);
  assert.equal(isExplicitJarvisApproval(" aprovo. "), true);
  assert.equal(isExplicitJarvisApproval("Confirmo"), true);
  assert.equal(isExplicitJarvisApproval("Aprovo a criação"), false);
  assert.equal(isExplicitJarvisApproval("sim"), false);
  assert.equal(isExplicitJarvisApproval(""), false);
});
