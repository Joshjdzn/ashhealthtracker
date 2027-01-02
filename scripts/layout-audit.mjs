#!/usr/bin/env node
/* Layout audit: opens every page in sample mode at desktop (1440), tablet (1024) and phone (390) widths and reports
   what a person would see as broken spacing, not style preferences:

     covered   a control (button, link, field) with something else drawn on top of it, so it can't be clicked
     overlap   two boxes (with a border or a fill) overlapping that aren't nested, e.g. a glass drawn over day arrows
     touching  two separate boxes 0–5 px apart vertically or 0–3 px apart sideways, e.g. chips flush on a card
     small     a `small` line of its own shifted by the unit margin meant for "165 lb" (the People relation line)

   Closed sections (<details>), drawings (SVG), decorations (pointer-events: none, aria-hidden) and known intentional
   patterns (hairline tile strips, calendar grids, overlay buttons) are left out.

     node scripts/layout-audit.mjs                 every page, three widths; exit 1 if anything is found
     node scripts/layout-audit.mjs --routes a,b    only these pages
     node scripts/layout-audit.mjs --widths 390    only these widths
     node scripts/layout-audit.mjs --base URL      against a server already running (sample mode)
     node scripts/layout-audit.mjs --json out.json write every finding

   It starts its own server on a temporary data file (never your data). Part of the release checks (docs/DEPLOYMENT.md). */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
let base = opt("--base");
let playwright;
try { playwright = await import("playwright"); } catch {
  try { playwright = createRequire(join(process.cwd(), "x.js"))("playwright"); } catch { console.error("Playwright isn't installed here."); process.exit(2); }
}
const { chromium } = playwright.default || playwright;
const { DEPARTMENTS, GLOBAL_PAGES } = await import("../js/hq/depts.js");
const ALL = [...new Set([...DEPARTMENTS.flatMap((d) => (d.pages || []).map((p) => p.id)), ...GLOBAL_PAGES.map((p) => p.id)])];
const ROUTES = opt("--routes") ? opt("--routes").split(",") : ALL;
const WIDTHS = (opt("--widths") || "1440,1024,390").split(",").map(Number);

// intentional: tiles joined by hairlines, calendar and heatmap grids, day strips, list rows separated by design
const ALLOWED = ["rv-c", "mcell", "cw-col", "cw-ev", "cchip", "jc-d", "cell", "hc", "pd", "tx", "wdr-pbtn", "wdr-ph", "hq-chip", "orx-chip", "orx-basis", "cmt-b"];
const allowed = (s) => {
  const t = s.replace(/"[^"]*"/g, "");
  if (/^(li|i) [↔↕] (li|i) /.test(t)) return true; // bare list dots and chart bars
  const classes = new Set([...t.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]));
  return ALLOWED.some((c) => classes.has(c));
};

let server = null, dir = null;
async function startServer() {
  dir = mkdtempSync(join(tmpdir(), "ash-layout-"));
  const port = 45000 + Math.floor(Math.random() * 2000);
  server = spawn(process.execPath, ["server.mjs"], { cwd: root, env: { ...process.env, DATA_FILE: join(dir, "data.json"), PORT: String(port), DATABASE_URL: "", DATABASE_PRIVATE_URL: "", POSTGRES_URL: "", DATABASE_PUBLIC_URL: "", APP_PASSWORD: "", ASH_JOBS: "0" }, stdio: "ignore" });
  const url = `http://localhost:${port}`;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${url}/api/state`)).ok) return url; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 150)); }
  throw new Error("The server didn't start");
}
const stop = () => { server?.kill(); server = null; if (dir) rmSync(dir, { recursive: true, force: true }); dir = null; };
process.on("exit", stop);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130));

function measure() {
  const view = document.querySelector("#view");
  if (!view) return { covered: [], overlap: [], touching: [], small: [] };
  for (const el of document.querySelectorAll("body *")) { const cs = getComputedStyle(el); if (cs.position === "fixed" && !el.contains(view)) el.style.visibility = "hidden"; }
  const inClosed = (el) => { for (let d = el.closest("details:not([open])"); d; d = d.parentElement?.closest("details:not([open])")) { const sm = d.querySelector(":scope > summary"); if (!sm || !sm.contains(el)) return true; } return false; };
  const vis = (el) => { if (inClosed(el)) return null; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return null; const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) return null; return r; };
  const name = (el) => { let s = el.tagName.toLowerCase(); const c = [...el.classList].slice(0, 3).join("."); if (c) s += `.${c}`; const t = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 28); return t ? `${s} "${t}"` : s; };
  const covered = [];
  for (const el of view.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [data-act]")) {
    if (el.closest("svg")) continue;
    const r = vis(el); if (!r) continue;
    let clipped = false;
    for (let a = el.parentElement; a && a !== view; a = a.parentElement) { const cs = getComputedStyle(a); if (/(hidden|auto|scroll|clip)/.test(cs.overflow + cs.overflowX + cs.overflowY)) { const ar = a.getBoundingClientRect(); if (r.right > ar.right + 1 || r.left < ar.left - 1 || r.bottom > ar.bottom + 1 || r.top < ar.top - 1) { clipped = true; break; } } }
    if (clipped) continue;
    for (const [x, y] of [[r.left + r.width / 2, r.top + r.height / 2], [r.left + r.width * 0.3, r.top + r.height / 2], [r.left + r.width * 0.7, r.top + r.height / 2]]) {
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || el.contains(top) || top.contains(el)) continue;
      covered.push(`${name(el)} under ${name(top)}`); break;
    }
  }
  const boxes = [];
  for (const el of view.querySelectorAll("*")) {
    const r = vis(el); if (!r || r.width < 16 || r.height < 16) continue;
    const cs = getComputedStyle(el);
    if (el.closest("svg, canvas, .cp-bar, .vessel, .reservoir, .tabs, [role=radiogroup], [role=tablist], .seg, .kx-seg")) continue;
    if (cs.pointerEvents === "none" || el.closest("[aria-hidden=true]")) continue;
    const sides = ["Top", "Right", "Bottom", "Left"].map((s) => parseFloat(cs[`border${s}Width`]) > 0 && !/rgba\([^)]*,\s*0\)|transparent/.test(cs[`border${s}Color`]));
    const filled = !/rgba\([^)]*,\s*0\)|transparent/.test(cs.backgroundColor) || cs.backgroundImage !== "none";
    if (!(sides.every(Boolean) || filled)) continue;
    if (["span", "i", "b", "em"].includes(el.tagName.toLowerCase()) && r.width < 40) continue;
    boxes.push({ el, r });
  }
  const overlap = [], touching = [];
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < boxes.length; j++) {
    if (i === j) continue;
    const A = boxes[i], B = boxes[j];
    if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
    const hx = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), vy = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
    if (hx > 6 && vy > 6) { if (j > i) overlap.push(`${name(A.el)} ∩ ${name(B.el)}`); continue; }
    if (hx > 8 && B.r.top >= A.r.bottom - 1 && B.r.top - A.r.bottom < 6 && A.el.parentElement !== B.el.parentElement) touching.push(`${name(A.el)} ↕ ${name(B.el)} (${(B.r.top - A.r.bottom).toFixed(0)} px)`);
    if (vy > 8 && B.r.left >= A.r.right - 1 && B.r.left - A.r.right < 4) touching.push(`${name(A.el)} ↔ ${name(B.el)} (${(B.r.left - A.r.right).toFixed(0)} px)`);
  }
  const small = [];
  for (const s of view.querySelectorAll("small")) {
    if (!vis(s) || parseFloat(getComputedStyle(s).marginLeft) === 0) continue;
    const p = s.parentElement, prev = s.previousElementSibling;
    // a line of its own: it starts below what comes before it (not a count or unit beside a label)
    const sr = s.getBoundingClientRect(), pr = prev?.getBoundingClientRect();
    const ownLine = !!pr && pr.height > 0 && sr.top >= pr.bottom - 1 && (s.previousSibling === prev || !(s.previousSibling?.textContent || "").trim());
    if (ownLine) small.push(`${name(p)} > small "${s.textContent.trim().slice(0, 24)}"`);
  }
  return { covered: [...new Set(covered)], overlap: [...new Set(overlap)], touching: [...new Set(touching)], small: [...new Set(small)] };
}

if (!base) base = await startServer();
const b = await chromium.launch();
const found = [];
for (const w of WIDTHS) {
  const p = await b.newPage({ viewport: { width: w, height: 900 }, colorScheme: "dark" });
  await p.goto(`${base}/#/overview`, { waitUntil: "networkidle" });
  for (const r of ROUTES) {
    await p.setViewportSize({ width: w, height: 900 });
    await p.evaluate((r) => { location.hash = `#/${r}`; scrollTo(0, 0); }, r);
    await p.waitForTimeout(700);
    const h = await p.evaluate(() => Math.min(9000, document.documentElement.scrollHeight));
    await p.setViewportSize({ width: w, height: Math.max(900, h) });
    await p.waitForTimeout(900); // entrance animations settle
    const res = await p.evaluate(measure);
    for (const [kind, list] of Object.entries(res)) for (const s of list) if (!(kind !== "covered" && allowed(s))) found.push({ w, r, kind, s });
  }
  await p.close();
}
await b.close();
if (opt("--json")) writeFileSync(opt("--json"), JSON.stringify(found, null, 1));
for (const f of found) console.log(`${f.w} #/${f.r} ${f.kind}: ${f.s}`);
console.log(found.length ? `\n${found.length} layout problem${found.length === 1 ? "" : "s"} on ${new Set(found.map((f) => `${f.w} ${f.r}`)).size} page views.` : `No layout problems on ${ROUTES.length} pages × ${WIDTHS.length} widths.`);
process.exit(found.length ? 1 : 0);
