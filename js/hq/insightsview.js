/* ──────────────────────────────────────────────────────────────────────────
   Overview → Insights (#/insights) and Monthly review (#/month).

   Insights: recommendations you can expand, dismiss, snooze, rate or switch
   off by kind (hq.recs), then the patterns the engine found (insights.js),
   each labelled as a fact, calculation, estimate or pattern, with its date
   range, observations, completeness and assumption. Nothing is ever acted
   on, and nothing is sent anywhere: this all runs in your browser.

   Monthly review: each department's month in facts, with months that aren't
   over (or have little data) flagged as incomplete rather than compared.
   ────────────────────────────────────────────────────────────────────────── */
import { cachedBy, stateDeps } from "./cache.js";
import { esc, icon, header, section, empty, chip, bar, dur, hours, money, plural, shortDate } from "./kit.js";
import { R, H, list, saveHQ } from "./registry.js";
import { hqOf } from "./records.js";
import { buildInsights, visibleRecs, overdue } from "./insights.js";
import { crossRecs, applyFeedback } from "./recommend.js"; // Sprint 11 §15/§16
import { appointmentList } from "./lifeadmin.js";
import { catchUps as dueCatchUps } from "./people.js";
import { onThisDay } from "./memory.js";
import { sourcesFor } from "./bridge.js";
import { habitScheduled, habitMet, quietGoals } from "./goals.js";
import { planDay } from "./planner.js";
import { freshness, detectRecurring } from "./wealthintel.js";
import { cashFlow, monthStart, monthEnd, prevMonth } from "./wealth.js";
import { dueForReview, decisionsToReview, mindfulTotals } from "./mind.js";
import { choreSummary } from "./lifestyle.js";
import { timeTotals } from "./time.js";
import { addDays, daysBetween, addMonths, dayKey, dayMinutes } from "./recur.js";
import { dayAt, dayScore } from "../metrics.js";

/** The engine's inputs, from the page's state. Journals are never passed in. */
export function insightData(ctx) {
  const st = ctx.state, hq = hqOf(st), src = sourcesFor(ctx);
  return {
    today: ctx.today, days: ctx.days, sleepHours: src.sleepHours, readingMin: src.readingMinutes,
    entries: list(st, "timeentry"), cats: hq.time.categories, events: list(st, "event"), tasks: list(st, "task"),
    trips: list(st, "trip"), habits: list(st, "habit").filter((h) => !h.paused && !h.optional), chores: list(st, "chore"), notes: list(st, "note"),
    txns: list(st, "txn"), goals: list(st, "goal"), hqTime: hq.time,
    habitOn: (h, k) => { if (!habitScheduled(h, k) || k > ctx.today) return null; const m = habitMet(h, k, src); return { due: true, met: m === true }; },
  };
}

let cache = { key: "", out: null };
/** Insights, worked out once per day and data version (the page redraws often). */
export function insightsFor(ctx) {
  const lib = ctx.state.library || {};
  const key = `${ctx.today}|${["timeentry", "event", "task", "trip", "habit", "chore", "note", "txn", "goal"].map((k) => (lib[`${k}s`] || []).length).join(",")}|${Object.keys(ctx.days || {}).length}`;
  if (cache.key !== key) cache = { key, out: buildInsights(insightData(ctx)) };
  return cache.out;
}

/* ── recommendations ───────────────────────────────────────────────────── */

const CAT_NAME = { time: "Time and tasks", wealth: "Money", mind: "Mind", lifestyle: "Home and travel", goals: "Goals", health: "Health", insights: "Patterns", people: "People", travel: "Travel" };

/** Suggestions from your records: each says why, links to where to act, and carries a fingerprint of its numbers. */
export function recommendations(ctx) { return cachedBy("recs", stateDeps(ctx), () => recommendationsRaw(ctx)); }
function recommendationsRaw(ctx) {
  const st = ctx.state, hq = hqOf(st), k = ctx.today;
  if (st.demo) return [];
  const out = [];
  const add = (r) => out.push(r);
  const od = overdue(list(st, "task"), k);
  if (od.length >= 3) add({ id: "overdue", cat: "time", weight: 3, title: `${plural(od.length, "task")} past their date`, why: `The oldest was due ${shortDate(od.sort((a, b) => a.due.localeCompare(b.due))[0].due)}. Re-date, drop or do them, so today's list stays honest.`, href: "#/tasks?l=today", sig: String(od.length) });
  const now = new Date();
  const p = planDay({ events: list(st, "event"), tasks: list(st, "task"), entries: list(st, "timeentry"), hqTime: hq.time, day: k, today: k, nowMin: dayMinutes(now) });
  if (p.workday && p.estimated > p.available && p.available >= 0 && p.estimated) add({ id: "overload", cat: "time", weight: 4, title: "Today's estimates don't fit", why: `${dur(p.estimated)} of estimated tasks against ${dur(p.available)} still open in work hours. The planning assistant shows what could fit.`, href: "#/planning", sig: `${Math.round(p.estimated / 15)}|${Math.round(p.available / 15)}` });
  const fr = freshness(list(st, "account"), k);
  if (fr.stale.length) add({ id: "stale-balances", cat: "wealth", weight: 2, title: `${plural(fr.stale.length, "balance")} over 45 days old`, why: `${fr.stale.map((x) => x.a.name).slice(0, 3).join(", ")}: net worth uses them as of their date, so it may be out of date.`, href: "#/accounts", sig: fr.stale.map((x) => x.a.id).join(",") });
  const unc = list(st, "txn").filter((t) => t.kind === "expense" && !t.category && t.date >= monthStart(k)).length;
  if (unc >= 5) add({ id: "uncategorised", cat: "wealth", weight: 2, title: `${plural(unc, "expense")} without a category this month`, why: "Categories make the budget and the trends meaningful. A rule can sort the same merchant from now on.", href: `#/transactions?c=Uncategorised`, sig: String(unc) });
  const rec = detectRecurring(list(st, "txn"), k).filter((x) => x.active);
  const confirmed = new Set(list(st, "bill").map((b) => b.merchantKey).filter(Boolean));
  const fresh = rec.filter((x) => !confirmed.has(x.key) && !hq.wealth.dismissed[x.key]);
  if (fresh.length) add({ id: "recurring", cat: "wealth", weight: 2, title: `${plural(fresh.length, "repeating charge")} to look at`, why: `${fresh.slice(0, 3).map((x) => x.name).join(", ")}: detected in your transactions, about ${money(fresh.reduce((n, x) => n + x.annual, 0), hq.wealth.currency, { cents: false })} a year together.`, href: "#/budget", sig: fresh.map((x) => x.key).join(",") });
  const up = rec.filter((x) => confirmed.has(x.key) && x.increased);
  if (up.length) add({ id: "price-up", cat: "wealth", weight: 3, title: `${plural(up.length, "subscription")} went up in price`, why: up.map((x) => `${x.name}: ${money(x.increased.from, hq.wealth.currency)} → ${money(x.increased.to, hq.wealth.currency)}`).join("; "), href: "#/budget", sig: up.map((x) => `${x.key}:${x.increased.to}`).join(",") });
  const dr = decisionsToReview(list(st, "decision"), k);
  if (dr.length) add({ id: "decisions", cat: "mind", weight: 2, title: `${plural(dr.length, "decision")} ready to look back on`, why: "Their review dates have come: what actually happened, and what would you keep?", href: "#/decisions", sig: dr.map((d) => d.id).join(",") });
  const notes = dueForReview(list(st, "note"), k);
  if (notes.length >= 5) add({ id: "reviews", cat: "mind", weight: 1, title: `${plural(notes.length, "note")} due for review`, why: "A few minutes of spaced review keeps them.", href: "#/learning?review=1", sig: String(Math.floor(notes.length / 5)) });
  const cs = choreSummary(list(st, "chore"), k);
  if (cs.overdue.length >= 3) add({ id: "chores", cat: "lifestyle", weight: 1, title: `${plural(cs.overdue.length, "home task")} overdue`, why: "Skipping one is fine (it doesn't count as missed). Skip or do them so the list stays useful.", href: "#/home", sig: String(cs.overdue.length) });
  const quiet = quietGoals(list(st, "goal"), k);
  if (quiet.length) add({ id: "quiet-goals", cat: "goals", weight: 1, title: `${plural(quiet.length, "goal")} quiet for three weeks`, why: `${quiet.slice(0, 2).map((g) => `“${g.title}”`).join(", ")}: no milestone, number or change lately. Still the right goal? Pausing is fine.`, href: "#/goals", sig: quiet.map((g) => g.id).join(",") });
  for (const it of insightsFor(ctx).items.filter((x) => x.kind === "pattern").slice(0, 2)) add({ id: `pattern:${it.id}`, cat: "insights", weight: 1, title: it.title, why: `${it.text} A pattern in your records, not proof of a cause.`, href: "#/insights", sig: it.sig });
  // Sprint 11 §16: suggestions from cases, appointments, gifts, people, card credits, money owed, research, projects, places and memories
  try {
    const lib = st.library || {};
    for (const r of crossRecs({ lib, today: k, appts: appointmentList({ appts: list(st, "appt"), medical: [], today: k }), catchups: dueCatchUps(list(st, "person").filter((p) => !p.private), list(st, "interaction"), k), memories: onThisDay(lib, hq.memory || {}, k) })) add(r);
  } catch { /* a suggestion source failing never blocks the page */ }
  return out;
}

function recCard(r, mine) {
  const type = r.type || String(r.id).split(":")[0];
  const fb = (sv, l) => `<button type="button" class="btn sm ghost" data-act="rec-set" data-id="${esc(r.id)}" data-s="${sv}" data-sig="${esc(r.sig)}" data-cat="${esc(r.cat)}">${l}</button>`;
  return `<li class="rec" data-cat="${esc(r.cat)}"><details><summary><span class="rec-c">${esc(CAT_NAME[r.cat] || r.cat)}</span><b>${esc(r.title)}</b>${mine?.s === "useful" ? chip("Helpful", "ok") : ""}${r.when ? `<span class="rec-w">${esc(r.when)}</span>` : ""}</summary>
    <p>${esc(r.why)}</p>
    ${r.evidence?.length || r.effort ? `<p class="rec-ev">${r.effort ? `<span>${icon("timer")} ${esc(r.effort)}</span>` : ""}${r.evidence?.length ? `<span>${icon("link")} From: ${r.evidence.slice(0, 4).map((e) => esc(e.title)).join(", ")}</span>` : ""}</p>` : ""}
    <div class="rec-a">${r.href ? `<a class="btn sm" href="${esc(r.href)}">Go there</a>` : ""}
      ${fb("useful", "Helpful")}${fb("nothelpful", "Not helpful")}${fb("incorrect", "Incorrect")}${fb("irrelevant", "Not relevant")}${fb("snoozed", "Later")}${fb("dismissed", "Dismiss")}</div>
    <div class="rec-k"><span>This kind:</span><button type="button" class="linkbtn" data-act="rec-freq" data-t="${esc(type)}" data-v="less">Less often</button><button type="button" class="linkbtn" data-act="rec-freq" data-t="${esc(type)}" data-v="more">More often</button><button type="button" class="linkbtn" data-act="rec-never" data-t="${esc(type)}">Never</button><button type="button" class="linkbtn" data-act="rec-off" data-cat="${esc(r.cat)}">Stop ${esc((CAT_NAME[r.cat] || r.cat).toLowerCase())} suggestions</button></div>
  </details></li>`;
}
R.acts["rec-set"] = (el) => {
  const hq = hqOf(H.state());
  const d = el.dataset;
  const until = d.s === "snoozed" ? addDays(H.ctx().today, 7) : undefined;
  saveHQ({ ...hq, recs: { ...hq.recs, items: { ...hq.recs.items, [d.id]: { s: d.s, sig: d.sig, cat: d.cat, until, at: H.ctx().today } } } });
  H.toast({ useful: "Noted: more like this", snoozed: "Back in a week", irrelevant: "Noted: less like this, and this one stays away while nothing changes", nothelpful: "Noted. It stays away while nothing changes", incorrect: "Thanks: marked incorrect. It stays away while its facts stay the same", dismissed: "Dismissed. It comes back only if its numbers change" }[d.s]);
  return false;
};
R.acts["rec-freq"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, recs: { ...hq.recs, freq: { ...hq.recs.freq, [el.dataset.t]: el.dataset.v } } }); H.toast(el.dataset.v === "less" ? "Fewer of these: only the strongest show" : "More of these, higher up"); return false; };
R.acts["rec-never"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, recs: { ...hq.recs, never: { ...hq.recs.never, [el.dataset.t]: true } } }); H.toast("You won't see this kind again. Turn it back on in What Ash has learned"); return false; };
R.acts["rec-off"] = (el) => {
  const hq = hqOf(H.state());
  saveHQ({ ...hq, recs: { ...hq.recs, off: { ...hq.recs.off, [el.dataset.cat]: true } } });
  H.toast("Switched off. Turn it back on at the bottom of Insights");
  return false;
};
R.acts["rec-on"] = (el) => {
  const hq = hqOf(H.state());
  const off = { ...hq.recs.off };
  delete off[el.dataset.cat];
  saveHQ({ ...hq, recs: { ...hq.recs, off } });
  return false;
};

/* ── the Insights page ─────────────────────────────────────────────────── */

const KIND = { fact: ["Fact", "ok"], calculation: ["Calculated", "calm"], estimate: ["Estimate", "est"], pattern: ["Pattern", "acc"] };
R.pages.insights = {
  title: "Insights",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today;
    const recs = applyFeedback(recommendations(ctx), hq.recs, k);
    const ins = insightsFor(ctx);
    const pct = (v) => `${Math.round(v * 100)}%`;
    const offCats = Object.keys(hq.recs.off || {});
    return `${header(ctx, { title: "Insights", sub: "Suggestions from your records, and patterns across departments. Worked out on this device; nothing is sent anywhere, nothing is acted on, and journals are never read." })}
    ${st.demo ? `<div class="banner soft"><span><b>From sample records.</b> These patterns are worked out from the made-up sample data, to show how this page works. Suggestions start once you're using your own records.</span></div>` : ""}
    <div class="hq-cols">
      <div class="col">
        ${section("Suggestions", recs.length ? `<ul class="recs">${recs.map((r) => recCard(r, hq.recs.items[r.id])).join("")}</ul>` : `<p class="hint">Nothing to suggest right now.</p>`, { ico: "spark" })}
        ${offCats.length ? `<p class="hint small">Switched off: ${offCats.map((c) => `<button type="button" class="linkbtn" data-act="rec-on" data-cat="${esc(c)}">${esc(CAT_NAME[c] || c)} (turn back on)</button>`).join(", ")}</p>` : ""}
      </div>
      <div class="col">
        ${section("Patterns and numbers", `${ins.items.length ? `<ul class="ins">${ins.items.map((it) => `<li class="in-${it.kind}"><div class="in-h">${chip(...KIND[it.kind])}<b>${esc(it.title)}</b></div><p>${esc(it.text)}</p>
            <span class="in-m">${shortDate(it.range[0])} – ${shortDate(it.range[1])} · ${Object.entries(it.n || {}).map(([a, b]) => `${b} ${a === "yes" ? "days with" : a === "no" ? "days without" : a}`).join(", ")}${it.assumption ? ` · ${esc(it.assumption)}` : ""}</span></li>`).join("")}</ul>`
          : `<p class="hint">Nothing clear yet.</p>`}
          <p class="hint small">${ins.checked} pattern${ins.checked === 1 ? "" : "s"} checked over the last 90 days; ${ins.shown} strong enough to show (both groups at least 5 days, and a clear difference next to the day-to-day spread). Patterns are comparisons, not causes. Data available: sleep ${pct(ins.completeness.sleep)} of days, time log ${pct(ins.completeness.time)}, spending ${pct(ins.completeness.money)}.</p>`, { ico: "trend" })}
      </div>
    </div>`;
  },
};

/* ── the Monthly review ────────────────────────────────────────────────── */

R.pages.month = {
  title: "Monthly review",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, c = hq.wealth.currency;
    const m = /^\d{4}-\d{2}$/.test(ctx.params?.m || "") ? ctx.params.m : k.slice(0, 7);
    const a = `${m}-01`, z0 = monthEnd(a), z = z0 > k ? k : z0;
    const days = daysBetween(a, z) + 1, total = daysBetween(a, z0) + 1;
    const open = z0 > k;
    const prev = prevMonth(a).slice(0, 7), next = addMonths(a, 1, 1).slice(0, 7);
    const ks = Array.from({ length: days }, (_, i) => addDays(a, i));
    // Health: days logged, goals hit where judged
    const logged = ks.map((d) => dayScore(dayAt(ctx.days, d), ctx.g, d === k)).filter((s) => s.logged);
    const hit = logged.reduce((n, s) => n + s.hit, 0), of = logged.reduce((n, s) => n + s.judged, 0);
    // Time
    const tt = timeTotals(list(st, "timeentry"), hq.time.categories, a, z);
    const done = list(st, "task").filter((t) => t.status === "done" && t.completedAt && dayKey(t.completedAt) >= a && dayKey(t.completedAt) <= z).length;
    // Mind
    const mt = mindfulTotals(list(st, "mindful"), a, z);
    const jd = new Set(list(st, "journal").filter((j) => !j.draft && j.date >= a && j.date <= z).map((j) => j.date)).size;
    const src = sourcesFor(ctx);
    const readDays = ks.map((d) => src.readingMinutes(d)).filter((x) => x != null);
    // Wealth
    const flow = cashFlow(list(st, "txn"), a, z, { accounts: list(st, "account"), base: c, fx: hq.wealth.fx });
    const pflow = cashFlow(list(st, "txn"), prevMonth(a), monthEnd(prevMonth(a)), { accounts: list(st, "account"), base: c, fx: hq.wealth.fx });
    // Lifestyle
    const choresDone = list(st, "chore").reduce((n, ch) => n + (ch.done || []).filter((d) => d >= a && d <= z).length, 0);
    const trips = list(st, "trip").filter((t) => t.start && t.start <= z && (t.end || t.start) >= a);
    // Goals
    const ms = list(st, "goal").flatMap((g) => (g.milestones || []).filter((x) => x.done && x.doneOn && x.doneOn >= a && x.doneOn <= z).map((x) => ({ g, x })));
    const completed = list(st, "goal").filter((g) => g.completedOn && g.completedOn >= a && g.completedOn <= z);
    const cover = (n) => `${n} of ${days} days`;
    const row = (label, value, note, thin) => `<li${thin ? ' class="thin"' : ""}><span>${label}</span><b>${value}</b>${note ? `<em>${note}</em>` : ""}</li>`;
    const block = (title, ico, rows) => section(title, `<ul class="mrows">${rows.join("")}</ul>`, { ico });
    return `${header(ctx, { title: "Monthly review", sub: "Your month in facts, department by department. Missing days are missing, not zero." })}
    <div class="plan-bar"><div class="cal-nav"><button type="button" class="nav" data-act="mo-go" data-m="${prev}" aria-label="Previous month">‹</button><button type="button" class="nav" data-act="mo-go" data-m="${next}" aria-label="Next month"${next > k.slice(0, 7) ? " disabled" : ""}>›</button><h2 class="cal-title">${new Date(`${a}T12:00:00`).toLocaleString("en-US", { month: "long", year: "numeric" })}</h2></div>
      ${open ? `<span class="hq-chip warn">In progress: ${days} of ${total} days</span>` : ""}</div>
    ${open ? `<p class="hint">This month isn't over, so it isn't compared with full months.</p>` : ""}
    <div class="mgrid">
      ${block("Health", "health", [row("Days with something logged", cover(logged.length), "", logged.length < days / 2), row("Daily goals hit", of ? `${hit} of ${of}` : "—", of ? "only goals with data count" : "nothing to judge")])}
      ${block("Time", "time", [row("Recorded", tt.total ? hours(tt.total) : "—", tt.total ? `${Object.keys(tt.byDay).length} days with a time log` : "no time log", Object.keys(tt.byDay).length < days / 3), row("Focus", tt.focus ? hours(tt.focus) : "—"), row("Tasks done", String(done))])}
      ${block("Mind", "mind", [row("Reading", readDays.length ? `${readDays.reduce((n, x) => n + x, 0)} min` : "—", readDays.length ? cover(readDays.length) : ""), row("Mindfulness", mt.minutes ? dur(mt.minutes) : "—", mt.n ? plural(mt.n, "session") : ""), row("Journal", jd ? plural(jd, "day") : "—", "a count, never a score")])}
      ${block("Wealth", "wealth", [row("Income", flow.n ? money(flow.income, c, { cents: false }) : "—", !open && pflow.n ? `${money(pflow.income, c, { cents: false })} the month before` : ""), row("Spending", flow.n ? money(flow.spending, c, { cents: false }) : "—", flow.exceptional ? `${money(flow.exceptional, c, { cents: false })} of it one-off` : !open && pflow.n ? `${money(pflow.spending, c, { cents: false })} the month before` : ""), row("Net", flow.n ? money(flow.net, c, { cents: false, sign: true }) : "—", flow.n ? "calculated" : "no transactions recorded", !flow.n)])}
      ${block("Lifestyle", "lifestyle", [row("Home tasks done", String(choresDone)), row("Trips", trips.length ? trips.map((t) => esc(t.name)).join(", ") : "—")])}
      ${block("Goals", "goals", [row("Milestones reached", String(ms.length), ms.slice(0, 3).map((x) => esc(x.x.title)).join(", ")), row("Goals completed", completed.length ? completed.map((g) => esc(g.title)).join(", ") : "—")])}
    </div>
    <p class="hint small">Faded rows have data for less than half the month, so read them with care. The weekly review has each week's detail.</p>`;
  },
};
R.acts["mo-go"] = (el) => { H.setRouteParams({ m: el.dataset.m }); return false; };
