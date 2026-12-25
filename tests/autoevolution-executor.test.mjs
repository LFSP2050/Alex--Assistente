import test from "node:test";
import assert from "node:assert/strict";
import { validateEvolutionPatch, canTransitionEvolutionJob } from "../lib/autoevolution-executor.ts";

test("accepts bounded source changes in allowed roots", () => {
  const result = validateEvolutionPatch([{ path: "lib/example-feature.ts", operation: "add", content: "export const safe = true;\n" }]);
  assert.equal(result.valid, true);
  assert.equal(result.fileCount, 1);
});
test("rejects traversal, absolute paths and non-source roots", () => {
  for (const path of ["../app/x.ts", "/app/x.ts", "scripts/run.sh", "app/../lib/x.ts"]) {
    assert.equal(validateEvolutionPatch([{ path, operation: "add", content: "x" }]).valid, false, path);
  }
});
test("rejects protected security, workflow, dependency and migration paths", () => {
  for (const path of ["lib/autoevolution-policy.ts", "lib/api-security.ts", "app/api/development-agent/route.ts", "app/api/development-agent/workflow/route.ts", "app/api/development-agent/workflow/approval/route.ts", ".github/workflows/evil.yml", "migrations/0003.sql", "package.json", "wrangler.jsonc"]) {
    const rootPath = path.startsWith(".") || path.startsWith("migrations") || path === "package.json" || path === "wrangler.jsonc" ? path : path;
    assert.equal(validateEvolutionPatch([{ path: rootPath, operation: "update", content: "x" }]).valid, false, path);
  }
});
test("rejects deletion, rename, duplicate paths and malformed content", () => {
  assert.equal(validateEvolutionPatch([{ path: "lib/x.ts", operation: "delete", content: "" }]).valid, false);
  assert.equal(validateEvolutionPatch([{ path: "lib/x.ts", operation: "add", content: "" }, { path: "lib/x.ts", operation: "update", content: "" }]).valid, false);
  assert.equal(validateEvolutionPatch([{ path: "lib/x.ts", operation: "add", content: null }]).valid, false);
});
test("rejects secrets and oversized patches", () => {
  assert.equal(validateEvolutionPatch([{ path: "docs/x.md", operation: "add", content: "api_key: abc123" }]).valid, false);
  assert.equal(validateEvolutionPatch([{ path: "docs/x.md", operation: "add", content: "x".repeat(65 * 1024) }]).valid, false);
  assert.equal(validateEvolutionPatch(Array.from({ length: 21 }, (_, i) => ({ path: "docs/" + i + ".md", operation: "add", content: "x" }))).valid, false);
});
test("execution state machine blocks skipped gates and terminal rewrites", () => {
  assert.equal(canTransitionEvolutionJob("queued", "validating"), true);
  assert.equal(canTransitionEvolutionJob("queued", "tests_passed"), false);
  assert.equal(canTransitionEvolutionJob("validating", "review_required"), false);
  assert.equal(canTransitionEvolutionJob("tests_passed", "review_required"), true);
  assert.equal(canTransitionEvolutionJob("completed", "queued"), false);
});
