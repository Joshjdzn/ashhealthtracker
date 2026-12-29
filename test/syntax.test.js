// Every page module must at least parse: a syntax error in one blanks the whole app,
// and most view modules aren't imported by the other tests (they need a browser).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [...readdirSync(join(root, "js")).filter((f) => f.endsWith(".js")).map((f) => join("js", f)),
  ...readdirSync(join(root, "js/hq")).filter((f) => f.endsWith(".js")).map((f) => join("js/hq", f)),
  ...readdirSync(join(root, "server")).filter((f) => f.endsWith(".mjs")).map((f) => join("server", f))];

test("every client and server module parses", () => {
  const bad = [];
  for (const f of files) {
    const r = spawnSync(process.execPath, ["--check", join(root, f)], { encoding: "utf8" });
    if (r.status !== 0) bad.push(`${f}: ${(r.stderr || "").split("\n").find((l) => /Error/.test(l)) || "failed"}`);
  }
  assert.deepEqual(bad, []);
});
