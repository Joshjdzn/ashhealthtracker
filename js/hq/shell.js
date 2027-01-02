/* ──────────────────────────────────────────────────────────────────────────
   The Ash HQ shell: the navigation around every page.

     rail(ctx)        desktop: the departments, the current one opened up to
                      its pages; on a phone the same markup is the "More" sheet
     quick            the + sheet of quick actions (only ones that exist)
     palette          ⌘K / Ctrl+K / "/" — jump to any page, run an action, or
                      find a record (tasks, events, notes, books, goals…)

   Keyboard: ⌘K or / opens the palette, Q opens quick add, G then a letter (C calendar, N Action Center, S search)
   jumps to a department (O overview, H health, A appearance, T time, M mind,
   W wealth, L lifestyle, G goals), Esc closes whatever's open.
   ────────────────────────────────────────────────────────────────────────── */
import { esc } from "../charts.js";
import { icon } from "./icons.js";
import { DEPARTMENTS, GLOBAL_PAGES, deptOf, visibleDepts } from "./depts.js";
import { R, H, list } from "./registry.js";
import { hqOf, KINDS, SENSITIVE_GROUPS } from "./records.js";
import { captureBox, mountCapture } from "./captureview.js";
import { activeMode, quickFor } from "./modes.js";

/* ── the rail ──────────────────────────────────────────────────────────── */

export function rail(ctx) {
  const page = ctx.page;
  const cur = deptOf(page);
  const hq = hqOf(ctx.state);
  const depts = visibleDepts(hq).map((d) => {
    const on = cur?.id === d.id;
    const sub = on && d.pages.length > 1 ? `<div class="r-sub">${d.pages.filter((p) => !p.hidden || p.id === page).map((p) => `<a href="#/${p.id}" data-page="${p.id}" class="${p.id === page ? "on" : ""}"${p.id === page ? ' aria-current="page"' : ""}><span class="nl">${esc(p.label)}</span>${p.count ? `<span class="navcount" id="${p.count}"></span>` : ""}</a>`).join("")}</div>`
      : d.pages.filter((p) => p.count).map((p) => `<span class="navcount" id="${p.count}" hidden></span>`).join("");
    return `<div class="r-dept${on ? " on" : ""}" style="--acc:var(--a-${d.accent})">
      <a class="r-head" href="#/${d.home}" data-page="${d.home}" title="${esc(`${d.name}: ${d.blurb}`)}"${on && page === d.home ? ' aria-current="page"' : ""}>${icon(d.icon)}<span class="nl">${esc(d.name)}</span>${on ? "" : `<span class="r-blurb">${esc(d.blurb)}</span>`}</a>
      ${sub}
    </div>`;
  }).join("");
  return `<div class="brandrow">
      <a class="mark" href="#/overview" aria-label="Ash HQ — overview">ASH<span>/</span>HQ</a>
      <a class="bell${page === "notifications" ? " on" : ""}" href="#/notifications" data-page="notifications" aria-label="Notifications" title="Notifications">${icon("bell")}<span class="bellcount" id="bellcount" hidden></span></a>
    </div>
    <button type="button" class="r-search" data-act="palette">${icon("search")}<span>Search or jump to…</span><kbd>${/Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "") ? "⌘K" : "Ctrl K"}</kbd></button>
    <a class="r-act${page === "actions" ? " on" : ""}" href="#/actions" data-page="actions"${page === "actions" ? ' aria-current="page"' : ""}>${icon("check")}<span>Action Center</span><span class="navcount" id="actnav"></span></a>
    ${(() => { const m = activeMode(hq, ctx.today); return `<button type="button" class="r-mode${m ? " on" : ""}" data-act="mode-open" style="--acc:var(--a-${m?.accent || "overview"})" aria-label="${m ? `${esc(m.label)} mode is on. Change mode` : "Life modes"}">${icon(m?.icon || "layers")}<span>${m ? `${esc(m.label)} mode` : "Modes"}</span>${m ? `<em>${m.until ? `until ${esc(m.until.slice(5).replace("-", "/"))}` : "on"}</em>` : ""}</button>`; })()}
    <div class="r-links" aria-label="Quick links">${[["calendar", "Calendar", "calendar"], ["search", "Search", "search"], ["ask", "Ask", "spark"]].map(([id, l, ic]) => `<a href="#/${id}" data-page="${id}" class="${page === id ? "on" : ""}"${page === id ? ' aria-current="page"' : ""} title="${l}">${icon(ic)}<span>${l}</span></a>`).join("")}</div>
    <nav class="r-depts" aria-label="Departments">${depts}</nav>
    <div class="r-foot">
      <button type="button" class="logbtn r-quick" data-act="quick"><span class="plus" aria-hidden="true">${icon("plus")}</span><span class="lb-t"><b>Quick add</b><em>log, capture, start</em></span></button>
      <a class="settings-link${page === "settings" ? " on" : ""}" href="#/settings" data-page="settings">${icon("gear")}Settings</a>
      <a class="live stale" id="syncpill" href="#/automation" title="Automation Center: what's connected and running"><span class="pulse"></span><span>Apple Health</span></a>
    </div>`;
}

/* ── quick actions ─────────────────────────────────────────────────────── */

const quickDlg = () => document.getElementById("quickdlg");

export function openQuick() {
  const ctx = H.ctx();
  const hq = hqOf(ctx.state);
  const first = quickFor(activeMode(hq, ctx.today), []);
  const items = R.quick.filter((q) => (!q.dept || hq.departments[q.dept] !== false) && (!q.when || q.when(ctx)))
    .sort((a, b) => (first.includes(a.id) ? first.indexOf(a.id) : 99) - (first.includes(b.id) ? first.indexOf(b.id) : 99)); // a life mode's actions first
  const dlg = quickDlg();
  dlg.innerHTML = `<div class="qk">
    <header><div><div class="eyebrow">Quick add</div><h2>What would you like to do?</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${captureBox(ctx, { id: "cap-q", compact: true })}
    <div class="qk-grid">${items.map((q) => `<button type="button" class="qk-item" style="--acc:var(--a-${deptAccent(q.dept)})" data-quick="${q.id}">${icon(q.icon)}<span>${esc(q.label)}</span></button>`).join("")}</div>
  </div>`;
  if (!dlg.open) dlg.showModal();
  mountCapture(dlg);
  const f = dlg.querySelector("form[data-form='cap-add']");
  f.addEventListener("submit", (e) => { e.preventDefault(); if (!f.elements.t.value.trim()) return; R.forms["cap-add"](f); dlg.close(); });
  f.querySelector("input").focus();
}
const deptAccent = (id) => DEPARTMENTS.find((d) => d.id === id)?.accent || "overview";

function runQuick(id) {
  const q = R.quick.find((x) => x.id === id);
  if (!q) return;
  quickDlg().close();
  if (q.act) H.runAct(q.act, q.data || {});
  if (q.href) location.hash = q.href;
}

/* ── the command palette ───────────────────────────────────────────────── */

const palDlg = () => document.getElementById("palette");
let palItems = [];
let palSel = 0;

/** Everything the palette can find: pages, actions, then records. */
function index(ctx) {
  const hq = hqOf(ctx.state);
  const out = [];
  for (const d of visibleDepts(hq)) for (const p of d.pages.filter((x) => !x.hidden)) out.push({ type: "page", dept: d, label: p.label === "Dashboard" ? d.name : p.label, sub: d.name, icon: p.icon, href: `#/${p.id}`, words: `${p.label} ${d.name} ${d.blurb}` });
  for (const p of GLOBAL_PAGES) out.push({ type: "page", dept: null, label: p.label, sub: "Ash HQ", icon: p.icon, href: `#/${p.id}`, words: p.label });
  for (const q of R.quick) if (!q.dept || hq.departments[q.dept] !== false) out.push({ type: "action", dept: DEPARTMENTS.find((d) => d.id === q.dept), label: q.label, sub: "Action", icon: q.icon, quick: q.id, words: `${q.label} ${q.words || ""}` });
  const sensitiveOk = hq.privacy.searchSensitive;
  // a record goes to its page and opens there (id), unless its page shows it already (open: false)
  const add = (kind, title, sub, href, words, ico, id = null, open = true, rec = null) => {
    const def = KINDS[kind];
    if ((def?.sensitive || rec?.private) && !sensitiveOk) return;
    if (def?.dept && hq.departments[def.dept] === false) return;
    out.push({ type: "record", dept: DEPARTMENTS.find((d) => d.id === def?.dept), label: title, sub, icon: ico, href, words, rk: kind, rid: id, id: open ? id : null });
  };
  const st = ctx.state;
  for (const t of list(st, "task")) add("task", t.title, `Task${t.due ? ` · due ${t.due}` : ""}${t.status === "done" ? " · done" : ""}`, "#/tasks", `${t.title} ${t.notes || ""} ${t.category || ""} ${(t.tags || []).join(" ")}`, "tasks", t.id, true, t);
  for (const e of list(st, "event")) add("event", e.title, `Event · ${e.start}${e.startTime ? ` ${e.startTime}` : ""}`, `#/calendar?v=day&d=${e.start}`, `${e.title} ${e.location || ""} ${e.notes || ""} ${e.category || ""}`, "calendar", e.id, true, e);
  for (const n of list(st, "note")) add("note", n.title, `Note${n.kind !== "note" ? ` · ${n.kind}` : ""}`, `#/note?id=${encodeURIComponent(n.id)}`, `${n.title} ${n.body || ""} ${(n.tags || []).join(" ")}`, "bulb", n.id, true, n);
  for (const t of list(st, "topic")) add("topic", t.name, `Learning · ${t.kind}`, `#/learning?t=${t.id}`, `${t.name} ${t.description || ""}`, "bulb", t.id, false);
  for (const b of list(st, "book")) out.push({ type: "record", dept: DEPARTMENTS.find((d) => d.id === "mind"), label: b.title, sub: `Book${b.author ? ` · ${b.author}` : ""}`, icon: "book", href: "#/reading", words: `${b.title} ${b.author || ""}` });
  for (const g of list(st, "goal")) add("goal", g.title, `Goal · ${g.status}`, `#/goals?s=${g.status}`, `${g.title} ${g.description || ""} ${g.motivation || ""}`, "goals", g.id);
  for (const h of list(st, "habit")) add("habit", h.title, "Habit", "#/habits", h.title, "repeat", h.id);
  for (const c of list(st, "chore")) add("chore", c.title, `Home care${c.area ? ` · ${c.area}` : ""}`, "#/home", `${c.title} ${c.area || ""}`, "home", c.id);
  for (const a of list(st, "asset")) add("asset", a.name, `Home · ${a.category}`, "#/home", `${a.name} ${a.brand || ""} ${a.model || ""}`, "home", a.id);
  for (const s of list(st, "supply")) add("supply", s.name, "Supply", "#/supplies", `${s.name} ${s.category || ""}`, "box", s.id);
  for (const r of list(st, "renewal")) add("renewal", r.title, `Admin${r.due ? ` · ${r.due}` : ""}`, "#/admin", `${r.title} ${r.provider || ""} ${r.type}`, "file", r.id);
  for (const t of list(st, "trip")) add("trip", t.name, `Trip${t.start ? ` · ${t.start}` : ""}`, `#/travel?id=${t.id}`, `${t.name} ${t.destination || ""} ${t.notes || ""}`, "plane", t.id, false);
  for (const p of list(st, "person")) add("person", p.name, `Person${p.relation ? ` · ${p.relation}` : ""}`, "#/people", `${p.name} ${p.relation || ""} ${p.notes || ""}`, "people", p.id);
  for (const x of list(st, "experience")) add("experience", x.title, `Experience · ${x.status}`, "#/people", `${x.title} ${x.place || ""}`, "people", x.id);
  for (const dc of list(st, "decision")) add("decision", dc.title, `Decision${dc.date ? ` · ${dc.date}` : ""}`, "#/decisions", `${dc.title} ${dc.context || ""} ${dc.chosen || ""}`, "decision", dc.id);
  for (const j of list(st, "journal")) add("journal", j.title || `Journal · ${j.date}`, `Journal · ${j.date}`, `#/journal?id=${j.id}`, `${j.title || ""} ${j.body || ""} ${(j.answers || []).map((a) => a.answer).join(" ")} ${(j.tags || []).join(" ")}`, "journal");
  for (const a of list(st, "account")) add("account", a.name, `Account · ${a.type}`, "#/accounts", `${a.name} ${a.institution || ""}`, "wallet", a.id);
  for (const t of list(st, "txn").slice(-3000)) add("txn", t.merchant || t.category || "Transaction", `${t.date} · ${t.amount}`, `#/transactions?m=${t.date.slice(0, 7)}`, `${t.merchant || ""} ${t.category || ""} ${t.note || ""}`, "receipt", t.id);
  for (const b of list(st, "bill")) add("bill", b.name, `Bill${b.due ? ` · ${b.due}` : ""}`, "#/budget", b.name, "receipt", b.id);
  for (const l of list(st, "leverage")) add("leverage", l.name, `Leverage · ${l.type}`, "#/leverage", `${l.name} ${l.notes || ""}`, "leverage", l.id);
  // Sprint 11 §33: projects, procedures (start one), places, cases, gifts, purchase research and rules
  for (const p of list(st, "project")) add("project", p.title, `Project · ${p.status || "idea"}`, "#/projects", `${p.title} ${p.notes || ""}`, "layers", p.id);
  for (const x of list(st, "sop")) { add("sop", x.title, "Procedure", "#/procedures", `${x.title} ${x.description || ""} procedure checklist`, "list", x.id, false); if (out.at(-1)?.rk === "sop" && out.at(-1).rid === x.id) out.push({ ...out.at(-1), type: "action", label: `Start: ${x.title}`, sub: "Procedure", act: "sop-start", data: { ref: x.id }, words: `start run ${x.title}` }); }
  for (const x of list(st, "place")) add("place", x.name, `Place${x.city ? ` · ${x.city}` : ""}`, `#/places?id=${encodeURIComponent(x.id)}&k=place`, `${x.name} ${x.city || ""} ${x.category || ""}`, "pin", x.id, false);
  for (const x of list(st, "admincase")) add("admincase", x.title, `Case · ${x.status || "open"}`, `#/cases?id=${encodeURIComponent(x.id)}`, `${x.title} ${x.org || ""} ${x.ref || ""}`, "file", x.id, false);
  for (const x of list(st, "gift")) add("gift", x.title, `Gift · ${x.status || "idea"}`, "#/gifts", `${x.title} ${x.occasion || ""}`, "gift", x.id);
  for (const x of list(st, "research")) add("research", x.title, `Research · ${x.status || "researching"}`, `#/research?id=${encodeURIComponent(x.id)}`, `${x.title} ${x.need || ""}`, "search", x.id, false);
  for (const x of list(st, "autorule")) add("autorule", x.name, `Rule${x.on === false ? " · off" : ""}`, "#/rules", `${x.name} rule automation`, "bolt", x.id, false);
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

/* email results for the palette: fetched from the server after a short pause, then drawn in */
const palMailCache = new Map();
let palMailTimer = 0;
function palMail(q) {
  const hit = palMailCache.get(q);
  if (hit) return hit.map((t) => ({ type: "mail", label: t.subject || "(no subject)", sub: `${t.from?.name || t.from?.email || ""} · ${String(t.date || "").slice(0, 10)}`, icon: "mail", href: `#/inbox?t=${encodeURIComponent(t.id)}`, dept: DEPARTMENTS.find((d) => d.id === "inbox") }));
  clearTimeout(palMailTimer);
  palMailTimer = setTimeout(() => {
    H.api.search(q, "mail").then((r) => {
      palMailCache.set(q, (r.mail?.rows || []).slice(0, 5));
      if (palMailCache.size > 50) palMailCache.delete(palMailCache.keys().next().value);
      const dlg = palDlg();
      if (dlg.open && dlg.querySelector("input").value.trim().toLowerCase() === q) drawPalette();
    }).catch(() => palMailCache.set(q, []));
  }, 250);
  return [];
}

/* Sprint 11 §33: favourites (pages and actions you pin) and recents, kept in this browser only. A recent record is
   kept as its kind and id, never its title, and shown only while it still exists and privacy settings allow it. */
const PAL_KEY = "ash.palette.v1";
const palStore = () => { try { const v = JSON.parse(localStorage.getItem(PAL_KEY) || "{}"); return { fav: Array.isArray(v.fav) ? v.fav.slice(0, 12) : [], recent: Array.isArray(v.recent) ? v.recent.slice(0, 8) : [] }; } catch { return { fav: [], recent: [] }; } };
const palSave = (v) => { try { localStorage.setItem(PAL_KEY, JSON.stringify(v)); } catch {} };
const keyOf = (it) => (it.type === "record" ? `r:${it.rk}:${it.rid}` : it.quick ? `q:${it.quick}` : it.act ? `a:${it.act}:${it.data?.ref || ""}` : it.href ? `h:${it.href}` : "");
function remember(it) {
  const k = keyOf(it);
  if (!k || it.type === "more" || it.type === "mail") return;
  const v = palStore();
  v.recent = [k, ...v.recent.filter((x) => x !== k)].slice(0, 8);
  palSave(v);
}
export function togglePaletteFav(k) { const v = palStore(); v.fav = v.fav.includes(k) ? v.fav.filter((x) => x !== k) : [k, ...v.fav].slice(0, 12); palSave(v); }

function drawPalette() {
  const dlg = palDlg();
  const q = dlg.querySelector("input").value.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const all = index(H.ctx());
  const mine = palStore(), byKey = new Map(all.map((it) => [keyOf(it), it]));
  const favs = mine.fav.map((k) => byKey.get(k)).filter(Boolean).map((it) => ({ ...it, type: "fav" }));
  const recents = mine.recent.filter((k) => !mine.fav.includes(k)).map((k) => byKey.get(k)).filter(Boolean).slice(0, 5).map((it) => ({ ...it, type: "recent" }));
  const shown = new Set([...favs, ...recents].map(keyOf));
  palItems = words.length
    ? all.map((it) => [score(it, words), it]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]).slice(0, 40).map(([, it]) => it)
    : [...favs, ...recents, ...all.filter((it) => it.type !== "record" && !shown.has(keyOf(it))).slice(0, 60)];
  // email isn't in this page: the server searches it (a few here, everything on the search page)
  if (q.length >= 2) {
    palItems.push(...palMail(q));
    palItems.push({ type: "more", label: `Search everything for “${q}”`, sub: "Records and email", icon: "search", href: `#/search?q=${encodeURIComponent(q)}` });
  }
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  const groups = { fav: "Favourites", recent: "Recent", page: "Go to", action: "Actions", record: "Records", mail: "Email", more: "" };
  const favSet = new Set(mine.fav);
  let last = "";
  dlg.querySelector(".pal-list").innerHTML = palItems.length ? palItems.map((it, i) => {
    const head = it.type !== last && groups[it.type] ? `<li class="pal-g">${groups[it.type]}</li>` : "";
    last = it.type;
    const k = keyOf(it), pinnable = it.type !== "record" && it.rk == null && it.type !== "mail" && it.type !== "more" && k;
    return `${head}<li class="pal-li"><button type="button" class="pal-item${i === palSel ? " sel" : ""}${pinnable ? " pin" : ""}" data-pal="${i}" style="--acc:var(--a-${it.dept?.accent || "overview"})">${icon(it.icon || "spark")}<span class="pl">${esc(it.label)}</span><span class="ps">${esc(it.sub || "")}</span></button>${pinnable ? `<button type="button" class="pal-fav${favSet.has(k) ? " on" : ""}" data-pal-fav="${esc(k)}" aria-label="${favSet.has(k) ? "Remove from favourites" : "Add to favourites"}: ${esc(it.label)}" aria-pressed="${favSet.has(k)}">${icon("star")}</button>` : ""}</li>`;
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
  remember(it);
  if (it.act) { const go = () => H.runAct(it.act, it.data || {}); if (it.href && location.hash !== it.href) { addEventListener("hashchange", () => setTimeout(go, 0), { once: true }); location.hash = it.href; } else go(); return; }
  if (it.quick) runQuick(it.quick);
  else if (it.href) {
    const open = () => { if (it.id && it.rk) H.runAct("hq-edit", { kind: it.rk, id: it.id }); };
    if (location.hash === it.href) { H.render(); open(); }
    else { addEventListener("hashchange", () => setTimeout(open, 0), { once: true }); location.hash = it.href; }
  }
}

/* ── wiring ────────────────────────────────────────────────────────────── */

const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const GO = { o: "overview", i: "inbox", h: "today", a: "grooming", t: "time", c: "calendar", n: "actions", s: "search", m: "mind", w: "wealth", v: "travel", l: "lifestyle", g: "goals" };
let goPending = 0;

export function initShell() {
  const pal = palDlg(), qk = quickDlg();
  pal.addEventListener("input", (e) => { if (e.target.matches("input")) { palSel = 0; drawPalette(); } });
  pal.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { palSel = Math.min(palItems.length - 1, palSel + 1); drawPalette(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { palSel = Math.max(0, palSel - 1); drawPalette(); e.preventDefault(); }
    else if (e.key === "Enter") { choose(palSel); e.preventDefault(); }
    // a search box would only clear its text on Escape; the palette's hint says Esc closes it, so it does
    else if (e.key === "Escape") { e.preventDefault(); pal.close(); }
  });
  pal.addEventListener("click", (e) => {
    const f = e.target.closest("[data-pal-fav]");
    if (f) { togglePaletteFav(f.dataset.palFav); drawPalette(); pal.querySelector("input").focus(); return; }
    const b = e.target.closest("[data-pal]");
    if (b) choose(Number(b.dataset.pal));
    else if (e.target === pal) pal.close();
  });
  qk.addEventListener("click", (e) => {
    const now = e.target.closest("[data-act='cap-now']");
    if (now) { R.acts["cap-now"](now); return; }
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
