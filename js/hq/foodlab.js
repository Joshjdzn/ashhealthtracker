/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: food, experiments and the opportunity radar (pure, tested in
   test/s10foodlab.test.js).
   Food: restaurants by place, who you went with, spending from visits you
   logged; cooking history; a week's menu turned into a shopping list minus
   what the pantry (your supplies) already has. Never about calories.
   Experiments: a baseline window against the experiment window, from your
   check-ins or a linked measure; an observation, never a cause. Plans that
   sound unsafe are refused.
   Radar: what you saved (deadlines, follow-ups, info that's getting old) and
   suggestions from your own records, each with its reason. No scraping, no
   buying, nothing invented.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, daysBetween } from "./recur.js";
import { toMinor, fromMinor } from "./money.js";

/* ── food ── */
/** Restaurants grouped by city then area, favourites first: [{ city, areas: [{ area, places }] }]. */
export function restaurantsByPlace(rs = []) {
  const by = new Map();
  for (const r of rs) {
    if (r.archived) continue;
    const city = r.city || "Somewhere", area = r.area || "";
    if (!by.has(city)) by.set(city, new Map());
    const m = by.get(city); if (!m.has(area)) m.set(area, []); m.get(area).push(r);
  }
  const ord = (a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (b.rating || 0) - (a.rating || 0) || a.name.localeCompare(b.name);
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([city, m]) => ({ city, areas: [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([area, places]) => ({ area, places: places.sort(ord) })) }));
}
/** Places you've been with a person: [{ r, visits, last }]. */
export function placesWith(rs = [], personId) {
  return rs.filter((r) => !r.archived).map((r) => { const vs = (r.visits || []).filter((v) => (v.people || []).includes(personId)); return { r, visits: vs.length, last: vs.map((v) => v.date).sort().at(-1) || null }; })
    .filter((x) => x.visits).sort((a, b) => String(b.last).localeCompare(String(a.last)));
}
/** Eating out in a period from visits you logged (per currency; a visit without a cost isn't zero, it's uncounted). */
export function diningSpend(rs = [], from, to) {
  const out = {}; let counted = 0, uncounted = 0;
  for (const r of rs) for (const v of r.visits || []) {
    if (v.date < from || v.date > to) continue;
    if (v.cost == null) { uncounted += 1; continue; }
    const c = v.currency || "USD"; out[c] = (out[c] || 0) + toMinor(v.cost, c); counted += 1;
  }
  return { byCurrency: Object.fromEntries(Object.entries(out).map(([c, m]) => [c, fromMinor(m, c)])), counted, uncounted };
}
/** A week's menu as a shopping list: each ingredient once, minus pantry items you have (supplies marked ok). */
export function shoppingFromMenu(menu, supplies = []) {
  const have = new Set(supplies.filter((s) => !s.archived && (s.status || "ok") === "ok").map((s) => s.name.toLowerCase().trim()));
  const need = new Map();
  for (const d of menu?.days || []) for (const i of d.ingredients || []) { const key = i.toLowerCase().trim(); if (!key || have.has(key)) continue; if (!need.has(key)) need.set(key, { name: i.trim(), for: [] }); need.get(key).for.push(d.dish); }
  return [...need.values()].sort((a, b) => a.name.localeCompare(b.name));
}
/** What you cook most and what you'd make again. */
export function cookingStats(cooks = []) {
  const by = new Map();
  for (const c of cooks) { if (c.archived) continue; const k = c.dish.toLowerCase().trim(); const e = by.get(k) || { dish: c.dish, n: 0, last: "", again: false }; e.n += 1; if (c.date > e.last) e.last = c.date; e.again = e.again || !!c.again; by.set(k, e); }
  return [...by.values()].sort((a, b) => b.n - a.n || b.last.localeCompare(a.last));
}

/* ── experiments ── */
const UNSAFE = /\b(starv\w*|no food|stop eating|(water|dry|juice)[- ]fast\w*|fast(ing)? for \d+ days?|under \d{3,4} ?(kcal|calories)|(below|under) \d{3,4} ?(kcal|calories)|no sleep|skip(ping)? sleep|dehydrat\w*|stop (taking )?(my )?medication|double (the |my )?dose)\b/i;
/** Plans Ash won't help run: extreme restriction, no sleep, dehydration, changing medication. */
export const unsafeExperiment = (text = "") => UNSAFE.test(String(text));
/**
 * Baseline vs experiment: averages of the values recorded in each window (check-ins first, else a linked measure via
 * `valueOn(date)`). Days with nothing are left out, not zero. → { baseline: {avg, n, from, to}, during: {avg, n, from, to}, change, note }
 */
export function experimentCompare(ex, today, valueOn = null) {
  if (!ex?.start) return null;
  const end = ex.end && ex.end < today ? ex.end : today;
  const bDays = ex.baselineDays || 14, bFrom = addDays(ex.start, -bDays), bTo = addDays(ex.start, -1);
  const ck = new Map((ex.checkins || []).map((c) => [c.date, c.value]));
  const val = (k) => (ck.has(k) ? ck.get(k) : valueOn ? valueOn(k) : null);
  const stat = (a, b) => { const xs = []; for (let k = a; k <= b; k = addDays(k, 1)) { const v = val(k); if (v != null && Number.isFinite(Number(v))) xs.push(Number(v)); } return { avg: xs.length ? Math.round((xs.reduce((x, y) => x + y, 0) / xs.length) * 100) / 100 : null, n: xs.length, from: a, to: b }; };
  const baseline = stat(bFrom, bTo), during = ex.start <= end ? stat(ex.start, end) : { avg: null, n: 0, from: ex.start, to: end };
  const change = baseline.avg != null && during.avg != null ? Math.round((during.avg - baseline.avg) * 100) / 100 : null;
  return { baseline, during, change, days: daysBetween(ex.start, end) + 1, note: "An observation from what was recorded: many things change at once, so it doesn't show cause." };
}

/* ── the opportunity radar ── */
/** Saved items: due soon, follow-ups, and info older than `staleDays` (labelled, never hidden). */
export function radarSaved(ops = [], today, staleDays = 30) {
  return ops.filter((o) => !o.archived && (o.status === "saved" || o.status === "followup" || !o.status))
    .map((o) => ({ o, daysLeft: o.deadline ? daysBetween(today, o.deadline) : null, expired: !!o.deadline && o.deadline < today, stale: !o.checkedOn || daysBetween(o.checkedOn, today) > staleDays, followNow: o.status === "followup" && (!o.followUp || o.followUp <= today) }))
    .sort((a, b) => Number(b.followNow) - Number(a.followNow) || Number(a.expired) - Number(b.expired) || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
}
/** Suggestions from your own records, each with its reason. Never from outside sources Ash can't verify. */
export function radarFromRecords({ bridged = [], experiences = [], trips = [], topics = [], restaurants = [] } = {}, today) {
  const out = [];
  for (const r of bridged) if (r.app === "entertainment-os" && r.type === "release" && r.payload?.date >= today && daysBetween(today, r.payload.date) <= 30) out.push({ key: `rel:${r.id}`, type: "release", title: r.payload.title, when: r.payload.date, why: "An upcoming release Entertainment OS shares with you" });
  for (const e of experiences) if (!e.archived && e.status === "someday" && (e.kind === "bucket" || e.kind === "activity" || e.kind === "place")) out.push({ key: `exp:${e.id}`, type: "experience", title: e.title, why: "On your bucket list with no plan yet" });
  for (const t of trips) if (!t.archived && t.status === "idea") out.push({ key: `trip:${t.id}`, type: "travel", title: t.name, why: "A trip idea without dates" });
  for (const t of topics) if (!t.archived && t.status === "someday") out.push({ key: `topic:${t.id}`, type: "learning", title: t.name, why: "Something you'd like to learn, marked someday" });
  for (const r of restaurants) if (!r.archived && r.status === "want") out.push({ key: `rest:${r.id}`, type: "experience", title: r.name, why: `A place you want to try${r.city ? ` in ${r.city}` : ""}` });
  return out;
}
