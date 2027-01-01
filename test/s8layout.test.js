// Sprint 08: layout regressions found in the phone pass. A desktop width on an editor dialog must come with a phone
// override, or the sheet ends up narrower than the screen and pinned to the left (the generic editors and the event
// editor were 358px wide on a 390px phone).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("every desktop width set on #paneldlg in os.css has a full-width phone override", async () => {
  const css = await readFile(join(root, "css/os.css"), "utf8");
  const sized = [...css.matchAll(/^(#paneldlg:has\([^)]*\))\s*\{[^}]*width:\s*min\(/gm)].map((m) => m[1]);
  assert.ok(sized.length >= 2, "found the editor width rules");
  const phone = [...css.matchAll(/@media \(max-width: 860px\) \{([^{}]*)\{[^}]*width:\s*100%/g)].map((m) => m[1]).join(" ");
  for (const sel of sized) assert.ok(phone.includes(sel), `${sel} is full width on phones`);
});

test("the calendar header can wrap on phones, so Full day and Plan stay on screen", async () => {
  const css = await readFile(join(root, "css/os.css"), "utf8");
  assert.match(css, /@media \(max-width: 600px\) \{\s*\.cal-nav \{ flex-wrap: wrap;/);
  assert.match(css, /\.cal-nav \.nav \{ flex: none; \}/);
});
