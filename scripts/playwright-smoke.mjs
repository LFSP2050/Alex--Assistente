import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";

const TARGETS = [
  "https://alex-assistente-metricool.pratas-luis2001.workers.dev/",
  "https://alex-assistente-metricool.pratas-luis2001.workers.dev/development",
  "https://example.com/",
];
const MAX_TEXT = 6000;
const results = [];

await mkdir("artifacts/remote-browser", { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const target of TARGETS) {
    const page = await browser.newPage({ javaScriptEnabled: true });
    const consoleErrors = [];
    page.on("pageerror", error => consoleErrors.push(String(error.message).slice(0, 300)));
    page.on("console", message => {
      if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
    });
    try {
      const response = await page.goto(target, {
        waitUntil: "domcontentloaded",
        timeout: 25_000,
      });
      const body = await page.locator("body").innerText({ timeout: 8_000 }).catch(() => "");
      results.push({
        requestedUrl: target,
        finalUrl: page.url(),
        status: response?.status() ?? null,
        title: (await page.title().catch(() => "")).slice(0, 200),
        text: body.slice(0, MAX_TEXT),
        truncated: body.length > MAX_TEXT,
        consoleErrors: consoleErrors.slice(0, 20),
      });
    } catch (error) {
      results.push({
        requestedUrl: target,
        error: String(error instanceof Error ? error.message : error).slice(0, 500),
        consoleErrors: consoleErrors.slice(0, 20),
      });
    } finally {
      await page.close().catch(() => undefined);
    }
  }
} finally {
  await browser.close();
}
const report = {
  generatedAt: new Date().toISOString(),
  mode: "read_only_public_browser",
  results,
};
await writeFile("artifacts/remote-browser/report.json", JSON.stringify(report, null, 2));
console.log("ALEX_REMOTE_BROWSER_REPORT=" + JSON.stringify(report));
if (results.every(item => !item.status || item.status >= 500)) {
  process.exitCode = 1;
}
