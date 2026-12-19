import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Metricool connection status in the integration card is driven by the live manager status", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const manager = await readFile(new URL("../app/components/MetricoolManager.tsx", import.meta.url), "utf8");

  assert.match(page, /metricoolConnected\s*\?\s*"Ligado"\s*:\s*"Desligado"/);
  assert.match(page, /onConnectionChange=\{setMetricoolConnected\}/);
  assert.match(manager, /onConnectionChange\?:\s*\(connected:\s*boolean\)\s*=>\s*void/);
  assert.match(manager, /onConnectionChange\?\.\(Boolean\(data\.connected\)\)/);
  assert.match(manager, /onConnectionChange\?\.\(false\)/);
});
