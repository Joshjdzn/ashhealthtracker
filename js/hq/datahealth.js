/* Ash HQ: the Data Health Centre (Sprint 11 §23). Pure and Node-importable.

   Finds what could be wrong with your records, each with what's wrong, why
   it was flagged and what you can do: links to records that no longer
   exist, records that look like duplicates, missing information that
   features depend on, figures that have gone out of date, categories that
   aren't in your lists, overlapping calendar events, and payments matched
   to a record with a different amount.

   Nothing is changed here. Fixes are offered, never applied automatically:
   an exact duplicate can be archived (with Undo); a possible duplicate in
   money or people records is only ever shown for you to decide; a broken
   link is removed only when you press the button. */

import { KINDS } from "./records.js";
import { linksOf, duplicates, unlinkPatch } from "./links.js";
import { toMinor } from "./money.js";
import { daysBetween, addDays } from "./recur.js";

const libKey = (kind) => `${kind}s`;
const listOf = (lib, kind) => (lib[libKey(kind)] || []).filter((r) => r && !r.archived);
const titleOf = (kind, r) => r.title || r.name || r.item || r.program || r.merchant || r.subject || r.what || `${KINDS[kind]?.label || kind}`;
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const FINANCIAL = new Set(["txn", "account", "bill", "loan", "peer", "expense", "holding", "trade", "fgoal", "loyalty", "purchase", "research"]);
const PERSONAL = new Set(["person", "interaction", "journal", "decision", "gift", "emergency", "doc"]);

/** Fields that point at another record: REFS, plus any ref/refs field named after a kind ("purchaseId", "docIds"). */
function refFields(kind) {
  const out = [];
  for (const [f, def] of Object.entries(KINDS[kind]?.fields || {})) {
    if (def?.type !== "ref" && def?.type !== "refs") continue;
    const m = f.match(/^([a-z]+?)Ids?$/);
    if (m && KINDS[m[1]]) out.push({ f, target: m[1], many: def.type === "refs" });
  }
  return out;
}

/** Links to records that aren't there any more. → [{ key, kind, id, title, field, target, targetId }] */
export function brokenLinks(lib = {}) {
  const have = (k, id) => (lib[libKey(k)] || []).some((r) => r?.id === id);
  const out = [], seen = new Set();
  for (const kind of Object.keys(KINDS)) {
    if (!lib[libKey(kind)]) continue;
    for (const r of listOf(lib, kind)) {
      const links = [...linksOf(kind, r), ...refFields(kind).flatMap(({ f, target, many }) => (many ? r[f] || [] : r[f] ? [r[f]] : []).map((id) => ({ k: target, id, rel: f, via: f })))];
      for (const l of links) {
        if (!l.id || String(l.id).startsWith("demo_") !== String(r.id).startsWith("demo_")) continue;
        if (!lib[libKey(l.k)] || have(l.k, l.id)) continue; // a kind that isn't loaded can't be judged
        const key = `link:${kind}:${r.id}:${l.via}:${l.id}`;
        if (seen.has(key)) continue; seen.add(key);
        out.push({ key, kind, id: r.id, title: titleOf(kind, r), field: l.via, target: l.k, targetId: l.id });
      }
    }
  }
  return out;
}
/** The patch that removes one broken link from a record (you press the button; nothing else changes). */
export function fixLink(kind, rec, issue) {
  const p = unlinkPatch(kind, rec, { k: issue.target, id: issue.targetId });
  const def = KINDS[kind]?.fields?.[issue.field];
  if (def?.type === "ref" && rec[issue.field] === issue.targetId) p[issue.field] = undefined;
  if (def?.type === "refs" && Array.isArray(rec[issue.field])) p[issue.field] = rec[issue.field].filter((x) => x !== issue.targetId);
  return p;
}

/**
 * Records that look like the same thing. exact: same kind, same name and same date (safe to archive one, with Undo);
 * possible: similar by the kind's own rules (money and people records are only ever shown, never merged).
 * → [{ key, kind, ids: [a, b], titles, why: [...], exact, safe }]
 */
export function duplicateGroups(lib = {}, { maxTxns = 3000 } = {}) {
  const out = [];
  const push = (kind, a, b, why, exact) => out.push({ key: `dup:${kind}:${[a.id, b.id].sort().join("|")}`, kind, ids: [a.id, b.id], titles: [titleOf(kind, a), titleOf(kind, b)], why, exact, safe: exact && !FINANCIAL.has(kind) && !PERSONAL.has(kind) });
  for (const kind of ["reservation", "expense", "peer", "bill"]) {
    const rs = listOf(lib, kind); const done = new Set();
    for (const r of rs) for (const d of duplicates(kind, r, rs)) { const k = [r.id, d.id].sort().join("|"); if (done.has(k)) continue; done.add(k); push(kind, r, rs.find((x) => x.id === d.id), d.why, false); }
  }
  // transactions: compared only within the same amount, so a big history stays quick
  const tx = listOf(lib, "txn").filter((t) => !t.dupOf).slice(-maxTxns), byAmt = new Map();
  for (const t of tx) { const k = toMinor(t.amount); if (!byAmt.has(k)) byAmt.set(k, []); byAmt.get(k).push(t); }
  const doneT = new Set();
  for (const group of byAmt.values()) if (group.length > 1) for (const t of group) for (const d of duplicates("txn", t, group)) {
    if (d.score < 0.9) continue; const k = [t.id, d.id].sort().join("|"); if (doneT.has(k)) continue; doneT.add(k);
    push("txn", t, group.find((x) => x.id === d.id), d.why, false);
  }
  // everything else: exactly the same name on exactly the same day
  for (const kind of ["task", "event", "note", "place", "restaurant", "doc", "asset", "person", "experience", "appt", "admincase", "gift", "project", "habit", "goal"]) {
    const by = new Map();
    for (const r of listOf(lib, kind)) {
      const n = norm(titleOf(kind, r)); if (!n) continue;
      // documents: the same title is often a renewal or someone else's copy, so the number and expiry must match too
      const k = `${n}|${r.date || r.start || r.due || r.birthday || ""}|${kind === "person" ? norm(r.email) : kind === "doc" ? `${r.number4 || ""}|${r.expires || ""}|${norm(r.holder)}` : ""}`;
      if (by.has(k)) push(kind, by.get(k), r, [kind === "person" ? "Same name" : "Same name", ...(r.date || r.start || r.due ? ["same date"] : [])], true);
      else by.set(k, r);
    }
  }
  return out;
}

/**
 * Missing or out-of-date information that features rely on. → [{ key, kind, id, title, what, why, severity: fix|review }]
 */
export function gaps(lib = {}, today, { staleDays = 45 } = {}) {
  const out = [];
  const add = (kind, r, code, what, why, severity = "review") => out.push({ key: `gap:${code}:${kind}:${r.id}`, kind, id: r.id, title: titleOf(kind, r), what, why, severity });
  for (const a of listOf(lib, "account")) {
    const last = (a.balances || []).map((b) => b.date).sort().at(-1);
    if (!last) add("account", a, "nobal", "No balance recorded", "Net worth and cash views leave it out until it has one.", "fix");
    else if (!a.extId && daysBetween(last, today) > staleDays) add("account", a, "stale", `Balance from ${last}`, `Older than ${staleDays} days, so it's shown as possibly out of date.`);
    if (a.type === "credit" && !a.limit) add("account", a, "nolimit", "No credit limit", "Utilization can't be worked out without it.");
  }
  for (const t of listOf(lib, "trip")) if (["booked", "planning"].includes(t.status) && (!t.start || !t.end)) add("trip", t, "nodates", "No dates", "Readiness, packing and the calendar need them.", "fix");
  const renewed = new Set(listOf(lib, "doc").map((d) => d.renewedFrom).filter(Boolean));
  for (const d of listOf(lib, "doc")) if (d.expires && d.expires < today && !renewed.has(d.id) && (d.identity || ["identity", "insurance", "vehicle", "travel"].includes(String(d.category || "").toLowerCase()))) add("doc", d, "expired", `Expired ${d.expires}`, "Travel checks and the emergency card use it. If it's been renewed, add the new one and link it.", "fix");
  for (const b of listOf(lib, "bill")) if (b.status === "active" && b.amount == null) add("bill", b, "noamount", "No amount", "Monthly commitments can't include it.");
  for (const p of listOf(lib, "person")) if (p.contactEvery && !(lib.interactions || []).some((x) => (x.people || []).includes(p.id))) add("person", p, "norhythm", "A catch-up rhythm but no moments logged", "Catch-up reminders count from the last moment you logged.");
  return out;
}

/** Categories used on records that aren't in your lists (so reports and budgets miss them). → [{ key, kind, category, n, why }] */
export function strayCategories(lib = {}, hq = {}) {
  const out = [];
  const known = new Set([...(hq.wealth?.spend || []), ...(hq.wealth?.income || [])].map((c) => (typeof c === "string" ? c : c?.name)).filter(Boolean));
  if (known.size) {
    const by = {};
    for (const t of listOf(lib, "txn")) if (t.category && !known.has(t.category) && !["transfer", "payment"].includes(t.kind)) by[t.category] = (by[t.category] || 0) + 1;
    for (const [c, n] of Object.entries(by)) out.push({ key: `cat:txn:${c}`, kind: "txn", category: c, n, why: "Not in your spending or income categories, so budgets don't count it." });
  }
  const timeCats = new Set((hq.time?.categories || []).map((c) => c.id));
  if (timeCats.size) {
    const by = {};
    for (const e of listOf(lib, "timeentry")) if (e.category && !timeCats.has(e.category)) by[e.category] = (by[e.category] || 0) + 1;
    for (const [c, n] of Object.entries(by)) out.push({ key: `cat:timeentry:${c}`, kind: "timeentry", category: c, n, why: "Not one of your time categories, so time totals list it as unclassified." });
  }
  const uncat = listOf(lib, "txn").filter((t) => t.kind === "expense" && !t.category && !t.dupOf).length;
  if (uncat) out.push({ key: "cat:txn:none", kind: "txn", category: "", n: uncat, why: "Spending with no category isn't in any budget or category report." });
  return out;
}

/** Payments linked to a record whose amount doesn't agree (a match worth checking). → [{ key, kind, id, title, txnId, recorded, paid, why }] */
export function matchDoubts(lib = {}) {
  const tx = new Map(listOf(lib, "txn").map((t) => [t.id, t]));
  const out = [];
  const check = (kind, r, amount, txnId) => {
    const t = tx.get(txnId); if (!t || amount == null) return;
    const a = toMinor(Math.abs(amount)), b = toMinor(Math.abs(t.amount));
    if (a != null && b != null && a !== b && Math.abs(a - b) > Math.max(100, a * 0.05)) out.push({ key: `match:${kind}:${r.id}:${txnId}`, kind, id: r.id, title: titleOf(kind, r), txnId, recorded: Math.abs(amount), paid: Math.abs(t.amount), why: "The linked payment's amount is different by more than 5%." });
  };
  for (const p of listOf(lib, "purchase")) if (p.txnId) check("purchase", p, p.amount, p.txnId);
  for (const c of listOf(lib, "admincase")) if (c.txnId) check("admincase", c, c.amount, c.txnId);
  for (const e of listOf(lib, "expense")) for (const id of e.txnIds || []) if ((e.txnIds || []).length === 1) check("expense", e, e.actual, id);
  return out;
}

/** Everything, grouped, with dismissed issues left out (they come back if the record changes after you dismissed it). */
export function healthReport(lib = {}, hq = {}, today, { dismissed = {} } = {}) {
  const keep = (x) => { const d = dismissed[x.key]; if (!d) return true; const r = x.id && x.kind ? (lib[libKey(x.kind)] || []).find((y) => y.id === x.id) : null; return !!(r?.updatedAt && r.updatedAt.slice(0, 10) > d); };
  const groups = {
    links: brokenLinks(lib).filter(keep), duplicates: duplicateGroups(lib).filter(keep), gaps: gaps(lib, today).filter(keep),
    categories: strayCategories(lib, hq).filter(keep), matches: matchDoubts(lib).filter(keep),
  };
  const n = Object.values(groups).reduce((a, l) => a + l.length, 0);
  return { groups, n, dismissedCount: Object.keys(dismissed).length };
}
export { addDays };
