import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const routes = [
  "app/api/push/subscribe/route.ts",
  "app/api/push/test/route.ts",
];

for (const path of routes) {
  test(path + " requires a browser-bound account session", async () => {
    const source = await readFile(new URL("../" + path, import.meta.url), "utf8");
    assert.match(source, /getGoogleSession\(request\)/);
    assert.match(source, /getTodoistSession\(request\)/);
    assert.doesNotMatch(source, /getTodoistSessionOrPersistent/);
    assert.match(source, /status: 401/);
  });
}
