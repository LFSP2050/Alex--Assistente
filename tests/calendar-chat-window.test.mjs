import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app/api/chat/route.ts", import.meta.url), "utf8");

test("upcoming Calendar chat lookup starts at the current instant", () => {
  assert.match(source, /const timeMin = now\.toISOString\(\);/);
  assert.doesNotMatch(source, /const timeMin = new Date\(now\.getTime\(\) - 7 \* 24 \* 60 \* 60 \* 1000\)/);
  assert.match(source, /const timeMax = new Date\(now\.getTime\(\) \+ 60 \* 24 \* 60 \* 60 \* 1000\)\.toISOString\(\);/);
});
