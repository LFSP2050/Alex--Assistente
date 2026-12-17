import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeMetricoolNetworks, normalizeMetricoolProfiles, parseMetricoolLocalDateTime } from "../lib/metricool.ts";

test("Metricool profile discovery normalizes the official simpleProfiles response", () => {
  const profiles = normalizeMetricoolProfiles({ data: [{ id: 8979655, label: "Luis2050", networksData: { facebookData: "123", tiktokData: "name" } }] });
  assert.equal(profiles.length, 1);
  assert.deepEqual(normalizeMetricoolNetworks(profiles[0]), ["Facebook", "TikTok"]);
});

test("Metricool local publication times use Europe/Lisbon offset", () => {
  assert.equal(parseMetricoolLocalDateTime("2026-12-20T12:00"), Date.parse("2026-12-20T12:00:00Z"));
  assert.equal(parseMetricoolLocalDateTime("2027-07-20T12:00"), Date.parse("2027-07-20T11:00:00Z"));
  assert.ok(Number.isNaN(parseMetricoolLocalDateTime("2027-03-28T01:30")));
  assert.ok(Number.isNaN(parseMetricoolLocalDateTime("not-a-date")));
});

test("Metricool write action is explicitly confirmation-gated and same-origin protected", async () => {
  const confirmation = await readFile(new URL("../lib/action-confirmation.ts", import.meta.url), "utf8");
  const prepare = await readFile(new URL("../app/api/actions/prepare/route.ts", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/metricool/posts/route.ts", import.meta.url), "utf8");
  assert.match(confirmation, /"metricool\.post\.create"/);
  assert.match(prepare, /"metricool\.post\.create"/);
  assert.match(route, /consumeActionConfirmation\(body\.confirmationToken, "metricool\.post\.create"/);
  assert.match(route, /requireSameOrigin\(request\)/);
});

test("Metricool credentials stay server-side and destination networks are allow-listed", async () => {
  const client = await readFile(new URL("../lib/metricool.ts", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/metricool/posts/route.ts", import.meta.url), "utf8");
  assert.match(client, /METRICOOL_API_TOKEN/);
  assert.match(client, /"X-Mc-Auth": config\.token/);
  assert.doesNotMatch(route, /process\.env\.METRICOOL_API_TOKEN/);
  assert.match(route, /allowedNetworks/);
  assert.match(route, /new URL\(value\)\.protocol === "https:"/);
});
