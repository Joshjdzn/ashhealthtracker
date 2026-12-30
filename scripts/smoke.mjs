#!/usr/bin/env node
/* A browser smoke test for the whole site, runnable anywhere Playwright is
   installed (no GitHub, no CI, no account needed):

     node scripts/smoke.mjs                 sample mode, every page
     node scripts/smoke.mjs --large         also a large real-looking dataset
     node scripts/smoke.mjs --connected     with invented connected accounts (mail, calendar, bank)
     node scripts/smoke.mjs --base URL      against a server already running
     node scripts/smoke.mjs --shots DIR     save a screenshot of every page

   It starts its own server on a temporary data file (never your data), opens
   every page at desktop (1440), laptop (1280) and phone (360, 390, 430) widths in the
   dark and light themes, and fails if a page throws, logs an error, scrolls
   sideways, or draws no heading. It also runs a few interactions (quick add,
   the ⌘K palette, a record form, the theme switch) and reports how long
   each page takes to draw.

   --large writes 5,000 transactions, 1,500 events, 3,000 time entries,
   800 tasks and 400 journal entries into the temporary file before the
   server starts, to check pages stay quick with years of records.

   Exit code: 0 when everything passed, 1 when something failed, 2 when
   Playwright isn't available. */

import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const LARGE = args.includes("--large");
const CONNECTED = args.includes("--connected");
const SHOTS = opt("--shots");
let base = opt("--base");

let playwright;
try { playwright = await import("playwright"); } catch {
  try { playwright = createRequire(join(process.cwd(), "x.js"))("playwright"); } catch {
    console.error("Playwright isn't installed here. Install it with:\n  npm i -D playwright && npx playwright install chromium\nthen run this again.");
    process.exit(2);
  }
}
const { chromium, devices } = playwright.default || playwright;

const { DEPARTMENTS, GLOBAL_PAGES } = await import("../js/hq/depts.js");
const ROUTES = [...new Set([...DEPARTMENTS.flatMap((d) => (d.pages || []).map((p) => p.id)), ...GLOBAL_PAGES.map((p) => p.id)])];

/* ── a large dataset, written straight into the temporary data file ── */
async function largeDoc() {
  const { cleanRecord } = await import("../js/hq/records.js");
  const items = {};
  const put = (kind, raw) => { const r = cleanRecord(kind, raw); if (r) (items[kind] ||= {})[r.id] = r; };
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  const pick = (a, i) => a[i % a.length];
  put("account", { id: "lg_chk", name: "Checking", type: "checking", currency: "USD", balances: [{ date: day(0), amount: 4200 }, { date: day(400), amount: 3100 }] });
  put("account", { id: "lg_sav", name: "Savings", type: "savings", currency: "USD", balances: [{ date: day(0), amount: 18000 }, { date: day(700), amount: 9000 }] });
  const cats = ["Groceries", "Dining", "Transport", "Utilities", "Shopping", "Health", "Travel", "Subscriptions"];
  const shops = ["Market Hall", "Corner Cafe", "Metro Card", "City Power", "Bookshop", "Pharmacy", "Airline", "Streaming Co"];
  for (let i = 0; i < 5000; i++) put("txn", { id: `lg_tx${i}`, date: day(i % 730), amount: -(5 + ((i * 37) % 180)), kind: "expense", accountId: "lg_chk", category: pick(cats, i), merchant: pick(shops, i), catBy: "you" });
  for (let i = 0; i < 24; i++) put("txn", { id: `lg_pay${i}`, date: day(i * 30 + 1), amount: 5200, kind: "income", accountId: "lg_chk", category: "Salary", merchant: "Payroll" });
  for (let i = 0; i < 1500; i++) put("event", { id: `lg_ev${i}`, title: `Meeting ${i}`, start: day(i % 365 - 30), startTime: `${String(8 + (i % 9)).padStart(2, "0")}:00`, endTime: `${String(9 + (i % 9)).padStart(2, "0")}:00`, category: pick(["Meetings", "Strategic work", "Admin"], i), status: "confirmed" });
  put("event", { id: "lg_rep", title: "Stand-up", start: day(300), startTime: "09:30", endTime: "09:45", recur: { freq: "weekly", interval: 1, days: [1, 2, 3, 4, 5] }, status: "confirmed" });
  for (let i = 0; i < 3000; i++) {
    const d = day(i % 400), h = 8 + (i % 8);
    put("timeentry", { id: `lg_te${i}`, start: new Date(`${d}T${String(h).padStart(2, "0")}:00:00`).toISOString(), end: new Date(`${d}T${String(h).padStart(2, "0")}:50:00`).toISOString(), category: "", focus: i % 3 === 0 });
  }
  for (let i = 0; i < 800; i++) put("task", { id: `lg_t${i}`, title: `Task number ${i}`, status: i % 4 === 0 ? "done" : "open", priority: pick(["low", "medium", "high"], i), due: day(i % 90 - 45), completedAt: i % 4 === 0 ? new Date().toISOString() : undefined });
  for (let i = 0; i < 400; i++) put("journal", { id: `lg_j${i}`, date: day(i), mode: "free", body: `Entry ${i}. A few lines about the day.`, tags: [pick(["work", "family", "health"], i)] });
  return { days: {}, meta: {}, items };
}

/* ── the server ── */
let server = null, dir = null;
async function startServer() {
  dir = mkdtempSync(join(tmpdir(), "ash-smoke-"));
  const file = join(dir, "data.json");
  if (LARGE) writeFileSync(file, JSON.stringify(await largeDoc()));
  const port = 43000 + Math.floor(Math.random() * 2000);
  server = spawn(process.execPath, ["server.mjs"], { cwd: root, env: { ...process.env, DATA_FILE: file, PORT: String(port), DATABASE_URL: "", DATABASE_PRIVATE_URL: "", POSTGRES_URL: "", DATABASE_PUBLIC_URL: "", APP_PASSWORD: "" }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  server.stdout.on("data", (d) => { log += d; });
  server.stderr.on("data", (d) => { log += d; });
  const url = `http://localhost:${port}`;
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${url}/api/state`)).ok) return url; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`The server didn't start:\n${log}`);
}
function stopServer() {
  server?.kill();
  server = null;
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
}
// also when interrupted (Ctrl+C, a closed pipe): never leave a server or temp files behind
process.on("exit", stopServer);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(130));

/* ── --connected: invented accounts through the real connectors, so Inbox, Calendar, Portfolio and the
   Action Center draw with synced data. Never a real account. */
async function connect(url) {
  const post = async (path, body) => (await fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const g = await post("/api/connections/synthetic", { preset: "personal" });
  await post(`/api/connections/${g.id}/sync`, {});
  const f = await post("/api/connections/simplefin", { synthetic: true });
  await fetch(`${url}/api/connections/${f.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ services: { finance: { options: { map: { "ACT-chk": "new", "ACT-card": "new", "ACT-brk": "skip", "ACT-pending": "skip" }, since: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10) } } } }) });
  await post(`/api/connections/${f.id}/sync`, {});
  await fetch(`${url}/api/items/autorule/ru_smoke`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "ru_smoke", name: "Receipts", on: true, trigger: "mail", conds: [{ field: "subject", op: "contains", value: "order" }], acts: [{ type: "mail.cat", value: "receipts" }] }) });
  console.log("  connected: a synthetic mailbox and calendar, an invented bank, one rule");
}

/* ── the checks ── */
const failures = [];
const fail = (where, what) => failures.push(`${where}: ${what}`);
const IGNORE = /fonts\.(googleapis|gstatic)\.com|ERR_INTERNET_DISCONNECTED|favicon/;

async function pass(browser, { width, theme }) {
  const phone = width < 600;
  const ctx = await browser.newContext(phone ? { ...devices["iPhone 13"], viewport: { width, height: 844 }, reducedMotion: "reduce" } : { viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((t) => { try { localStorage.setItem("ash-theme", t); } catch { /* */ } }, theme);
  const page = await ctx.newPage();
  const tag = `${width} ${theme}`;
  let current = "boot";
  page.on("pageerror", (e) => fail(`${tag} #/${current}`, `page error: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) fail(`${tag} #/${current}`, `console: ${m.text().slice(0, 160)}`); });
  await page.goto(`${base}/#/overview`, { waitUntil: "networkidle" });
  const times = [];
  for (const r of ROUTES) {
    current = r;
    const t = await page.evaluate(async (r) => {
      const t0 = performance.now();
      location.hash = `#/${r}`;
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      return performance.now() - t0;
    }, r);
    await page.waitForTimeout(120);
    times.push([r, Math.round(t)]);
    const o = await page.evaluate(() => ({
      wide: document.documentElement.scrollWidth > innerWidth + 1,
      heading: !!document.querySelector("#view h1, #view .ob-hi"),
      theme: document.documentElement.dataset.theme,
    }));
    if (o.wide) fail(`${tag} #/${r}`, "scrolls sideways");
    if (!o.heading) fail(`${tag} #/${r}`, "no heading drawn");
    if (o.theme !== theme) fail(`${tag} #/${r}`, `theme is ${o.theme}`);
    if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${width}_${theme}_${r}.png`) }); }
  }
  await ctx.close();
  return times;
}

async function interactions(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => fail("interactions", `page error: ${e.message}`));
  await page.goto(`${base}/#/overview`, { waitUntil: "networkidle" });
  // quick add
  await page.click('[data-act="quick"]').catch(() => fail("quick add", "no button"));
  if (!(await page.$eval("#quickdlg", (d) => d.open).catch(() => false))) fail("quick add", "didn't open");
  await page.keyboard.press("Escape");
  // the palette finds pages, and searching every record stays quick
  await page.keyboard.press("Control+k");
  await page.keyboard.type("wealth");
  await page.waitForTimeout(200);
  if (!(await page.$$eval(".pal-item", (e) => e.length).catch(() => 0))) fail("palette", "no results for 'wealth'");
  const searchMs = await page.evaluate(async () => {
    const input = document.querySelector("#palette input");
    const t0 = performance.now();
    for (const q of ["m", "me", "mee", "meet", "meeting 1"]) { input.value = q; input.dispatchEvent(new Event("input", { bubbles: true })); }
    await new Promise((r) => requestAnimationFrame(r));
    return (performance.now() - t0) / 5;
  });
  console.log(`  palette search: ${searchMs.toFixed(1)}ms per keystroke`);
  if (searchMs > 100) fail("palette", `search takes ${Math.round(searchMs)}ms per keystroke`);
  await page.keyboard.press("Escape");
  if (await page.$eval("#palette", (d) => d.open)) fail("palette", "Escape didn't close it");
  // a record form opens and closes
  await page.goto(`${base}/#/tasks`, { waitUntil: "networkidle" });
  await page.click('[data-act="hq-new"][data-kind="task"]').catch(() => fail("task form", "no New task button"));
  if (!(await page.$eval("#paneldlg", (d) => d.open).catch(() => false))) fail("task form", "didn't open");
  await page.keyboard.press("Escape");
  // the theme switch
  await page.goto(`${base}/#/settings`, { waitUntil: "networkidle" });
  await page.click('[data-act="theme-set"][data-v="light"]');
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "light") fail("theme", "Light didn't apply");
  await page.click('[data-act="theme-set"][data-v="dark"]');
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "dark") fail("theme", "Dark didn't apply");
  await ctx.close();
}

let code = 0;
try {
  if (!base) base = await startServer();
  if (CONNECTED) await connect(base);
  console.log(`Smoke test against ${base}${LARGE ? " with the large dataset" : ""}: ${ROUTES.length} pages`);
  if (LARGE) {
    const lib = (await (await fetch(`${base}/api/state`)).json()).library || {};
    const n = (k) => (lib[`${k}s`] || []).length;
    console.log(`  loaded ${n("txn")} transactions, ${n("event")} events, ${n("timeentry")} time entries, ${n("task")} tasks, ${n("journal")} journal entries`);
    if (n("txn") < 5000) fail("large dataset", "didn't load");
  }
  const browser = await chromium.launch();
  // phones: the small (360), common (390) and large (430) widths
  const passes = [{ width: 1440, theme: "dark" }, { width: 1280, theme: "light" }, { width: 390, theme: "dark" }, { width: 390, theme: "light" }, { width: 360, theme: "light" }, { width: 430, theme: "dark" }];
  for (const p of passes) {
    const t0 = Date.now();
    const times = await pass(browser, p);
    const slow = [...times].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r, ms]) => `${r} ${ms}ms`).join(", ");
    const median = [...times].map((x) => x[1]).sort((a, b) => a - b)[Math.floor(times.length / 2)];
    console.log(`  ${String(p.width).padStart(4)} ${p.theme.padEnd(5)} ${((Date.now() - t0) / 1000).toFixed(1)}s · median draw ${median}ms · slowest ${slow}`);
  }
  await interactions(browser);
  await browser.close();
  if (failures.length) {
    code = 1;
    console.log(`\n${failures.length} problem${failures.length === 1 ? "" : "s"}:`);
    for (const f of [...new Set(failures)]) console.log(`  ✗ ${f}`);
  } else console.log("\nAll pages passed.");
} catch (err) {
  code = 1;
  console.error(err);
} finally {
  stopServer();
}
process.exit(code);
