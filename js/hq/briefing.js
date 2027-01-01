/* ──────────────────────────────────────────────────────────────────────────
   Morning briefing, evening review and the week in review, built only from
   what's recorded here. Pure and Node-importable: give it plain data, get
   back sections, each { id, title, status, items, note }:

     status  "ok"           something to say
             "empty"        connected or kept, nothing today ("No bills due")
             "unavailable"  not connected / never recorded — never shown as 0

   Every observation carries its basis (what it was worked out from). Weekly
   comparisons need at least three days with data on both sides; anything
   that only goes together is called a pattern, never a cause. No medical,
   psychological or investment advice, and journals are never read.
   ────────────────────────────────────────────────────────────────────────── */
import { eventsOn, eventsBetween, conflictsOn, taskBuckets, timeTotals } from "./time.js";
import { habitStatus, habitScheduled, goalProgress } from "./goals.js";
import { cashFlow, billsSoon } from "./wealth.js";
import { renewalsSoon } from "./lifestyle.js";
import { addDays, weekdayOf, toMin, daysBetween } from "./recur.js";
import { tripGroups, bookingProgress, deadlines as tripDeadlines } from "./travel.js";
import { resItems } from "./calitems.js";
import { finCalendar } from "./wealth2.js";

const t12 = (hhmm, clock) => { if (!hhmm) return ""; const [h, m] = hhmm.split(":").map(Number); if (clock === "24") return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`; return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`; };
const fmtDur = (min) => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`; };
const plural = (n, w, p = `${w}s`) => `${n} ${n === 1 ? w : p}`;
const sec = (id, title, status, items = [], note = "") => ({ id, title, status, items, note });
const item = (text, extra = {}) => ({ text, ...extra });
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const fmtInt = (n) => Math.round(n).toLocaleString("en-US");

/**
 * data: { today, nowMin, events, tasks, habits, goals, bills, renewals, txns, accounts, entries, captures, plan (today's day plan),
 *         days (resolved Health days), g (Health goals), hq, src (bridge sources), mail (inbox summary or null), sleepOf(day) }
 */
/**
 * Travel (Sprint 07): on a trip, the day's bookings and where you are in it; before one, the countdown, what's booked and
 * the next deadline. No trips recorded: no section (travel is optional, so it doesn't nag).
 * data: { trips, reservations, docs, today, nowMin, hq }
 */
export function travelSection(d, { horizon = 21 } = {}) {
  if (!d.trips?.length) return null;
  const k = d.today, g = tripGroups(d.trips, k), res = d.reservations || [];
  const t = g.active[0] || g.upcoming.find((x) => x.start && daysBetween(k, x.start) <= horizon);
  if (!t) return null;
  const items = [];
  const href = `#/trip?id=${encodeURIComponent(t.id)}`;
  const mine = res.filter((r) => r.tripId === t.id && r.status !== "cancelled" && !r.archived).flatMap((r) => resItems(r));
  if (g.active.includes(t)) {
    items.push(item(`Day ${daysBetween(t.start, k) + 1} of ${daysBetween(t.start, t.end || t.start) + 1}: ${t.name}`, { href }));
    for (const x of mine.filter((x) => x.date === k).sort((a, b) => (a.s ?? 1441) - (b.s ?? 1441)).slice(0, 4)) items.push(item(`${x.s != null ? `${t12(`${String(Math.floor(x.s / 60)).padStart(2, "0")}:${String(x.s % 60).padStart(2, "0")}`, d.hq?.display?.clock)} ` : ""}${x.title}`, { href, basis: "your booking" }));
  } else {
    const n = daysBetween(k, t.start), bp = bookingProgress(t, res);
    items.push(item(`${t.name} ${n === 0 ? "starts today" : n === 1 ? "starts tomorrow" : `in ${n} days`}`, { href }));
    if (bp.total) items.push(item(`${bp.confirmed} of ${plural(bp.total, "booking")} confirmed`, { href, basis: "reservations you recorded" }));
  }
  const dl = tripDeadlines(t, res, k, { docs: d.docs || [] }).filter((x) => daysBetween(k, x.date) <= 7).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (dl) items.push(item(`${dl.text} ${dl.date === k ? "today" : `by ${dayName(dl.date, k)}`}`, { href, tag: "deadline" }));
  return sec("travel", g.active.includes(t) ? "On your trip" : "Travel", "ok", items);
}
/**
 * Money dates other than bills (Sprint 07): card payments, loan payments in and out, trial ends and expected income in the
 * next `days`. Expected money is labelled expected; nothing here is a balance. None recorded: no section.
 */
export function moneyDatesSection(d, { days = 7 } = {}) {
  const k = d.today;
  const trials = (d.bills || []).filter((b) => b.status === "trial");
  if (!trials.length && !(d.accounts || []).some((a) => a.type === "credit" && a.dueDay) && !(d.loans || []).length && !(d.hq?.wealth?.expected || []).length) return null;
  const cur = d.hq?.wealth?.currency || "USD";
  const amt = (m) => (m.amount != null ? ` · ${new Intl.NumberFormat("en-US", { style: "currency", currency: m.currency || cur, maximumFractionDigits: 0 }).format(m.amount)}` : "");
  const rows = finCalendar({ bills: trials, accounts: d.accounts || [], loans: d.loans || [], expected: d.hq?.wealth?.expected || [] }, k, addDays(k, days))
    .filter((m) => !m.undated && m.kind !== "bill" && m.kind !== "subscription");
  if (!rows.length) return sec("moneydates", "Money dates", "empty", [], `No card, loan or expected payments in the next ${days} days.`);
  return sec("moneydates", "Money dates", "ok", rows.slice(0, 5).map((m) => item(`${dayName(m.date, k)}: ${m.title}${amt(m)}${m.minimum ? " (minimum)" : ""}`, { href: m.ref?.k === "loan" ? `#/loans?id=${encodeURIComponent(m.ref.id)}` : "#/bills", tag: m.expected ? "expected" : m.autopay ? "autopay" : "" })), "From the due dates, terms and expected payments you recorded.");
}

/**
 * Sprint 10: what your other apps sent that matters soon (Ecosystem Bridge): Specular HQ deadlines, meetings and
 * commitments in the next two days, Entertainment OS releases this week. Only when something was received; each
 * item says which app it came from. Nothing received: no section (not "nothing due").
 */
export function linkedSection(d, { days = 2 } = {}) {
  const rows = (d.bridged || []).filter((r) => !r.deleted && !r.hidden && r.payload);
  if (!rows.length) return null;
  const k = d.today, until = addDays(k, days), week = addDays(k, 7), items = [];
  const on = (r) => r.payload.due || r.payload.date || String(r.payload.start || "").slice(0, 10);
  const src = { "specular-hq": "Specular HQ", "entertainment-os": "Entertainment OS" };
  const biz = rows.filter((r) => r.app === "specular-hq" && ["deadline", "meeting", "commitment", "production"].includes(r.type) && on(r) >= k && on(r) <= until && r.payload.status !== "cancelled" && r.payload.status !== "done")
    .sort((a, b) => on(a).localeCompare(on(b)));
  for (const r of biz.slice(0, 4)) items.push(item(`${r.payload.title}: ${r.type === "deadline" ? "due" : r.type === "production" ? "production" : "meeting"} ${on(r) === k ? "today" : dayName(on(r), k)}`, { href: "#/ecosystem?app=specular-hq", basis: src[r.app], tag: r.type === "deadline" ? "deadline" : undefined }));
  const rel = rows.filter((r) => r.app === "entertainment-os" && r.type === "release" && on(r) >= k && on(r) <= week).sort((a, b) => on(a).localeCompare(on(b)));
  for (const r of rel.slice(0, 2)) items.push(item(`${r.payload.title} comes out ${on(r) === k ? "today" : dayName(on(r), k)}`, { href: "#/ecosystem?app=entertainment-os", basis: src[r.app] }));
  if (!items.length) return null;
  return sec("linked", "From your other apps", "ok", items);
}

export function morningBriefing(d) {
  const k = d.today, out = [];
  // the day's schedule
  const occ = eventsOn(d.events, k).filter((o) => o.date === k || o.allDay);
  const timed = occ.filter((o) => !o.allDay && o.start != null).sort((a, b) => a.start - b.start);
  const allDay = occ.filter((o) => o.allDay || o.start == null);
  if (!d.events?.length) out.push(sec("schedule", "Today's schedule", "unavailable", [], "No calendar yet: add events or connect Google Calendar."));
  else if (!occ.length) out.push(sec("schedule", "Today's schedule", "empty", [], "Nothing on the calendar today."));
  else {
    const busy = timed.reduce((s, o) => s + Math.max(0, (o.finish ?? o.start + 60) - o.start), 0);
    out.push(sec("schedule", "Today's schedule", "ok", [
      ...timed.slice(0, 5).map((o) => item(`${t12(hhmmOf(o.start), d.hq?.display?.clock)} ${o.ev.title}`, { href: "#/calendar?v=day" })),
      ...allDay.slice(0, 2).map((o) => item(`All day: ${o.ev.title}`)),
    ], `${plural(timed.length, "timed event")}, about ${fmtDur(busy)} booked.`));
  }
  // conflicts
  const clashes = conflictsOn(d.events, k);
  if (clashes.length) out.push(sec("conflicts", "Possible conflicts", "ok", clashes.slice(0, 3).map((c) => item(`${c.a.ev.title} overlaps ${c.b.ev.title}`, { href: "#/calendar?v=day" })), "Worked out from event times."));
  // coming up (next 3 days)
  const soon = eventsBetween(d.events, addDays(k, 1), addDays(k, 3)).filter((o) => o.date > k).slice(0, 4);
  if (soon.length) out.push(sec("soon", "Coming up", "ok", soon.map((o) => item(`${dayName(o.date, k)}${o.start != null && !o.allDay ? ` ${t12(hhmmOf(o.start), d.hq?.display?.clock)}` : ""}: ${o.ev.title}`))));
  // priorities and reminders
  const b = taskBuckets(d.tasks, k);
  const pr = (d.plan?.priorities || []).filter((p) => !p.done);
  const suggested = pr.length ? pr.slice(0, 3).map((p) => item(p.title, { tag: "your priority" }))
    : [...b.overdue, ...b.today].slice(0, 3).map((t) => item(t.title, { tag: t.due && t.due < k ? "overdue" : "due today", href: "#/tasks?l=today" }));
  out.push(sec("priorities", "Suggested priorities", suggested.length ? "ok" : d.tasks?.length ? "empty" : "unavailable", suggested,
    pr.length ? "The priorities you set for today." : suggested.length ? "Basis: tasks overdue or due today, earliest first. Set your own priorities to replace these." : d.tasks?.length ? "Nothing due today." : "No tasks yet."));
  const waiting = (d.captures || []).filter((c) => c.status === "inbox").length;
  if (b.overdue.length || waiting) out.push(sec("reminders", "Personal reminders", "ok", [
    b.overdue.length ? item(`${plural(b.overdue.length, "task")} past their date`, { href: "#/tasks?l=today" }) : null,
    waiting ? item(`${plural(waiting, "capture")} waiting to be filed`, { href: "#/capture" }) : null,
  ].filter(Boolean)));
  // email
  if (!d.mail) out.push(sec("mail", "Email", "unavailable", [], "Email isn't connected."));
  else {
    const c = d.mail.counts?.cats || {};
    const top = (d.mail.needsReply || []).slice(0, 3).map((t) => item(`${senderName(t.from)}: ${t.subject || "(no subject)"}`, { href: threadHref(t.id) }));
    out.push(sec("mail", "Email", c.action || c.important ? "ok" : "empty", top, c.action ? `${plural(c.action, "conversation")} need a reply${c.important ? `, ${c.important} marked important` : ""}.` : "Nothing waiting on a reply."));
  }
  // health
  const yday = addDays(k, -1);
  const health = [];
  const slept = d.sleepOf?.(d.days?.[k]) ?? d.sleepOf?.(d.days?.[yday]) ?? null;
  const night = d.sleepOf?.(d.days?.[k]) != null ? d.days?.[k] : d.days?.[yday];
  if (slept != null) health.push(item(`Slept ${fmtDur(slept)}${d.g?.sleepHours ? ` (your target is ${d.g.sleepHours}h)` : ""}`, { basis: night?.src?.bed === "apple" ? "Apple Health (not logged by you)" : "logged by you" }));
  const ySteps = d.days?.[yday]?.steps;
  if (ySteps != null) health.push(item(`${fmtInt(ySteps)} steps yesterday`, { basis: d.days[yday].src?.steps === "apple" ? "Apple Health" : "your count" }));
  if (d.trainingToday) health.push(item(d.trainingToday === "rest" ? "A rest day in your plan" : `Planned today: ${d.trainingToday}`));
  out.push(sec("health", "Health", health.length ? "ok" : "unavailable", health, health.length ? "" : "No sleep or steps recorded for last night or yesterday."));
  // money due
  const bills = billsSoon(d.bills, k, 7);
  const ren = renewalsSoon(d.renewals, k, 14).filter((x) => x.inDays <= 14);
  if (!d.bills?.length && !d.renewals?.length) out.push(sec("money", "Bills and renewals", "unavailable", [], "No bills or renewals recorded."));
  else out.push(sec("money", "Bills and renewals", bills.length || ren.length ? "ok" : "empty", [
    ...bills.slice(0, 3).map((x) => item(`${x.b.name}: ${x.inDays < 0 ? "overdue" : x.inDays === 0 ? "due today" : `due in ${plural(x.inDays, "day")}`}${x.b.autopay ? " (autopay)" : ""}`, { href: "#/bills" })),
    ...ren.slice(0, 2).map((x) => item(`${x.r.title} renews ${x.inDays <= 0 ? "now" : `in ${plural(x.inDays, "day")}`}`, { href: "#/admin" })),
  ], bills.length || ren.length ? "" : "Nothing due this week."));
  const md = moneyDatesSection(d);
  if (md) out.push(md);
  const tr = travelSection(d);
  if (tr) out.splice(1, 0, tr); // right after the schedule: a trip shapes the day
  const ln = linkedSection(d);
  if (ln) out.splice(tr ? 2 : 1, 0, ln); // business commitments shape the day too
  return out;
}

export function eveningReview(d) {
  const k = d.today, out = [];
  const b = taskBuckets(d.tasks, k);
  const doneToday = (d.tasks || []).filter((t) => t.status === "done" && dayOfIso(t.completedAt, d.dayOf) === k);
  const hs = (d.habits || []).filter((h) => !h.paused && !h.archived && habitScheduled(h, k)).map((h) => ({ h, s: habitStatus(h, k, d.src || {}) }));
  const met = hs.filter((x) => x.s.metToday), open = hs.filter((x) => !x.s.metToday && !x.h.optional);
  const focus = timeTotals(d.entries || [], d.hq?.time?.categories || [], k, k);
  out.push(sec("done", "Done today", doneToday.length || met.length || focus.total ? "ok" : "empty", [
    ...doneToday.slice(0, 5).map((t) => item(t.title)),
    met.length ? item(`${plural(met.length, "habit")} done: ${met.map((x) => x.h.title).slice(0, 4).join(", ")}`) : null,
    focus.total ? item(`${fmtDur(focus.total)} recorded${focus.focus ? `, ${fmtDur(focus.focus)} of it focus` : ""}`, { basis: "your time log" }) : null,
  ].filter(Boolean), doneToday.length || met.length || focus.total ? "" : "Nothing marked done today, which is fine: not everything gets recorded."));
  const remaining = [...b.today, ...b.overdue].filter((t, i, a) => a.indexOf(t) === i);
  out.push(sec("left", "Still open", remaining.length || open.length ? "ok" : "empty", [
    ...remaining.slice(0, 4).map((t) => item(t.title, { tag: t.due < k ? "overdue" : "due today", href: "#/tasks?l=today" })),
    open.length ? item(`${plural(open.length, "habit")} not done yet: ${open.map((x) => x.h.title).slice(0, 4).join(", ")}`, { href: "#/habits" }) : null,
  ].filter(Boolean), remaining.length || open.length ? "Optional habits aren't counted." : "Nothing left for today."));
  const day = d.days?.[k];
  const act = [];
  if (day?.workout) act.push(item(`Trained today${(day.workouts || [])[0]?.type ? ` (${day.workouts[0].type})` : ""}`));
  if (day?.steps != null) act.push(item(`${fmtInt(day.steps)} steps${d.stepTarget ? ` of ${fmtInt(d.stepTarget)}` : ""}`, { basis: day.src?.steps === "apple" ? "Apple Health" : "your count" }));
  out.push(sec("activity", "Training and activity", act.length ? "ok" : "unavailable", act, act.length ? "" : "No workout or step count recorded today."));
  // tomorrow
  const t = addDays(k, 1);
  const tom = eventsOn(d.events, t).filter((o) => o.date === t && !o.allDay && o.start != null).sort((a, z) => a.start - z.start);
  const dueT = b.upcoming.filter((x) => x.due === t);
  const billsT = billsSoon(d.bills, k, 1).filter((x) => x.inDays === 1);
  out.push(sec("tomorrow", "Ready for tomorrow", tom.length || dueT.length || billsT.length ? "ok" : "empty", [
    tom[0] ? item(`First up: ${t12(hhmmOf(tom[0].start), d.hq?.display?.clock)} ${tom[0].ev.title}${tom.length > 1 ? ` (+${tom.length - 1} more)` : ""}`, { href: "#/calendar?v=day" }) : null,
    ...dueT.slice(0, 3).map((x) => item(`Due: ${x.title}`)),
    ...billsT.map((x) => item(`Bill due: ${x.b.name}`)),
  ].filter(Boolean), tom.length || dueT.length ? "" : "A clear start tomorrow."));
  return out;
}

/** The week so far (Monday start) against the week before, where there's enough to compare. */
export function weeklyReview(d) {
  const k = d.today, out = [];
  const ws = addDays(k, -((weekdayOf(k) + 6) % 7)), pws = addDays(ws, -7), pwe = addDays(ws, -1);
  const span = (a, b) => { const r = []; for (let x = a; x <= b; x = addDays(x, 1)) r.push(x); return r; };
  const week = span(ws, k), prev = span(pws, pwe);
  // time
  const tt = timeTotals(d.entries || [], d.hq?.time?.categories || [], ws, k);
  if (!tt.n) out.push(sec("time", "Time", "unavailable", [], "No time recorded this week."));
  else {
    const groups = Object.entries(tt.byGroup).sort((a, b) => b[1] - a[1]);
    const busiest = Object.entries(tt.byDay).sort((a, b) => b[1] - a[1])[0];
    out.push(sec("time", "Time", "ok", [
      item(`${fmtDur(tt.total)} recorded${tt.focus ? `, ${fmtDur(tt.focus)} focus` : ""}`, { basis: "your time log" }),
      ...groups.slice(0, 3).map(([g, m]) => item(`${g[0].toUpperCase()}${g.slice(1)}: ${fmtDur(m)} (${Math.round((m / tt.total) * 100)}%)`)),
      busiest ? item(`Most recorded on ${dayName(busiest[0], k)} (${fmtDur(busiest[1])})`) : null,
    ].filter(Boolean)));
  }
  // habits
  const hs = (d.habits || []).filter((h) => !h.paused && !h.archived).map((h) => ({ h, s: habitStatus(h, k, d.src || {}) }));
  out.push(sec("habits", "Habits", hs.length ? "ok" : "unavailable", hs.slice(0, 6).map(({ h, s }) => item(`${h.title}: ${s.weekTarget ? `${s.weekMet} of ${s.weekTarget} this week` : `${s.weekMet} ${s.weekMet === 1 ? "day" : "days"} this week`}`)), hs.length ? "Days asked for so far this week; future days aren't counted as missed." : "No habits yet."));
  // goals
  const goals = (d.goals || []).filter((g) => g.status === "active");
  const msDone = goals.flatMap((g) => (g.milestones || []).filter((m) => m.done && m.doneOn >= ws).map((m) => `${m.title} (${g.title})`));
  out.push(sec("goals", "Goals", goals.length ? "ok" : "unavailable", [
    ...msDone.slice(0, 3).map((t) => item(`Milestone reached: ${t}`)),
    ...goals.slice(0, 4).map((g) => { const p = goalProgress(g, d.src || {}); return item(`${g.title}: ${p.label}`); }),
  ], goals.length ? "" : "No active goals."));
  // health trends: only with three days of data on each side
  const trend = [];
  const series = (keys, f) => keys.map((x) => f(d.days?.[x])).filter((v) => v != null);
  const sNow = series(week, (x) => x?.steps ?? null), sPrev = series(prev, (x) => x?.steps ?? null);
  if (sNow.length >= 3 && sPrev.length >= 3) { const a = avg(sNow), p = avg(sPrev); trend.push(item(`Steps averaged ${fmtInt(a)} a day, ${fmtInt(Math.abs(a - p))} ${a >= p ? "more" : "fewer"} than the week before`, { basis: `${sNow.length} and ${sPrev.length} days with a count` })); }
  const zNow = series(week, (x) => (x ? d.sleepOf?.(x) ?? null : null)), zPrev = series(prev, (x) => (x ? d.sleepOf?.(x) ?? null : null));
  if (zNow.length >= 3 && zPrev.length >= 3) { const a = avg(zNow), p = avg(zPrev); trend.push(item(`Sleep averaged ${fmtDur(a)}, ${fmtDur(Math.abs(a - p))} ${a >= p ? "more" : "less"} than the week before`, { basis: `${zNow.length} and ${zPrev.length} logged nights` })); }
  const wNow = week.filter((x) => d.days?.[x]?.workout).length, wPrev = prev.filter((x) => d.days?.[x]?.workout).length;
  if (wNow || wPrev) trend.push(item(`${plural(wNow, "workout")} so far this week, ${wPrev} the week before`));
  out.push(sec("health", "Health trends", trend.length ? "ok" : "unavailable", trend, trend.length ? "Averages compare days with data only." : "Not enough days with data to compare weeks (three on each side)."));
  // spending
  if (!d.txns?.length) out.push(sec("money", "Spending", "unavailable", [], "No transactions recorded."));
  else {
    const cf = cashFlow(d.txns, ws, k, { accounts: d.accounts, base: d.hq?.wealth?.currency || "USD", fx: d.hq?.wealth?.fx || {} });
    const four = [1, 2, 3, 4].map((i) => cashFlow(d.txns, addDays(ws, -7 * i), addDays(ws, -7 * i + week.length - 1), { accounts: d.accounts, base: d.hq?.wealth?.currency || "USD", fx: d.hq?.wealth?.fx || {} }));
    const withData = four.filter((c) => c.n);
    const base = withData.length >= 2 ? avg(withData.map((c) => c.spending)) : null;
    const top = Object.entries(cf.byCat).sort((a, b) => b[1] - a[1])[0];
    out.push(sec("money", "Spending", cf.n ? "ok" : "empty", [
      item(`${money(cf.spending, d)} spent so far this week${base != null && base > 0 ? `, ${Math.round(Math.abs(cf.spending / base - 1) * 100)}% ${cf.spending >= base ? "above" : "below"} the same days of recent weeks` : ""}`, { basis: base != null ? `${withData.length} earlier weeks with transactions` : "recorded transactions" }),
      top ? item(`Most went to ${top[0]} (${money(top[1], d)})`) : null,
    ].filter(Boolean), cf.n ? "Transfers aren't spending." : "No transactions this week."));
  }
  // next week
  const next = eventsBetween(d.events, addDays(ws, 7), addDays(ws, 13));
  const nb = billsSoon(d.bills, k, 14).filter((x) => x.due >= addDays(ws, 7) && x.due <= addDays(ws, 13));
  out.push(sec("next", "Next week", next.length || nb.length ? "ok" : d.events?.length ? "empty" : "unavailable", [
    next.length ? item(`${plural(next.length, "event")} on the calendar`) : null,
    ...next.slice(0, 3).map((o) => item(`${dayName(o.date, k)}: ${o.ev.title}`)),
    ...nb.slice(0, 2).map((x) => item(`Bill: ${x.b.name}`)),
  ].filter(Boolean)));
  const md = moneyDatesSection({ ...d, today: addDays(ws, 7) }, { days: 6 });
  if (md && md.status === "ok") out.push({ ...md, title: "Money dates next week" });
  const tr = travelSection(d, { horizon: 14 });
  if (tr) out.push(tr);
  return out;
}

const hhmmOf = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function dayName(x, today) { if (x === today) return "Today"; if (x === addDays(today, 1)) return "Tomorrow"; return DAYS[weekdayOf(x)]; }
const dayOfIso = (iso, dayOf) => (iso ? (dayOf ? dayOf(iso) : String(iso).slice(0, 10)) : null);
const money = (v, d) => `${(d.hq?.wealth?.currency || "USD") === "USD" ? "$" : ""}${Math.round(v).toLocaleString("en-US")}${(d.hq?.wealth?.currency || "USD") === "USD" ? "" : ` ${d.hq.wealth.currency}`}`;
/**
 * Who a conversation is from, for a one-line summary. A thread's sender is { name, email } (js/hq/mail.js);
 * an older or hand-made one may be a "Name <email>" string. The name wins, then the address, then "Someone".
 */
export function senderName(from) {
  if (from && typeof from === "object") return String(from.name || "").trim() || String(from.email || "").trim() || "Someone";
  const s = String(from || "").trim();
  return s.replace(/\s*<[^>]*>\s*$/, "").replace(/^"(.*)"$/, "$1").trim() || s.replace(/^<|>$/g, "") || "Someone";
}
/** The Inbox address that opens one conversation (the Inbox reads `t`). */
export const threadHref = (id) => `#/inbox?t=${encodeURIComponent(id)}`;
export { toMin };
