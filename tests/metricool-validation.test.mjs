import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Metricool write action is explicitly confirmation-gated", async () => {
  const confirmation = await readFile(new URL("../lib/action-confirmation.ts", import.meta.url), "utf8");
  const prepare = await readFile(new URL("../app/api/actions/prepare/route.ts", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/metricool/posts/route.ts", import.meta.url), "utf8");
  assert.match(confirmation, /"metricool\.post\.create"/);
  assert.match(prepare, /"metricool\.post\.create"/);
  assert.match(route, /consumeActionConfirmation\(body\.confirmationToken, "metricool\.post\.create"/);
  assert.match(route, /requireSameOrigin\(request\)/);
});

test("Metricool integration keeps its API credential server-side and restricts provider input", async () => {
  const client = await readFile(new URL("../lib/metricool.ts", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/metricool/posts/route.ts", import.meta.url), "utf8");
  assert.match(client, /METRICOOL_API_TOKEN/);
  assert.match(client, /"X-Mc-Auth": config\.token/);
  assert.doesNotMatch(route, /process\.env\.METRICOOL_API_TOKEN/);
  assert.match(route, /allowedNetworks/);
  assert.match(route, /new URL\(value\)\.protocol === "https:"/);
});
