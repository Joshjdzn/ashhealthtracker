// Layout guards: class names Health already uses (css/app.css) must not be reused by Ash HQ for something else, and the
// spacing fixes of the layout pass stay in place. Each case here was a visible bug: the Nutrition summary drawing empty,
// the goal time marker turning into a square, journal templates collapsing, "new" rows turning into tiny badges,
// secondary lines indented and bold, a glass covering the day arrows, chips flush on the cards below.
// The full page-by-page check is scripts/layout-audit.mjs (it needs a browser).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = (f) => readFileSync(join(root, "css", f), "utf8");
const hqJs = readdirSync(join(root, "js", "hq")).filter((f) => f.endsWith(".js")).map((f) => [f, readFileSync(join(root, "js", "hq", f), "utf8")]);
const rule = (sheet, sel) => new RegExp(`(^|[\\s,}])${sel.replace(/[.]/g, "\\.")}\\s*\\{`, "m").test(sheet);

test("Health's component classes aren't redefined or reused by Ash HQ for something else", () => {
  const hqCss = css("os.css") + css("theme.css");
  for (const c of [".sr", ".jt", ".new", ".gtime"]) assert.ok(!rule(hqCss, c), `${c} is Health's; Ash HQ styles must not define it on its own`);
  for (const [f, src] of hqJs) {
    assert.ok(!/class="sr"/.test(src), `${f}: hidden labels use sr-only, not sr (the Nutrition summary's rows)`);
    assert.ok(!/class="jt"/.test(src), `${f}: journal templates use jtpl, not jt (a 4px dot in Health)`);
    assert.ok(!/class="gtime"/.test(src), `${f}: the goal time marker uses goal-tm, not gtime (a grooming chip)`);
    assert.ok(!/class="(?:[^"]* )?new(?: [^"]*)?"/.test(src), `${f}: use is-new, not new (a tiny badge in Health)`);
  }
});

test("`small` is plain by default; units inside a number keep the Health style", () => {
  const os = css("os.css");
  assert.match(os, /\nsmall \{ margin-left: 0; font-weight: inherit; \}/);
  assert.match(os, /:is\(b, strong, \.n, \.big[^)]*\) > small \{ margin-left: 3px; font-weight: 700; \}/);
  assert.match(css("app.css"), /\nsmall \{ font-size: 0\.5em; font-weight: 700; letter-spacing: 0; margin-left: 3px;/, "the Health unit style itself is untouched");
});

test("the spacing fixes stay: chips, glass, sections, checkboxes, avatar-less chips", () => {
  const os = css("os.css");
  assert.match(os, /\.ov-brief \{[^}]*margin-bottom: 18px;/, "the Overview's quick actions sit 18px above the cards");
  assert.match(os, /:has\(\.cp-num \.reservoir\.tall\) \.cp-head \{ padding-right:/, "the hydration glass keeps clear of the day arrows");
  assert.match(os, /:where\(#view\) > :where\(:not\(h1[^)]*\) \+ \*\) \{ margin-top: 14px; \}/, "page sections never touch");
  assert.match(os, /\.chk > i:not\(\[style\]\) \{ display: none; \}/, "an empty swatch doesn't double the checkbox gap");
  assert.match(os, /\.kx-pp:not\(:has\(\.kx-av, \.prs-face, img\)\) \{ padding: 5px 15px; \}/, "\"Someone else\" gets even padding");
  assert.ok(!/\.cfl-an \{ margin-top: 0; \}/.test(os), "the cash flow analysis no longer sits flush under the grid");
});

test("people map: a circle's label sits far enough inside the ring to clear the names", async () => {
  const { mapLayout } = await import("../js/hq/people.js");
  const people = [{ id: "a", name: "Alex One", relation: "Best friend" }, { id: "b", name: "Bea Two", relation: "Colleague" }, { id: "c", name: "Cy Three", relation: "Family" }];
  const m = mapLayout(people, "2027-01-02");
  for (const s of m.sectors) {
    for (const n of m.nodes) {
      // the name is drawn 32px below its dot; keep every label at least 20px from every name
      const dx = Math.abs(s.lx - n.x), dy = Math.abs(s.ly - (n.y + 32));
      assert.ok(dx > 60 || dy >= 20, `label "${s.label}" (${s.lx},${s.ly}) too close to ${n.name}'s name (${n.x},${n.y + 32})`);
    }
  }
});
