/* Ash HQ: cross-department recommendations (Sprint 11 §16). Pure and Node-importable.

   Suggestions drawn from the systems built in Sprint 11, in the same shape
   as the Insights recommendations so they share one feedback loop: each
   has why, the records it comes from, how much effort it takes, how
   time-sensitive it is, and where to act. Nothing is done for you. Each
   suggestion's `sig` changes only when its facts change, so a dismissed one
   stays away until something is different. */

import { caseQueue, caseState } from "./lifeadmin.js";
import { occasionsAhead } from "./gifts.js";
import { researchState } from "./research.js";
import { benefitsView, receivables } from "./wealth4.js";
import { daysBetween } from "./recur.js";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const when = (days) => (days == null ? "whenever" : days <= 1 ? "today" : days <= 7 ? "this week" : "this month");

/**
 * input: { lib, today, appts (appointmentList rows), catchups ([{ p, days }]), memories ([{ title, yearsAgo, k, id }]) }
 * → [{ id, type, cat, weight, title, why, evidence: [{ k, id, title }], effort, when, href, sig }]
 */
export function crossRecs({ lib = {}, today, appts = [], catchups = [], memories = [] } = {}) {
  const out = [];
  const L = (k) => (lib[`${k}s`] || []).filter((r) => !r.archived);
  const add = (r) => out.push({ effort: "a few minutes", ...r, type: r.type || r.id.split(":")[0] });

  // admin: cases overdue or due a follow-up
  const q = caseQueue(L("admincase"), today).filter((c) => { const s = caseState(c, today); return s.overdue || s.followDue || s.waitingLong; });
  if (q.length) add({ id: "cases", cat: "lifestyle", weight: 3, title: plural(q.length, "case") + " to chase", why: q.slice(0, 3).map((c) => `${c.title}: ${caseState(c, today).next}`).join("; "), evidence: q.slice(0, 5).map((c) => ({ k: "admincase", id: c.id, title: c.title })), when: "this week", href: "#/cases", sig: q.map((c) => `${c.id}:${c.status}:${c.followUp || ""}`).join("|") });

  // preparation: appointments in the next 3 days with preparation left
  const prep = appts.filter((a) => !a.medical && a.date >= today && daysBetween(today, a.date) <= 3 && a.prep.total > a.prep.done);
  if (prep.length) add({ id: "appt-prep", cat: "time", weight: 3, title: `Get ready for ${prep[0].title}${prep.length > 1 ? ` and ${plural(prep.length - 1, "other")}` : ""}`, why: prep.map((a) => `${a.title} on ${a.date}: ${a.prep.total - a.prep.done} thing${a.prep.total - a.prep.done === 1 ? "" : "s"} to prepare`).join("; "), evidence: prep.map((a) => ({ k: "appt", id: a.id, title: a.title })), when: when(daysBetween(today, prep[0].date)), href: "#/appointments", sig: prep.map((a) => `${a.id}:${a.prep.done}`).join("|") });

  // people: occasions in the next three weeks with nothing planned
  const occ = occasionsAhead(L("person"), L("gift"), today, 21).filter((o) => o.state === "none" || o.state === "idea");
  if (occ.length) add({ id: "gift-occasion", cat: "people", weight: 2, title: `${occ[0].p.name}'s ${occ[0].label.toLowerCase()} is ${occ[0].days <= 1 ? "very soon" : `in ${occ[0].days} days`}`, why: `${occ.map((o) => `${o.p.name} (${o.label.toLowerCase()}, ${o.date})`).join(", ")}: nothing planned yet.`, evidence: occ.map((o) => ({ k: "person", id: o.p.id, title: o.p.name })), when: when(occ[0].days), effort: "15 minutes", href: "#/gifts", sig: occ.map((o) => `${o.p.id}:${o.date}`).join("|") });
  // people: catch-ups that are due (from the rhythm you set)
  if (catchups.length) add({ id: "catchup", cat: "people", weight: 1, title: `Catch up with ${catchups[0].p.name}${catchups.length > 1 ? ` and ${plural(catchups.length - 1, "other")}` : ""}`, why: "You set a catch-up rhythm and it's been longer than that. Only from the rhythm you chose; nobody is ranked.", evidence: catchups.slice(0, 4).map((c) => ({ k: "person", id: c.p.id, title: c.p.name })), when: "this week", href: "#/social", sig: catchups.map((c) => c.p.id).join("|") });

  // money: card credits ending soon with value left, and money owed to you that's overdue
  const bv = benefitsView(L("account").filter((a) => a.type === "credit"), today).items.filter((x) => x.status === "expiring" && x.left);
  if (bv.length) add({ id: "benefits", cat: "wealth", weight: 2, title: `${plural(bv.length, "card credit")} ending soon`, why: bv.map((x) => `${x.b.name} (${x.a.name}): ${x.left} left until ${x.ends}`).join("; "), evidence: bv.map((x) => ({ k: "account", id: x.a.id, title: x.a.name })), when: when(bv[0].endsIn), href: "#/rewards", sig: bv.map((x) => `${x.b.id}:${x.used}`).join("|") });
  const owed = receivables({ cases: L("admincase"), today }).filter((r) => r.status === "overdue");
  if (owed.length) add({ id: "owed", cat: "wealth", weight: 2, title: `${plural(owed.length, "payment")} owed to you ${owed.length === 1 ? "is" : "are"} overdue`, why: owed.slice(0, 3).map((r) => `${r.what}${r.who ? ` (${r.who})` : ""}`).join(", "), evidence: owed.slice(0, 5).map((r) => ({ k: r.key.split(":")[0], id: r.key.split(":")[1], title: r.what })), when: "this week", href: "#/owed", sig: owed.map((r) => r.key).join("|") });

  // purchases: a decision date that's close
  const rs = L("research").filter((r) => !["bought", "dropped"].includes(r.status) && r.decideBy && daysBetween(today, r.decideBy) <= 5);
  if (rs.length) add({ id: "research", cat: "lifestyle", weight: 1, title: `Decide on ${rs[0].title}`, why: `${rs.map((r) => `${r.title}: ${researchState(r, today).line}, decide by ${r.decideBy}`).join("; ")}.`, evidence: rs.map((r) => ({ k: "research", id: r.id, title: r.title })), when: when(daysBetween(today, rs[0].decideBy)), effort: "15 minutes", href: `#/research?id=${encodeURIComponent(rs[0].id)}`, sig: rs.map((r) => `${r.id}:${r.decideBy}`).join("|") });

  // projects: milestones due in the next week and not done
  const ms = L("project").filter((p) => p.status === "active").flatMap((p) => (p.milestones || []).filter((m) => !m.done && m.due && m.due >= today && daysBetween(today, m.due) <= 7).map((m) => ({ p, m })));
  if (ms.length) add({ id: "milestones", cat: "goals", weight: 2, title: `${ms[0].m.title} is due ${daysBetween(today, ms[0].m.due) === 0 ? "today" : `in ${daysBetween(today, ms[0].m.due)} days`}`, why: ms.map((x) => `${x.p.title}: ${x.m.title} (${x.m.due})`).join("; "), evidence: ms.map((x) => ({ k: "project", id: x.p.id, title: x.p.title })), when: when(daysBetween(today, ms[0].m.due)), effort: "varies", href: "#/projects", sig: ms.map((x) => `${x.p.id}:${x.m.title}`).join("|") });

  // places: somewhere on your want-to-visit list (a gentle one, at most weekly by its signature)
  const want = [...L("place").filter((p) => p.status === "wishlist" && !["city", "country", "airport", "station"].includes(p.category)), ...L("restaurant").filter((r) => r.status === "want")];
  if (want.length) { const pick = want[Number(today.replace(/-/g, "")) % want.length]; add({ id: "place-idea", cat: "lifestyle", weight: 0.5, title: `Somewhere new: ${pick.name}`, why: `It's on your want-to-visit list${pick.city ? ` in ${pick.city}` : ""}. Only a suggestion.`, evidence: [{ k: pick.cuisine !== undefined ? "restaurant" : "place", id: pick.id, title: pick.name }], when: "whenever", effort: "an evening", href: "#/places?st=wishlist", sig: `${pick.id}:${today.slice(0, 7)}` }); }

  // memories: on this day in earlier years
  if (memories.length) add({ id: "memory", cat: "lifestyle", weight: 0.5, title: `On this day: ${memories[0].title}`, why: `${memories[0].yearsAgo} year${memories[0].yearsAgo === 1 ? "" : "s"} ago, from your own records.`, evidence: memories.slice(0, 3).map((m) => ({ k: m.k, id: m.id, title: m.title })), when: "today", effort: "a minute", href: "#/memory", sig: `${memories[0].k}:${memories[0].id}:${today}` });
  return out;
}

/** The feedback a suggestion can get, and what each does. */
export const FEEDBACK = {
  useful: "Helpful", nothelpful: "Not helpful", incorrect: "Incorrect", irrelevant: "Not relevant", snoozed: "Later", dismissed: "Dismiss",
};
/**
 * Which suggestions to show, in order, given your feedback (hq.recs). never[type] hides a kind for good (until you turn it
 * back on); freq[type] "less" keeps only the strongest of that kind and drops weak ones, "more" lifts it. With learning
 * off, feedback doesn't reorder anything (dismiss and snooze still work).
 */
export function applyFeedback(recs, state = {}, today) {
  const items = state.items || {}, learn = state.learning !== false, never = state.never || {}, freq = state.freq || {};
  const score = {};
  if (learn) for (const [id, v] of Object.entries(items)) { const cat = recs.find((r) => r.id === id)?.cat || v.cat; if (cat) score[cat] = (score[cat] || 0) + ({ useful: 1, irrelevant: -1, nothelpful: -0.5, incorrect: -0.5 }[v.s] || 0); }
  const typeOf = (r) => r.type || String(r.id).split(":")[0];
  const kept = recs.filter((r) => {
    if (state.off?.[r.cat] || never[typeOf(r)]) return false;
    if (freq[typeOf(r)] === "less" && (r.weight || 0) < 2) return false;
    const v = items[r.id];
    if (!v) return true;
    if (v.s === "snoozed") return !(v.until && v.until > today);
    if (["dismissed", "irrelevant", "incorrect", "nothelpful"].includes(v.s)) return v.sig !== r.sig;
    return true;
  });
  const w = (r) => (r.weight || 0) + (learn ? (score[r.cat] || 0) * 0.5 + (freq[typeOf(r)] === "more" ? 2 : 0) : 0);
  return kept.sort((a, b) => w(b) - w(a));
}

/**
 * What Ash has learned, for the Personalization Centre (§15.2): each item says how it was learned (explicit: you set it;
 * inferred: from your feedback; temporary: until a date), how many observations, confidence, when it last changed, and
 * whether it's active. → { explicit: [...], inferred: [...], kinds: [...], temporary: [...], learning }
 */
export function learnedSummary(hq = {}, today) {
  const recs = hq.recs || {}, items = Object.entries(recs.items || {});
  const by = {};
  for (const [id, v] of items) {
    const cat = v.cat || "other";
    const x = (by[cat] ||= { cat, up: 0, down: 0, n: 0, last: null, ids: [] });
    x.n += 1; x.ids.push(id);
    if (v.s === "useful") x.up += 1; else if (["irrelevant", "nothelpful", "incorrect"].includes(v.s)) x.down += 1;
    if (v.at && (!x.last || v.at > x.last)) x.last = v.at;
  }
  const conf = (n) => (n >= 8 ? "high" : n >= 3 ? "medium" : "low");
  const inferred = Object.values(by).filter((x) => x.up || x.down).map((x) => ({ ...x, how: "inferred", effect: x.up > x.down ? "shown higher" : x.down > x.up ? "shown lower" : "no change", confidence: conf(x.up + x.down), active: recs.learning !== false }));
  const kinds = [...Object.entries(recs.freq || {}).map(([t, v]) => ({ type: t, how: "explicit", choice: v === "less" ? "Less often" : "More often" })), ...Object.entries(recs.never || {}).map(([t]) => ({ type: t, how: "explicit", choice: "Never" })), ...Object.keys(recs.off || {}).map((c) => ({ type: c, how: "explicit", choice: "Switched off", cat: true }))];
  const temporary = [...items.filter(([, v]) => v.s === "snoozed" && v.until && v.until > today).map(([id, v]) => ({ id, how: "temporary", what: `Suggestion “${id}” snoozed`, until: v.until })),
    ...(hq.modes?.active ? [{ id: `mode:${hq.modes.active}`, how: "temporary", what: `Life mode: ${hq.modes.active}`, until: hq.modes.until || null }] : [])];
  const m = hq.mail || {};
  const explicit = [
    m.vip?.length ? { what: `${m.vip.length} important sender${m.vip.length === 1 ? "" : "s"}`, where: "#/mailrules" } : null,
    m.muted?.length ? { what: `${m.muted.length} sender${m.muted.length === 1 ? "" : "s"} you see less of`, where: "#/mailrules" } : null,
    Object.keys(m.prio || {}).length ? { what: `${Object.keys(m.prio).length} conversation${Object.keys(m.prio).length === 1 ? "" : "s"} you set the priority of`, where: "#/inbox" } : null,
    (m.rules || []).length ? { what: `${m.rules.length} mail rule${m.rules.length === 1 ? "" : "s"}`, where: "#/mailrules" } : null,
    Object.keys(hq.autopilot?.levels || {}).length ? { what: `Autopilot levels for ${Object.keys(hq.autopilot.levels).length} area${Object.keys(hq.autopilot.levels).length === 1 ? "" : "s"}`, where: "#/autopilot" } : null,
    Object.values(hq.briefing?.deliver || {}).some(Boolean) ? { what: "Briefing delivery times", where: "#/briefing" } : null,
    Object.keys(hq.dataHealth?.dismissed || {}).length ? { what: `${Object.keys(hq.dataHealth.dismissed).length} data-health issue${Object.keys(hq.dataHealth.dismissed).length === 1 ? "" : "s"} you chose to leave`, where: "#/datahealth" } : null,
    (hq.analytics?.saved || []).length ? { what: `${hq.analytics.saved.length} saved report${hq.analytics.saved.length === 1 ? "" : "s"}`, where: "#/analytics" } : null,
  ].filter(Boolean).map((x) => ({ ...x, how: "explicit" }));
  return { explicit, inferred, kinds, temporary, learning: recs.learning !== false };
}
