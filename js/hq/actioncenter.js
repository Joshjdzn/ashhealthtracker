/* ──────────────────────────────────────────────────────────────────────────
   Action Center (#/actions): everything that's waiting on you, from every
   department, in one list. Each item says why it's here and has one obvious
   next step. Snooze puts it away until a date; "Let go" hides this
   occurrence (a new one, like next month's bill, comes back). Nothing here
   happens on its own: every button is something you press.

   Not here on purpose: anything that would turn missing data into a
   failure (an unlogged day, a skipped optional habit). Health stays out.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, empty, plural, relDays, shortDate, money, timeText } from "./kit.js";
import { R, H, list, byId } from "./registry.js";
import { hqOf, KINDS, MUTABLE } from "./records.js";
import { attentionItems, saveHQ } from "./overview.js";
import { DEPARTMENTS } from "./depts.js";
import { conflictsOn, eventsBetween } from "./time.js";
import { freshness } from "./wealthintel.js";
import { budgetView, monthStart } from "./wealth.js";
import { portfolio } from "./invest.js";
import { addDays, fromMin } from "./recur.js";
import { inboxSummary } from "./inboxview.js";
import { connectionsCache, loadConnections } from "./connectionsview.js";
import { currentProposals, SRV } from "./autopilotview.js";
import { cachedBy, stateDeps } from "./cache.js";

const accent = (id) => DEPARTMENTS.find((d) => d.id === id)?.accent || (id === "system" ? "overview" : "overview");
const WHEN = { now: "Now", soon: "This week", later: "When you have a moment" };
/** What each kind is called when you switch it off. The kind is the start of an item's key. */
const KIND_NAME = { mail: "Replies people are waiting for", invite: "Invitations to answer", overlap: "Calendar overlaps", stale: "Old balances", uncat: "Expenses without a category", budget: "Over-budget alerts", holdings: "Old holdings", map: "Bank accounts to place", att: "Tasks, home, renewals and bills", doc: "Expiring documents", return: "Return windows", ap: "Autopilot suggestions" };
export const kindOf = (key) => { const k = String(key).split(":")[0]; return k === "conn" && String(key).includes(":map:") ? "map" : k; };
const MAIL_DAYS = 14; // older mail stays in the Inbox's lists: a first sync of 90 days doesn't flood this page
const DEPT_NAME = { time: "Time", inbox: "Inbox", wealth: "Wealth", travel: "Travel", lifestyle: "Lifestyle", mind: "Mind", goals: "Goals", system: "Ash HQ" };

/**
 * Everything waiting on you: [{ key, dept, ico, title, sub, when, weight, primary, done? }]
 * primary: { label, act, data } or { label, href }. done: an act that completes it in one press.
 */
export function actionItems(ctx, opts = {}) {
  // Sprint 10: reused while nothing it reads has changed (records, settings, days, the Inbox summary, connections,
  // refused edits, Autopilot's server findings); the nav badge, the phone tab and the page then share one answer
  const cf = H.conflicts?.() || [];
  return cachedBy(`ac:${opts.all ? 1 : 0}`, [...stateDeps(ctx), inboxSummary(), connectionsCache.data, cf.length, cf[cf.length - 1]?.at, SRV.at], () => actionItemsRaw(ctx, opts));
}
function actionItemsRaw(ctx, { all = false } = {}) {
  const st = ctx.state, k = ctx.today, hq = hqOf(st), on = hq.departments;
  const out = [];
  const add = (x) => out.push(x);

  // edits that were refused because the record changed elsewhere: yours is kept until you decide
  for (const c of H.conflicts?.() || []) {
    add({ key: `conflict:${c.kind}:${c.rec.id}:${c.at}`, dept: "system", ico: "history", when: "now", weight: 9,
      title: `Your edit to “${c.rec.title || c.rec.name || KINDS[c.kind]?.label || "a record"}” wasn't applied`, sub: `It changed somewhere else first (${relDays(String(c.at).slice(0, 10), k)}). Choose which version to keep.`,
      primary: { label: "Review", act: "ac-conflict", data: { kind: c.kind, id: c.rec.id } } });
  }
  // connections that need you
  for (const c of connectionsCache.data?.connections || []) {
    if (c.status === "auth") add({ key: `conn:${c.id}:auth`, dept: "system", ico: "link", when: "now", weight: 8, title: `Reconnect ${c.name}`, sub: "Its access stopped working, so nothing is syncing from it.", primary: { label: "Connections", href: "#/connections" } });
    for (const [s, v] of Object.entries(c.services || {})) if (v.allowed && v.status === "error" && v.lastError) add({ key: `conn:${c.id}:${s}:err`, dept: "system", ico: "link", when: "soon", weight: 4, title: `${c.name}: ${s === "mail" ? "email" : s} isn't syncing`, sub: v.lastError.message, primary: { label: "Connections", href: "#/connections" } });
    const waiting = (c.services?.finance?.found || []).filter((a) => !c.services.finance.options?.map?.[a.id]).length;
    if (waiting) add({ key: `conn:${c.id}:map:${waiting}`, dept: "wealth", ico: "wallet", when: "soon", weight: 4, title: `Choose where ${plural(waiting, "bank account")} go${waiting === 1 ? "es" : ""}`, sub: `${c.name} found ${waiting === 1 ? "an account" : "accounts"} that won't import until you choose.`, primary: { label: "Choose", href: "#/connections" } });
  }
  // what Overview already watched (tasks, home, renewals, bills, reviews), with keys of their own
  for (const x of attentionItems(ctx)) {
    const id = x.open?.id || x.act?.id || x.href || "";
    add({ key: `att:${x.dept}:${id}:${x.title}`, dept: x.dept, ico: x.ico, when: x.weight >= 2 ? "now" : x.weight === 1 ? "soon" : "later", weight: x.weight + 2, title: x.title, sub: x.sub,
      primary: x.open ? { label: "Open", act: "hq-edit", data: { kind: x.open.kind, id: x.open.id } } : x.href ? { label: "Open", href: x.href } : null,
      done: x.act ? { act: x.act.act, data: { id: x.act.id } } : null });
  }
  if (on.time !== false) {
    const evs = list(st, "event");
    // invitations waiting for your answer
    for (const o of eventsBetween(evs.filter((e) => e.gcal && (e.attendees || []).some((a) => a.self && (a.status === "needsAction" || !a.status)) && e.organizer), k, addDays(k, 30))) {
      if (o.date < k) continue;
      add({ key: `invite:${o.ev.id}`, dept: "time", ico: "calendar", when: o.date <= addDays(k, 2) ? "now" : "soon", weight: 5, title: `Answer: ${o.ev.title}`, sub: `${(o.ev.attendees || []).find((a) => a.email === o.ev.organizer)?.name || o.ev.organizer} invited you · ${shortDate(o.date)}${o.allDay ? "" : ` at ${timeText(fromMin(o.start))}`}`, primary: { label: "Answer", act: "ev-open", data: { id: o.ev.id, date: o.date } } });
    }
    // overlaps in the next week
    const seen = new Set();
    for (let i = 0; i < 7; i++) {
      const d = addDays(k, i);
      for (const c of conflictsOn(evs, d)) {
        const pair = [c.a.ev.id, c.b.ev.id].sort().join("|");
        if (seen.has(`${pair}|${d}`)) continue;
        seen.add(`${pair}|${d}`);
        add({ key: `overlap:${pair}:${d}`, dept: "time", ico: "calendar", when: i <= 1 ? "now" : "soon", weight: i <= 1 ? 4 : 2, title: `“${c.a.ev.title}” overlaps “${c.b.ev.title}”`, sub: `${i === 0 ? "Today" : i === 1 ? "Tomorrow" : shortDate(d)} · from your calendars`, primary: { label: "See the day", href: `#/calendar?v=day&d=${d}` } });
      }
    }
  }
  if (on.inbox !== false) {
    const sum = inboxSummary();
    for (const d of (sum?.drafts || []).filter((x) => x.sendState === "uncertain")) {
      add({ key: `unsent:${d.id}:${d.sendAt || ""}`, dept: "inbox", ico: "send", when: "now", weight: 9, title: `Check whether “${d.subject || "(no subject)"}” was sent`, sub: "Gmail didn't confirm it. Your draft is kept, and it won't be sent again unless you say so.", primary: { label: "Check", act: "mail-draft-open", data: { id: d.id } } });
    }
    for (const t of sum?.needsReply || []) {
      const dl = t.deadlines?.find((x) => x.date);
      if (t.date && t.date.slice(0, 10) < addDays(k, -MAIL_DAYS) && !(dl && dl.date >= k)) continue;
      add({ key: `mail:${t.id}:${t.date || ""}`, dept: "inbox", ico: "reply", when: dl && dl.date <= addDays(k, 2) ? "now" : "soon", weight: dl ? 5 : 3, title: `Reply to ${t.from?.name || t.from?.email || "someone"}: ${t.subject}`, sub: dl ? `They mention ${dl.phrase} (${shortDate(dl.date)})` : "Asked you something; no answer from you since", primary: { label: "Open", href: `#/inbox?t=${encodeURIComponent(t.id)}` } });
    }
  }
  if (on.wealth !== false) {
    const accts = list(st, "account");
    const f = freshness(accts, k);
    if (f.stale.length) add({ key: `stale:${f.stale.map((r) => r.a.id).sort().join(",")}:${k.slice(0, 7)}`, dept: "wealth", ico: "wallet", when: "later", weight: 1, title: `${plural(f.stale.length, "balance")} over 45 days old`, sub: f.stale.slice(0, 3).map((r) => r.a.name).join(", "), primary: { label: "Update", href: "#/accounts" } });
    const ms = monthStart(k);
    const loose = list(st, "txn").filter((t) => t.date >= ms && t.kind === "expense" && !t.category && !(t.splits || []).length);
    if (loose.length >= 3) add({ key: `uncat:${ms}:${Math.floor(loose.length / 5)}`, dept: "wealth", ico: "receipt", when: "later", weight: 1, title: `${plural(loose.length, "expense")} this month without a category`, sub: "Sorting them keeps the budget honest", primary: { label: "Sort", href: "#/transactions" } });
    const bv = budgetView(hq.wealth.budgets, list(st, "txn"), k, { accounts: accts, base: hq.wealth.currency, fx: hq.wealth.fx });
    for (const r of bv.rows.filter((r) => r.budget > 0 && r.spent > r.budget)) add({ key: `budget:${ms}:${r.cat}`, dept: "wealth", ico: "pie", when: "soon", weight: 2, title: `${r.cat} is over budget`, sub: `${money(r.spent, hq.wealth.currency)} of ${money(r.budget, hq.wealth.currency)} this month (recorded spending)`, primary: { label: "Budget", href: "#/budget" } });
    const pf = portfolio(list(st, "holding"), k);
    const stale = pf.byAccount.filter((a) => a.stale);
    if (stale.length) add({ key: `holdings:${stale.map((a) => a.accountId).join(",")}:${k.slice(0, 7)}`, dept: "wealth", ico: "trend", when: "later", weight: 1, title: `Holdings in ${plural(stale.length, "account")} are over a week old`, sub: stale.map((a) => byId(st, "account", a.accountId)?.name || "An account").join(", "), primary: { label: "Import", act: "csv-open", data: {} } });
  }
  for (const x of R.extraActions?.(ctx) || []) add(x); // documents expiring, return windows closing (docsview.js)
  // Autopilot's suggestions (Sprint 08), Travel and Wealth among them; changes are reviewed before they're applied
  try {
    for (const p of currentProposals(ctx, { all: true })) add({ key: `ap:${p.key}`, dept: p.dept, ico: p.ico, when: p.when, weight: p.weight + 1, title: p.title, sub: p.why,
      primary: p.ops?.length ? { label: "Review", act: "ap-review", data: { key: p.key } } : p.primary || { label: "Autopilot", href: "#/autopilot" } });
  } catch (err) { console.warn("autopilot", err); }
  const s = hq.actions;
  const visible = out.filter((x) => all || (!s.dismiss[x.key] && !(s.snooze[x.key] && s.snooze[x.key] > k) && !s.mute?.[kindOf(x.key)]));
  return visible.sort((a, b) => b.weight - a.weight);
}

R.actionItems = (ctx) => actionItems(ctx);

function row(x, k) {
  const snoozed = hqOf(H.state()).actions.snooze[x.key];
  const prim = x.primary ? (x.primary.href ? `<a class="btn sm" href="${esc(x.primary.href)}">${esc(x.primary.label)}</a>` : `<button type="button" class="btn sm" data-act="${esc(x.primary.act)}"${Object.entries(x.primary.data || {}).map(([a, v]) => ` data-${a}="${esc(v)}"`).join("")}>${esc(x.primary.label)}</button>`) : "";
  return `<li class="ac-it" style="--acc:var(--a-${accent(x.dept)})">
    <span class="ac-ico">${icon(x.ico)}</span>
    <div class="ac-b"><b>${esc(x.title)}</b><span>${esc(x.sub || "")}</span><em class="ac-dept">${esc(DEPT_NAME[x.dept] || x.dept)}${snoozed && snoozed > k ? ` · snoozed to ${esc(shortDate(snoozed))}` : ""}</em></div>
    <div class="ac-a">
      ${x.done ? `<button type="button" class="btn sm" data-act="${esc(x.done.act)}"${Object.entries(x.done.data || {}).map(([a, v]) => ` data-${a}="${esc(v)}"`).join("")}>${icon("check")}<span>Done</span></button>` : ""}
      ${prim}
      <details class="ac-more"><summary class="btn sm ghost" aria-label="More for ${esc(x.title)}">${icon("dots")}</summary><div class="ac-menu">
        <button type="button" data-act="ac-snooze" data-key="${esc(x.key)}" data-days="1">Snooze until tomorrow</button>
        <button type="button" data-act="ac-snooze" data-key="${esc(x.key)}" data-days="7">Snooze for a week</button>
        <button type="button" data-act="ac-dismiss" data-key="${esc(x.key)}">Let go of this one</button>
        ${MUTABLE.includes(kindOf(x.key)) ? `<button type="button" data-act="ac-mute" data-kind="${esc(kindOf(x.key))}">Stop showing ${esc((KIND_NAME[kindOf(x.key)] || "these").toLowerCase())}</button>` : ""}
      </div></details>
    </div>
  </li>`;
}

R.pages.actions = {
  title: "Action Center",
  render: (ctx) => {
    const k = ctx.today;
    const items = actionItems(ctx);
    const dept = ctx.params?.dept || "";
    const shown = dept ? items.filter((x) => x.dept === dept) : items;
    const depts = [...new Set(items.map((x) => x.dept))];
    const hq = hqOf(ctx.state);
    const snoozedN = Object.values(hq.actions.snooze).filter((d) => d > k).length;
    const groups = ["now", "soon", "later"].map((w) => [w, shown.filter((x) => x.when === w)]).filter(([, l]) => l.length);
    return `${header(ctx, { title: "Action Center", sub: "What's waiting on you, from every part of Ash HQ. Each says why it's here; nothing happens until you press something." })}
      ${depts.length > 1 ? `<div class="cal-src ac-f" role="group" aria-label="Show">${[["", `All · ${items.length}`], ...depts.map((d) => [d, `${DEPT_NAME[d] || d} · ${items.filter((x) => x.dept === d).length}`])].map(([d, l]) => `<button type="button" class="srcchip${dept === d ? " on" : ""}" data-act="ac-filter" data-dept="${d}" aria-pressed="${dept === d}">${esc(l)}</button>`).join("")}</div>` : ""}
      ${groups.length ? groups.map(([w, l]) => `<section class="ac-g"><h2 class="ac-h">${WHEN[w]} <span>${l.length}</span></h2><ul class="ac-list">${l.map((x) => row(x, k)).join("")}</ul></section>`).join("")
        : `<section class="card">${empty({ ico: "check", title: "Nothing is waiting on you", text: "Overdue tasks, invitations, replies people are waiting for, bills, refused edits and connections that need you all land here." })}</section>`}
      ${snoozedN ? `<p class="hint small ac-foot">${plural(snoozedN, "item")} snoozed. <button type="button" class="linkbtn" data-act="ac-unsnooze">Bring them back now</button></p>` : ""}
      ${Object.keys(hq.actions.mute || {}).length ? `<p class="hint small ac-foot">Not shown here: ${Object.keys(hq.actions.mute).map((m) => `${esc(KIND_NAME[m] || m)} <button type="button" class="linkbtn" data-act="ac-unmute" data-kind="${esc(m)}">show again</button>`).join(" · ")}</p>` : ""}
      <p class="hint small ac-foot">Replies older than ${MAIL_DAYS} days stay in the Inbox's “Needs a reply” list instead of here.</p>`;
  },
  mount: () => { inboxSummary(); loadConnections(); },
};
R.counts.actnav = (ctx) => { const n = actionItems(ctx).filter((x) => x.when === "now").length; return n ? String(n) : ""; };
R.counts.tabact = (ctx) => R.counts.actnav(ctx); // the phone tab bar's badge

const setActions = (fn) => { const hq = hqOf(H.state()); saveHQ({ ...hq, actions: fn(structuredClone(hq.actions)) }); };
R.acts["ac-filter"] = (el) => { H.setRouteParams(el.dataset.dept ? { dept: el.dataset.dept } : {}); return false; };
R.acts["ac-snooze"] = (el) => {
  const until = addDays(H.ctx().today, Number(el.dataset.days) || 1);
  setActions((a) => { a.snooze[el.dataset.key] = until; return a; });
  H.toast(`Snoozed until ${shortDate(until)}`);
  return false;
};
R.acts["ac-dismiss"] = (el) => {
  setActions((a) => { a.dismiss[el.dataset.key] = H.ctx().today; return a; });
  H.toast("Let go. A new one comes back if it happens again.");
  return false;
};
R.acts["ac-mute"] = (el) => {
  const kind = el.dataset.kind;
  setActions((a) => { a.mute = { ...(a.mute || {}), [kind]: H.ctx().today }; return a; });
  H.toast(`${KIND_NAME[kind] || "These"} won't show here. Bring them back at the bottom of this page.`);
  return false;
};
R.acts["ac-unmute"] = (el) => { setActions((a) => { const m = { ...(a.mute || {}) }; delete m[el.dataset.kind]; a.mute = m; return a; }); return false; };
R.acts["ac-unsnooze"] = () => { setActions((a) => { a.snooze = {}; return a; }); return false; };

/* a refused edit: yours next to theirs, then keep one */
R.acts["ac-conflict"] = (el) => { H.openPanel({ kind: "acconflict", ck: el.dataset.kind, id: el.dataset.id }); return false; };
R.panels.acconflict = (ctx, p) => {
  const c = (H.conflicts?.() || []).find((x) => x.kind === p.ck && x.rec.id === p.id);
  if (!c) return `<div class="qk"><header><h2>Already settled</h2><button type="button" class="x" data-close aria-label="Close">×</button></header></div>`;
  const theirs = c.theirs || byId(ctx.state, c.kind, c.rec.id) || {};
  const keys = [...new Set([...Object.keys(c.rec), ...Object.keys(theirs)])].filter((f) => !["id", "createdAt", "updatedAt", "_base", "source"].includes(f) && JSON.stringify(c.rec[f]) !== JSON.stringify(theirs[f]));
  const show = (v) => (v == null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v).slice(0, 120) : String(v).slice(0, 160));
  return `<div class="qk acc">
    <header><div><div class="eyebrow">${esc(KINDS[c.kind]?.label || "Record")} · ${c.reason === "expired" ? "offline edit not sent" : "edit refused"} ${esc(relDays(String(c.at).slice(0, 10), ctx.today))}</div><h2>${esc(c.rec.title || c.rec.name || "Which version?")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">${c.reason === "expired" ? "You made this change offline more than 7 days ago and it wasn't sent, so it wasn't applied automatically. Nothing was lost: apply it now, or keep what's saved." : "It was changed somewhere else (another device or tab) before your edit arrived, so your edit wasn't applied. Nothing was lost: pick one."}</p>
    ${keys.length ? `<table class="acc-t"><thead><tr><th>Field</th><th>Yours (not applied)</th><th>Now saved</th></tr></thead><tbody>${keys.slice(0, 20).map((f) => `<tr><td>${esc(f)}</td><td>${esc(show(c.rec[f]))}</td><td>${esc(show(theirs[f]))}</td></tr>`).join("")}</tbody></table>` : `<p>The two versions are the same now.</p>`}
    <div class="formfoot"><button type="button" class="btn ghost" data-act="acc-drop">Keep what's saved</button><button type="button" class="btn primary" data-act="acc-apply">Apply mine</button></div>
  </div>`;
};
R.acts["acc-apply"] = () => { const p = H.panel(); if (!p) return false; H.closePanel(); H.applyConflict(p.ck, p.id).then(() => H.toast("Yours is saved now")); return false; };
R.acts["acc-drop"] = () => { const p = H.panel(); if (!p) return false; H.dropConflict(p.ck, p.id); H.closePanel(); H.toast("Kept what was saved"); H.render(); return false; };

/* the Overview's "Needs attention" is the top of this list */
R.overviewAttention = (ctx) => {
  const items = actionItems(ctx).filter((x) => x.when !== "later");
  const k = ctx.today;
  const body = items.length ? `<ul class="ac-list ac-mini">${items.slice(0, 5).map((x) => row(x, k)).join("")}</ul>${items.length > 5 ? `<p class="hint small"><a href="#/actions">${plural(items.length - 5, "more")} in the Action Center</a></p>` : ""}`
    : `<div class="att-clear">${icon("check")}<div><b>Nothing needs you right now.</b><span>Overdue tasks, invitations, replies, bills and anything that needs a decision show up here.</span></div></div>`;
  return `<section class="card hq-sec ov-att"><div class="cardhead"><h2 data-ico="bell">Needs attention</h2><a class="linkbtn" href="#/actions">Action Center</a></div>${body}</section>`;
};
