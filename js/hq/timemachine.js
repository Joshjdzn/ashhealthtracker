/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the Time Machine and the monthly, quarterly and annual review
   stories (pure, tested in test/s10timemachine.test.js).
   Pick a month, a quarter or a year and see what was recorded then: money,
   goals, health, experiences, travel, time with people, entertainment,
   projects, decisions, learning and recorded time. Every line says what it
   rests on:
     recorded       a fact you logged (a transaction, a finished goal)
     reconstructed  worked out now from facts dated then (net worth from
                    the balances recorded on or before a date)
     snapshot       frozen when you saved a review for that period
     missing        nothing was recorded, said so, and never shown as zero
   Nothing is invented and journals are never read or scored. The story is
   written from these facts with fixed sentences, no AI; your own words
   (lessons from decisions, goals and reviews) are quoted as yours.
   ────────────────────────────────────────────────────────────────────────── */

const MO_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (x) => String(x).padStart(2, "0");
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dtext = (k) => `${MO[Number(k.slice(5, 7)) - 1]} ${Number(k.slice(8, 10))}`;
/** "Nov 12–16", "Oct 29 – Nov 3", or one day. */
export const spanText = (a, b) => (!b || b === a ? dtext(a) : a.slice(0, 7) === b.slice(0, 7) ? `${dtext(a)}–${Number(b.slice(8, 10))}` : `${dtext(a)} – ${dtext(b)}`);
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const listText = (xs, max = 3) => { const a = xs.slice(0, max); const more = xs.length - a.length; const s = a.length <= 1 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`; return more > 0 ? `${a.join(", ")} and ${plural(more, "more")}` : s; };

/**
 * A period from its id ("2026-11" month, "2026-Q4" quarter, "2026" year);
 * anything else means this month. → { kind, id, start, end, label, prev, next, partial, future }
 */
export function periodOf(spec, today) {
  const ty = Number(today.slice(0, 4)), tm = Number(today.slice(5, 7));
  let m = /^(\d{4})-(\d{2})$/.exec(spec || ""), q = /^(\d{4})-Q([1-4])$/.exec(spec || ""), y = /^(\d{4})$/.exec(spec || "");
  let kind, yr, a, b, label, prev, next;
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
    kind = "month"; yr = Number(m[1]); const mo = Number(m[2]);
    a = `${yr}-${pad(mo)}-01`; b = `${yr}-${pad(mo)}-${pad(lastDay(yr, mo))}`; label = `${MO_LONG[mo - 1]} ${yr}`;
    prev = mo === 1 ? `${yr - 1}-12` : `${yr}-${pad(mo - 1)}`; next = mo === 12 ? `${yr + 1}-01` : `${yr}-${pad(mo + 1)}`;
  } else if (q) {
    kind = "quarter"; yr = Number(q[1]); const n = Number(q[2]);
    a = `${yr}-${pad(n * 3 - 2)}-01`; b = `${yr}-${pad(n * 3)}-${pad(lastDay(yr, n * 3))}`; label = `Q${n} ${yr}`;
    prev = n === 1 ? `${yr - 1}-Q4` : `${yr}-Q${n - 1}`; next = n === 4 ? `${yr + 1}-Q1` : `${yr}-Q${n + 1}`;
  } else if (y) {
    kind = "year"; yr = Number(y[1]); a = `${yr}-01-01`; b = `${yr}-12-31`; label = String(yr); prev = String(yr - 1); next = String(yr + 1);
  } else return periodOf(`${ty}-${pad(tm)}`, today);
  return { kind, id: kind === "month" ? a.slice(0, 7) : kind === "quarter" ? `${yr}-Q${Math.ceil(Number(a.slice(5, 7)) / 3)}` : String(yr), start: a, end: b, label, prev, next, partial: b > today && a <= today, future: a > today };
}

const inP = (k, p, today) => !!k && k >= p.start && k <= p.end && k <= today;

/**
 * Everything recorded in a period, section by section. Inputs are worked out
 * by the caller (so this stays pure):
 *   flow      cash flow over the period { income, spending, net, n } (n = transactions)
 *   worth     { start: { total, asOf } | null, end: { total, asOf } | null } net worth from balances on or before each end
 *   goals, trips, experiences, interactions, decisions, projects, books, bridged, principles, retros
 *   health    (k) → { steps, sleep, water, workout } or null (only days with something logged)
 *   time      { total, byCat: [{ name, minutes }] } recorded time in minutes
 *   names     (personId) → name
 * → { period, sections: [{ id, title, status, lines: [{ text, basis, href }], n }] }
 */
export function periodFacts(input, p, today) {
  const { flow = null, worth = null, goals = [], trips = [], experiences = [], interactions = [], decisions = [], projects = [], books = [], bridged = [], principles = [], health = () => null, time = null, names = () => "Someone", cur = (v) => String(Math.round(v)) } = input;
  const end = p.end < today ? p.end : today;
  const sections = [];
  const add = (id, title, lines, n) => sections.push({ id, title, lines, n, status: n > 0 ? "recorded" : "missing" });

  /* money */
  const money = [];
  if (flow && flow.n > 0) {
    money.push({ text: `${cur(flow.income)} in and ${cur(flow.spending)} out, from ${plural(flow.n, "transaction")}`, basis: "recorded", href: `#/transactions?from=${p.start}&to=${end}` });
    money.push({ text: flow.net >= 0 ? `${cur(flow.net)} more came in than went out` : `${cur(-flow.net)} more went out than came in`, basis: "recorded" });
  } else money.push({ text: "No transactions were recorded, so income and spending aren't shown", basis: "missing" });
  if (worth?.start && worth?.end) money.push({ text: `Net worth ${cur(worth.start.total)} → ${cur(worth.end.total)}`, basis: "reconstructed", note: `from the balances recorded on or before ${worth.start.asOf} and ${worth.end.asOf}` });
  else if (worth?.end) money.push({ text: `Net worth ${cur(worth.end.total)} at the end`, basis: "reconstructed", note: `from the balances recorded on or before ${worth.end.asOf}` });
  add("money", "Money", money, flow?.n || (worth?.end ? 1 : 0));

  /* goals */
  const done = goals.filter((g) => inP(g.completedOn, p, today));
  const started = goals.filter((g) => inP(g.start, p, today) && !done.includes(g));
  const ms = goals.flatMap((g) => (g.milestones || []).filter((m) => m.done && inP(m.doneOn, p, today)).map((m) => ({ g, m })));
  const gl = [];
  if (done.length) gl.push({ text: `Reached ${listText(done.map((g) => g.title))}`, basis: "recorded", href: "#/goals", items: done.map((g) => g.title) });
  if (ms.length) gl.push({ text: `${plural(ms.length, "milestone")} done`, basis: "recorded", href: "#/goaltree" });
  if (started.length) gl.push({ text: `Started ${listText(started.map((g) => g.title))}`, basis: "recorded", href: "#/goals" });
  add("goals", "Goals", gl.length ? gl : [{ text: "No goals were finished or started", basis: "missing" }], done.length + ms.length + started.length);

  /* health: averages of the days that have something logged; other days are unknown, not zero */
  const days = [];
  for (let k = p.start; k <= end; k = nextDay(k)) { const h = health(k); if (h) days.push(h); }
  const avg = (f) => { const v = days.map(f).filter((x) => x != null && Number.isFinite(x)); return v.length ? { v: v.reduce((a, b) => a + b, 0) / v.length, n: v.length } : null; };
  const steps = avg((d) => d.steps), sleep = avg((d) => d.sleep), workouts = days.filter((d) => d.workout).length;
  const hl = [];
  if (days.length) hl.push({ text: `Something logged on ${plural(days.length, "day")}`, basis: "recorded", href: "#/history" });
  if (steps) hl.push({ text: `${Math.round(steps.v).toLocaleString("en-US")} steps a day on average, over the ${plural(steps.n, "day")} with steps`, basis: "recorded", href: "#/steps" });
  if (sleep) hl.push({ text: `${sleep.v.toFixed(1)} hours of sleep on average, over ${plural(sleep.n, "night")} recorded`, basis: "recorded", href: "#/sleep" });
  if (workouts) hl.push({ text: `Worked out on ${plural(workouts, "day")}`, basis: "recorded", href: "#/fitness" });
  add("health", "Health", hl.length ? hl : [{ text: "Nothing was logged, so no averages are shown", basis: "missing" }], days.length);

  /* experiences */
  const ex = experiences.filter((e) => !e.archived && (e.status === "done" || e.kind === "memory") && inP(e.date, p, today));
  add("experiences", "Experiences", ex.length ? [{ text: listText(ex.map((e) => e.title), 4), basis: "recorded", href: `#/archive?y=${p.start.slice(0, 4)}`, items: ex.map((e) => e.title) }, ...(ex.some((e) => e.highlight || e.favorite) ? [{ text: `Highlights you flagged: ${listText(ex.filter((e) => e.highlight || e.favorite).map((e) => e.title))}`, basis: "recorded" }] : [])] : [{ text: "No experiences were recorded", basis: "missing" }], ex.length);

  /* travel: trips overlapping the period */
  const tr = trips.filter((t) => !t.archived && t.status !== "cancelled" && t.start && t.start <= p.end && (t.end || t.start) >= p.start && t.start <= today);
  add("travel", "Travel", tr.length ? tr.map((t) => ({ text: `${t.name}${t.destination && t.destination !== t.name ? ` (${t.destination})` : ""}, ${spanText(t.start, t.end)}${(t.end || t.start) > today ? ", still going" : ""}`, basis: "recorded", href: `#/trip?id=${encodeURIComponent(t.id)}` })) : [{ text: "No trips", basis: "missing" }], tr.length);

  /* people: counts of moments you logged (private ones are left out), never a ranking of people */
  const its = interactions.filter((i) => !i.archived && !i.private && inP(i.date, p, today));
  const seen = new Map();
  for (const i of its) for (const id of i.people || []) seen.set(id, (seen.get(id) || 0) + 1);
  const inPerson = its.filter((i) => ["meeting", "outing", "meal", "trip", "celebration", "event", "project"].includes(i.type)).length;
  add("people", "People", its.length ? [{ text: `${plural(its.length, "moment")} with ${plural(seen.size, "person", "people")} logged${inPerson ? `, ${inPerson} in person` : ""}`, basis: "recorded", href: "#/people" }, ...(seen.size ? [{ text: `With ${listText([...seen.keys()].map(names), 4)}`, basis: "recorded" }] : [])] : [{ text: "No time with people was logged", basis: "missing" }], its.length);

  /* entertainment: completions Entertainment OS shared (only if you connected it) */
  const ent = bridged.filter((b) => !b.deleted && !b.hidden && b.category === "entertainment.completed" && inP(String(b.payload?.completedAt || "").slice(0, 10), p, today));
  add("entertainment", "Entertainment", ent.length ? [{ text: `Finished ${listText(ent.map((b) => b.payload?.title || "something"), 4)}`, basis: "recorded", href: "#/ecosystem", note: "shared by Entertainment OS" }] : [{ text: "Nothing finished was shared by Entertainment OS", basis: "missing" }], ent.length);

  /* projects */
  const pms = projects.flatMap((x) => (x.milestones || []).filter((m) => m.done && inP(m.doneOn, p, today)).map((m) => ({ x, m })));
  const pdone = projects.filter((x) => x.status === "done" && inP(x.doneOn || x.end, p, today));
  const pl = [];
  if (pdone.length) pl.push({ text: `Finished ${listText(pdone.map((x) => x.title))}`, basis: "recorded", href: "#/projects" });
  if (pms.length) pl.push({ text: `${plural(pms.length, "project milestone")} done`, basis: "recorded", href: "#/projects?v=timeline" });
  add("projects", "Projects", pl.length ? pl : [{ text: "No project milestones were marked done", basis: "missing" }], pdone.length + pms.length);

  /* decisions */
  const dec = decisions.filter((d) => !d.archived && d.chosen && inP(d.date, p, today));
  add("decisions", "Decisions", dec.length ? [{ text: `Decided: ${listText(dec.map((d) => d.title))}`, basis: "recorded", href: "#/mind" }] : [{ text: "No decisions with a choice were dated in this period", basis: "missing" }], dec.length);

  /* learning */
  const bk = books.filter((b) => b.status === "done" && inP(b.finished, p, today));
  add("learning", "Learning", bk.length ? [{ text: `Finished ${listText(bk.map((b) => b.title))}`, basis: "recorded", href: "#/reading" }] : [{ text: "No books were marked finished", basis: "missing" }], bk.length);

  /* time */
  add("time", "Recorded time", time?.total ? [{ text: `${Math.round(time.total / 60)} hours recorded${time.byCat?.length ? `, most on ${listText(time.byCat.slice(0, 3).map((c) => c.name))}` : ""}`, basis: "recorded", href: "#/hours" }] : [{ text: "No time was recorded", basis: "missing" }], time?.total ? 1 : 0);

  /* your own words: lessons written in this period (never generated) */
  const words = [
    ...decisions.filter((d) => d.lessons && d.status === "reviewed" && inP(d.reviewOn || d.date, p, today)).map((d) => ({ text: d.lessons, from: d.title })),
    ...goals.filter((g) => g.lessons && inP(g.completedOn || (g.updatedAt || "").slice(0, 10), p, today)).map((g) => ({ text: g.lessons, from: g.title })),
    ...principles.filter((x) => x.kind === "lesson" && inP(x.date, p, today)).map((x) => ({ text: x.text, from: x.from || "" })),
  ];
  return { period: p, sections, words };
}
function nextDay(k) { const d = new Date(`${k}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }

/**
 * The review story: short paragraphs written from the facts with fixed
 * sentences. Each sentence carries its basis so the page can mark it; what
 * wasn't recorded is listed once at the end rather than filled in.
 * → { title, parts: [{ id, text, basis, href }], missing: [titles], words }
 */
export function storyOf(facts) {
  const p = facts.period, parts = [], missing = [];
  const lead = p.kind === "month" ? `In ${p.label}` : p.kind === "quarter" ? `Over ${p.label}` : `In ${p.label}`;
  let first = true;
  for (const s of facts.sections) {
    if (s.status === "missing") { missing.push(s.title); continue; }
    for (const l of s.lines.filter((x) => x.basis !== "missing")) {
      const text = first ? `${lead}: ${lower(l.text)}.` : `${l.text}.`;
      first = false;
      parts.push({ id: s.id, text, basis: l.basis === "reconstructed" ? "reconstructed" : "confirmed", href: l.href || null, note: l.note || null });
    }
  }
  return { title: `${p.kind === "month" ? "Month" : p.kind === "quarter" ? "Quarter" : "Year"} in review: ${p.label}`, parts, missing, words: facts.words, partial: p.partial };
}
const lower = (s) => (/^[A-Z][a-z]/.test(s) && !/^(I|[A-Z][a-z]+ [A-Z])/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** The numbers frozen into a saved review, so later changes to records can be told apart. */
export function snapshotOf(facts, at) {
  const out = { at, period: facts.period.id, n: {} };
  for (const s of facts.sections) out.n[s.id] = s.n;
  const money = facts.sections.find((s) => s.id === "money");
  if (money) out.money = money.lines.filter((l) => l.basis === "recorded").map((l) => l.text).slice(0, 1)[0] || null;
  return out;
}
/** What changed since a review was saved: [{ id, title, then, now }] for sections whose count moved. */
export function sinceSnapshot(snap, facts) {
  if (!snap?.n) return [];
  return facts.sections.filter((s) => snap.n[s.id] != null && snap.n[s.id] !== s.n).map((s) => ({ id: s.id, title: s.title, then: snap.n[s.id], now: s.n }));
}
