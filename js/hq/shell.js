/* ──────────────────────────────────────────────────────────────────────────
   The Ash HQ shell: the navigation around every page.

     rail(ctx)        desktop: the departments, the current one opened up to
                      its pages; on a phone the same markup is the "More" sheet
     quick            the + sheet of quick actions (only ones that exist)
     palette          ⌘K / Ctrl+K / "/" — jump to any page, run an action, or
                      find a record (tasks, events, notes, books, goals…)

   Keyboard: ⌘K or / opens the palette, Q opens quick add, G then a letter
   jumps to a department (O overview, H health, A appearance, T time, M mind,
   W wealth, L lifestyle, G goals), Esc closes whatever's open.
   ────────────────────────────────────────────────────────────────────────── */
import { esc } from "../charts.js";
import { icon } from "./icons.js";
import { DEPARTMENTS, GLOBAL_PAGES, deptOf, visibleDepts } from "./depts.js";
import { R, H, list } from "./registry.js";
import { hqOf, KINDS, SENSITIVE_GROUPS } from "./records.js";

/* ── the rail ──────────────────────────────────────────────────────────── */

export function rail(ctx) {
  const page = ctx.page;
  const cur = deptOf(page);
  const hq = hqOf(ctx.state);
  const depts = visibleDepts(hq).map((d) => {
    const on = cur?.id === d.id;
    const sub = on && d.pages.length > 1 ? `<div class="r-sub">${d.pages.map((p) => `<a href="#/${p.id}" data-page="${p.id}" class="${p.id === page ? "on" : ""}"${p.id === page ? ' aria-current="page"' : ""}><span class="nl">${esc(p.label)}</span>${p.count ? `<span class="navcount" id="${p.count}"></span>` : ""}</a>`).join("")}</div>`
      : d.pages.filter((p) => p.count).map((p) => `<span class="navcount" id="${p.count}" hidden></span>`).join("");
    return `<div class="r-dept${on ? " on" : ""}" style="--acc:var(--a-${d.accent})">
      <a class="r-head" href="#/${d.home}" data-page="${d.home}"${on && page === d.home ? ' aria-current="page"' : ""}>${icon(d.icon)}<span class="nl">${esc(d.name)}</span>${on ? "" : `<span class="r-blurb">${esc(d.blurb)}</span>`}</a>
      ${sub}
    </div>`;
  }).join("");
  return `<div class="brandrow">
      <a class="mark" href="#/overview" aria-label="Ash HQ — overview">ASH<span>/</span>HQ</a>
      <a class="bell${page === "notifications" ? " on" : ""}" href="#/notifications" data-page="notifications" aria-label="Notifications" title="Notifications">${icon("bell")}<span class="bellcount" id="bellcount" hidden></span></a>
    </div>
    <button type="button" class="r-search" data-act="palette">${icon("search")}<span>Search or jump to…</span><kbd>${/Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "") ? "⌘K" : "Ctrl K"}</kbd></button>
    <nav class="r-depts" aria-label="Departments">${depts}</nav>
    <div class="r-foot">
      <button type="button" class="logbtn r-quick" data-act="quick"><span class="plus" aria-hidden="true">${icon("plus")}</span><span class="lb-t"><b>Quick add</b><em>log, capture, start</em></span></button>
      <a class="settings-link${page === "settings" ? " on" : ""}" href="#/settings" data-page="settings">${icon("gear")}Settings</a>
      <div class="live stale" id="syncpill"><span class="pulse"></span><span>Apple Health</span></div>
    </div>`;
}

/* ── quick actions ─────────────────────────────────────────────────────── */

const quickDlg = () => document.getElementById("quickdlg");

export function openQuick() {
  const ctx = H.ctx();
  const hq = hqOf(ctx.state);
  const items = R.quick.filter((q) => (!q.dept || hq.departments[q.dept] !== false) && (!q.when || q.when(ctx)));
  const dlg = quickDlg();
  dlg.innerHTML = `<div class="qk">
    <header><div><div class="eyebrow">Quick add</div><h2>What would you like to do?</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="qk-grid">${items.map((q) => `<button type="button" class="qk-item" style="--acc:var(--a-${deptAccent(q.dept)})" data-quick="${q.id}">${icon(q.icon)}<span>${esc(q.label)}</span></button>`).join("")}</div>
  </div>`;
  if (!dlg.open) dlg.showModal();
}
const deptAccent = (id) => DEPARTMENTS.find((d) => d.id === id)?.accent || "overview";

function runQuick(id) {
  const q = R.quick.find((x) => x.id === id);
  if (!q) return;
  quickDlg().close();
  if (q.href) { location.hash = q.href; return; }
  H.runAct(q.act, q.data || {});
}

/* ── the command palette ───────────────────────────────────────────────── */

const palDlg = () => document.getElementById("palette");
let palItems = [];
let palSel = 0;

/** Everything the palette can find: pages, actions, then records. */
function index(ctx) {
  const hq = hqOf(ctx.state);
  const out = [];
  for (const d of visibleDepts(hq)) for (const p of d.pages) out.push({ type: "page", dept: d, label: p.label === "Dashboard" ? d.name : p.label, sub: d.name, icon: p.icon, href: `#/${p.id}`, words: `${p.label} ${d.name} ${d.blurb}` });
  for (const p of GLOBAL_PAGES) out.push({ type: "page", dept: null, label: p.label, sub: "Ash HQ", icon: p.icon, href: `#/${p.id}`, words: p.label });
  for (const q of R.quick) if (!q.dept || hq.departments[q.dept] !== false) out.push({ type: "action", dept: DEPARTMENTS.find((d) => d.id === q.dept), label: q.label, sub: "Action", icon: q.icon, quick: q.id, words: `${q.label} ${q.words || ""}` });
  const sensitiveOk = hq.privacy.searchSensitive;
  const add = (kind, title, sub, href, words, ico) => {
    const def = KINDS[kind];
    if (def?.sensitive && !sensitiveOk) return;
    out.push({ type: "record", dept: DEPARTMENTS.find((d) => d.id === def?.dept), label: title, sub, icon: ico, href, words, rk: kind });
  };
  const st = ctx.state;
  for (const t of list(st, "task")) add("task", t.title, `Task${t.due ? ` · due ${t.due}` : ""}${t.status === "done" ? " · done" : ""}`, `#/tasks?open=${t.id}`, `${t.title} ${t.notes || ""} ${t.category || ""} ${(t.tags || []).join(" ")}`, "tasks");
  for (const e of list(st, "event")) add("event", e.title, `Event · ${e.start}${e.startTime ? ` ${e.startTime}` : ""}`, `#/calendar?date=${e.start}`, `${e.title} ${e.location || ""} ${e.notes || ""} ${e.category || ""}`, "calendar");
  for (const n of list(st, "note")) add("note", n.title, `Note${n.kind !== "note" ? ` · ${n.kind}` : ""}`, `#/learning?note=${n.id}`, `${n.title} ${n.body || ""} ${(n.tags || []).join(" ")}`, "bulb");
  for (const t of list(st, "topic")) add("topic", t.name, `Learning · ${t.kind}`, `#/learning?topic=${t.id}`, `${t.name} ${t.description || ""}`, "bulb");
  for (const b of list(st, "book")) out.push({ type: "record", dept: DEPARTMENTS.find((d) => d.id === "mind"), label: b.title, sub: `Book${b.author ? ` · ${b.author}` : ""}`, icon: "book", href: "#/reading", words: `${b.title} ${b.author || ""}` });
  for (const g of list(st, "goal")) add("goal", g.title, `Goal · ${g.status}`, `#/goals?open=${g.id}`, `${g.title} ${g.description || ""} ${g.motivation || ""}`, "goals");
  for (const h of list(st, "habit")) add("habit", h.title, "Habit", "#/habits", h.title, "repeat");
  for (const c of list(st, "chore")) add("chore", c.title, `Home care${c.area ? ` · ${c.area}` : ""}`, "#/home", `${c.title} ${c.area || ""}`, "home");
  for (const a of list(st, "asset")) add("asset", a.name, `Home · ${a.category}`, "#/home", `${a.name} ${a.brand || ""} ${a.model || ""}`, "home");
  for (const s of list(st, "supply")) add("supply", s.name, "Supply", "#/supplies", `${s.name} ${s.category || ""}`, "box");
  for (const r of list(st, "renewal")) add("renewal", r.title, `Admin${r.due ? ` · ${r.due}` : ""}`, "#/admin", `${r.title} ${r.provider || ""} ${r.type}`, "file");
  for (const t of list(st, "trip")) add("trip", t.name, `Trip${t.start ? ` · ${t.start}` : ""}`, `#/travel?open=${t.id}`, `${t.name} ${t.destination || ""} ${t.notes || ""}`, "plane");
  for (const p of list(st, "person")) add("person", p.name, `Person${p.relation ? ` · ${p.relation}` : ""}`, "#/people", `${p.name} ${p.relation || ""} ${p.notes || ""}`, "people");
  for (const x of list(st, "experience")) add("experience", x.title, `Experience · ${x.status}`, "#/people", `${x.title} ${x.place || ""}`, "people");
  for (const dc of list(st, "decision")) add("decision", dc.title, `Decision${dc.date ? ` · ${dc.date}` : ""}`, `#/decisions?open=${dc.id}`, `${dc.title} ${dc.context || ""} ${dc.chosen || ""}`, "decision");
  for (const j of list(st, "journal")) add("journal", j.title || `Journal · ${j.date}`, `Journal · ${j.date}`, `#/journal?open=${j.id}`, `${j.title || ""} ${j.body || ""} ${(j.answers || []).map((a) => a.answer).join(" ")} ${(j.tags || []).join(" ")}`, "journal");
  for (const a of list(st, "account")) add("account", a.name, `Account · ${a.type}`, "#/accounts", `${a.name} ${a.institution || ""}`, "wallet");
  for (const t of list(st, "txn").slice(-3000)) add("txn", t.merchant || t.category || "Transaction", `${t.date} · ${t.amount}`, `#/transactions?q=${encodeURIComponent(t.merchant || "")}`, `${t.merchant || ""} ${t.category || ""} ${t.note || ""}`, "receipt");
  for (const b of list(st, "bill")) add("bill", b.name, `Bill${b.due ? ` · ${b.due}` : ""}`, "#/budget", b.name, "receipt");
  for (const l of list(st, "leverage")) add("leverage", l.name, `Leverage · ${l.type}`, "#/leverage", `${l.name} ${l.notes || ""}`, "leverage");
  return out;
}

function score(item, words) {
  const hay = `${item.label} ${item.words || ""}`.toLowerCase();
  const label = item.label.toLowerCase();
  let s = 0;
  for (const w of words) {
    if (!hay.includes(w)) return -1;
    s += label.startsWith(w) ? 6 : label.includes(w) ? 3 : 1;
  }
  return s + (item.type === "page" ? 2 : item.type === "action" ? 1 : 0);
}

function drawPalette() {
  const dlg = palDlg();
  const q = dlg.querySelector("input").value.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const all = index(H.ctx());
  palItems = words.length
    ? all.map((it) => [score(it, words), it]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]).slice(0, 40).map(([, it]) => it)
    : all.filter((it) => it.type !== "record").slice(0, 60);
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  const groups = { page: "Go to", action: "Actions", record: "Records" };
  let last = "";
  dlg.querySelector(".pal-list").innerHTML = palItems.length ? palItems.map((it, i) => {
    const head = it.type !== last ? `<li class="pal-g">${groups[it.type]}</li>` : "";
    last = it.type;
    return `${head}<li><button type="button" class="pal-item${i === palSel ? " sel" : ""}" data-pal="${i}" style="--acc:var(--a-${it.dept?.accent || "overview"})">${icon(it.icon || "spark")}<span class="pl">${esc(it.label)}</span><span class="ps">${esc(it.sub || "")}</span></button></li>`;
  }).join("") : `<li class="pal-none">Nothing matches “${esc(q)}”.${!hqOf(H.state()).privacy.searchSensitive ? " Journals and finances are left out of search (Settings → Privacy & data)." : ""}</li>`;
  dlg.querySelector(".pal-item.sel")?.scrollIntoView({ block: "nearest" });
}

export function openPalette(initial = "") {
  const dlg = palDlg();
  dlg.innerHTML = `<div class="pal">
    <label class="pal-in">${icon("search")}<input type="search" placeholder="Jump to a page, run an action, or find anything…" aria-label="Search Ash HQ" value="${esc(initial)}" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></label>
    <ul class="pal-list" role="listbox"></ul>
    <div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>Q</kbd> quick add · <kbd>G</kbd> then a letter: department</span></div>
  </div>`;
  palSel = 0;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector("input").focus();
  drawPalette();
}

function choose(i) {
  const it = palItems[i];
  if (!it) return;
  palDlg().close();
  if (it.quick) runQuick(it.quick);
  else if (it.href) {
    const [path, qs] = it.href.split("?");
    H.setRouteParams(qs ? Object.fromEntries(new URLSearchParams(qs)) : {});
    if (location.hash === path) H.render(); else location.hash = path;
  }
}

/* ── wiring ────────────────────────────────────────────────────────────── */

const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const GO = { o: "overview", h: "today", a: "grooming", t: "time", m: "mind", w: "wealth", l: "lifestyle", g: "goals" };
let goPending = 0;

export function initShell() {
  const pal = palDlg(), qk = quickDlg();
  pal.addEventListener("input", (e) => { if (e.target.matches("input")) { palSel = 0; drawPalette(); } });
  pal.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { palSel = Math.min(palItems.length - 1, palSel + 1); drawPalette(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { palSel = Math.max(0, palSel - 1); drawPalette(); e.preventDefault(); }
    else if (e.key === "Enter") { choose(palSel); e.preventDefault(); }
  });
  pal.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pal]");
    if (b) choose(Number(b.dataset.pal));
    else if (e.target === pal) pal.close();
  });
  qk.addEventListener("click", (e) => {
    const b = e.target.closest("[data-quick]");
    if (b) runQuick(b.dataset.quick);
    else if (e.target === qk || e.target.closest("[data-close]")) qk.close();
  });
  addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); pal.open ? pal.close() : openPalette(); return; }
    if (typing(document.activeElement) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
    const k = e.key.toLowerCase();
    if (goPending && Date.now() - goPending < 1200 && GO[k]) { goPending = 0; location.hash = `#/${GO[k]}`; e.preventDefault(); return; }
    goPending = 0;
    if (e.key === "/") { e.preventDefault(); openPalette(); }
    else if (k === "q") { e.preventDefault(); openQuick(); }
    else if (k === "g") goPending = Date.now();
  });
  R.acts.palette = () => { openPalette(); return false; };
  R.acts.quick = () => { openQuick(); return false; };
}

export { SENSITIVE_GROUPS };
