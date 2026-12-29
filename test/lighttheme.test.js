// The light theme: css/light-app.css is generated from css/app.css and must be current.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build, mapColor } from "../scripts/light-theme.mjs";

test("css/light-app.css is up to date with css/app.css (run node scripts/light-theme.mjs)", () => {
  const css = readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  const out = readFileSync(new URL("../css/light-app.css", import.meta.url), "utf8");
  assert.equal(out, build(css));
});

test("light theme mapping: dark surfaces become tokens, light text becomes ink, accents darken for text", () => {
  const c = (hex) => ({ r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16), a: 1 });
  assert.match(mapColor(c("#18181C"), "surface"), /^var\(--s\d\)$|^var\(--bg\)$/);
  assert.match(mapColor(c("#EDEDF2"), "text"), /^var\(--t[12]\)$/);
  assert.equal(mapColor(c("#101012"), "text"), "#101012", "dark text sits on a light fill and stays dark");
  const mint = mapColor(c("#8FE3B8"), "text");
  assert.notEqual(mint, "#8FE3B8", "an accent used as text is darkened");
  assert.equal(mapColor(c("#8FE3B8"), "surface"), "#8FE3B8", "an accent fill keeps its colour");
  assert.match(mapColor({ r: 0, g: 0, b: 0, a: 0.8 }, "shadow"), /^rgba\(20, 26, 40, 0\.1/);
});

test("the copied rules add no specificity and never touch :root tokens", () => {
  const out = build(":root { --x: #000; }\n.a { color: #EDEDF2; padding: 4px; }\n@media (max-width: 600px) { .b { background: #18181C; } }\nhtml { background: #000; }");
  assert.doesNotMatch(out, /--x/);
  assert.match(out, /:where\(:root\[data-theme="light"\]\) \.a \{ color: var\(--t\d\); \}/);
  assert.doesNotMatch(out, /padding/);
  assert.match(out, /@media \(max-width: 600px\) \{\n:where\(:root\[data-theme="light"\]\) \.b/);
  assert.match(out, /html:where\(\[data-theme="light"\]\)/);
});
