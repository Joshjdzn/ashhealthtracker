/* ──────────────────────────────────────────────────────────────────────────
   Record linking (Sprint 07, milestone 1). One real-world thing is one
   record; everything else points at it. A flight is one reservation: the
   itinerary, the trip's money, the preparation list and the calendar all
   read it. A bank charge is one transaction: the reservation, the expense
   and the subscription link to it instead of copying it.

   Links come from two places:
     - reference fields a kind already has (a transaction's tripId, an
       expense's reservationId, a payment's loanId) — REFS lists them;
     - a record's own `links` list ({ k: kind, id, rel }) for anything else.
   Both are read the same way, so "what is this connected to?" has one
   answer everywhere.

   Also here, all pure and tested (test/s7links.test.js):
     - provenance labels (recorded, imported, synchronized, from email,
       estimated, calculated);
     - change history entries (what changed, by whom, the old values);
     - duplicate detection and match suggestions with their reasons;
     - a deletion plan that never removes anything financial or unrelated
       without you ticking it, and lists what will be left unlinked.
   ────────────────────────────────────────────────────────────────────────── */

import { toMinor, daysBetween } from "./money.js";

/** Reference fields by kind: field → the kind it points at ("*" = a list of ids). */
export const REFS = {
  txn: { accountId: "account", toAccountId: "account", tripId: "trip", billId: "bill", loanId: "loan", purchaseId: "purchase" },
  reservation: { tripId: "trip", travelers: "person*", txnIds: "txn*", docIds: "doc*", placeId: "place" },
  expense: { tripId: "trip", reservationId: "reservation", txnIds: "txn*", docId: "doc", among: "person*" },
  peer: { person: "person", txnId: "txn", loanId: "loan", tripId: "trip", expenseId: "expense", docId: "doc" },
  loan: { person: "person", docIds: "doc*", accountId: "account" },
  holding: { accountId: "account" },
  trade: { accountId: "account" },
  bill: { accountId: "account" },
  fgoal: { accountId: "account", accountIds: "account*", goalId: "goal", tripId: "trip" },
  doc: { purchaseId: "purchase", tripId: "trip", loanId: "loan" },
  purchase: { docId: "doc", txnId: "txn" },
  place: { tripIds: "trip*", personIds: "person*" }, // Sprint 11: the people you go there with
  experience: { tripId: "trip", people: "person*" }, // Sprint 11: the trip it was part of, who was there
  interaction: { people: "person*" }, // Sprint 11: who the moment was with
  trip: { with: "person*", goalId: "goal" },
  habit: { goalId: "goal" },
  goal: { parent: "goal" },
  loyalty: { accountId: "account" },
};

const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

/** Everything a record points at: [{ k, id, rel, via }] (via = the field, or "links"). Demo ids stay with demo ids. */
export function linksOf(kind, rec) {
  if (!rec) return [];
  const out = [];
  for (const [f, target] of Object.entries(REFS[kind] || {})) {
    const k = target.replace("*", "");
    for (const id of asList(rec[f])) if (typeof id === "string" && id && id !== "me") out.push({ k, id, rel: f, via: f });
  }
  // split.among on an expense lives one level down
  if (kind === "expense") for (const id of asList(rec.split?.among)) if (id && id !== "me") out.push({ k: "person", id, rel: "among", via: "split" });
  for (const l of asList(rec.links)) if (l?.k && l?.id) out.push({ k: l.k, id: l.id, rel: l.rel || "related", via: "links" });
  // Sprint 11: a custom field that points at another record (customfields.js: { k, id })
  for (const [key, v] of Object.entries(rec.x || {})) if (v && typeof v === "object" && !Array.isArray(v) && v.k && v.id) out.push({ k: v.k, id: v.id, rel: key, via: "x" });
  const seen = new Set();
  return out.filter((l) => { const key = `${l.k}:${l.id}:${l.rel}`; if (seen.has(key)) return false; seen.add(key); return true; });
}

/**
 * An index of who points at what, built once per draw from the library ({ trips: [...], txns: [...] }).
 * → { to(kind, id): [{ k, id, rel, via }] (records pointing at it), from(kind, id), get(kind, id) }
 */
export function buildIndex(library = {}) {
  const back = new Map(), recs = new Map();
  for (const [key, list] of Object.entries(library)) {
    if (!Array.isArray(list) || !key.endsWith("s")) continue;
    const kind = key.slice(0, -1);
    for (const r of list) {
      if (!r?.id) continue;
      recs.set(`${kind}:${r.id}`, r);
      for (const l of linksOf(kind, r)) {
        const k = `${l.k}:${l.id}`;
        if (!back.has(k)) back.set(k, []);
        back.get(k).push({ k: kind, id: r.id, rel: l.rel, via: l.via });
      }
    }
  }
  return {
    to: (kind, id) => back.get(`${kind}:${id}`) || [],
    from: (kind, id) => linksOf(kind, recs.get(`${kind}:${id}`)),
    get: (kind, id) => recs.get(`${kind}:${id}`) || null,
  };
}

/* ── provenance ── */
const VIA = {
  manual: "Recorded by you", import: "Imported", connected: "Synchronized", external: "From another service",
  template: "From a template", mail: "From an email", calculated: "Calculated", estimated: "Estimated", rule: "Filed by a rule",
};
/** How a record came to be, in words: "Imported · Chase CSV, 3 Dec" or "From an email". Honest about estimates. */
export function provText(rec) {
  if (!rec) return "";
  const p = rec.prov || {};
  const base = VIA[p.via] || VIA[rec.source] || VIA.manual;
  const bits = [base];
  if (p.label) bits.push(p.label);
  return bits.join(" · ");
}
/** The kinds of number a page can show, each labelled so they're never confused. */
export const BASIS = {
  recorded: "Recorded", imported: "Imported", synced: "Synchronized", estimated: "Estimated",
  calculated: "Calculated", missing: "Missing", hypothetical: "Hypothetical", projected: "Projection",
};

/* ── change history ── */
const BIG = new Set(["notes", "memories", "review", "reflection", "description", "body", "text", "html"]);
const SKIP = new Set(["updatedAt", "createdAt", "hist", "id", "_base"]);
/**
 * One history entry between two versions of a record: the fields that changed and, for short values, what they
 * were (so a changed amount or date can be read back). Long text is noted as changed without copying it.
 * → { at, by, f: [fields], was: { field: old } } or null when nothing changed.
 */
export function historyEntry(prev, next, { by = "you", at = new Date().toISOString(), note } = {}) {
  if (!prev) return { at, by, f: ["created"], ...(note ? { note } : {}) };
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)].filter((k) => !SKIP.has(k)));
  const f = [], was = {};
  for (const k of keys) {
    const a = prev[k], b = next[k];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    f.push(k);
    if (!BIG.has(k) && (a == null || typeof a !== "object") && String(a ?? "").length <= 80) was[k] = a ?? null;
  }
  if (!f.length) return null;
  return { at, by, f: f.sort(), ...(Object.keys(was).length ? { was } : {}), ...(note ? { note } : {}) };
}
/** Add an entry to a record's history, keeping the last `max`. The server does this on every save; the page can't forge it. */
export function withHistory(prev, next, opts = {}, max = 40) {
  const e = historyEntry(prev, next, opts);
  const hist = Array.isArray(prev?.hist) ? prev.hist.slice() : [];
  if (e) hist.push(e);
  return hist.slice(-max);
}

/* ── duplicates and matches ── */
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const normId = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const words = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2));
/** How alike two names are, 0–1 (shared words over the shorter list). */
export function nameScore(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}
const day = (v) => (typeof v === "string" ? v.slice(0, 10) : null);

/**
 * Records of the same kind that look like the same real-world thing: [{ id, score, why: [reasons] }], best first.
 * Same confirmation number is decisive; otherwise dates, amounts and names have to agree.
 */
export function duplicates(kind, rec, list = []) {
  const out = [];
  for (const o of list) {
    if (!o || o.id === rec.id || o.archived) continue;
    const why = [];
    let s = 0;
    if (kind === "reservation") {
      if (rec.confirmation && o.confirmation && normId(rec.confirmation) === normId(o.confirmation)) { s += 0.8; why.push("Same confirmation number"); }
      if (rec.type === o.type && day(rec.start) && day(rec.start) === day(o.start)) { s += 0.3; why.push("Same type and start date"); }
      if (nameScore(rec.name, o.name) >= 0.6) { s += 0.2; why.push("Similar name"); }
      const fa = rec.segments?.[0], fb = o.segments?.[0];
      if (fa?.number && fb?.number && normId(fa.carrier + fa.number) === normId(fb.carrier + fb.number) && day(fa.dep) === day(fb.dep)) { s += 0.6; why.push("Same flight on the same day"); }
    } else if (kind === "txn") {
      if (o.hash && rec.hash && o.hash === rec.hash) { s += 1; why.push("Same import fingerprint"); }
      if (toMinor(o.amount) === toMinor(rec.amount)) { s += 0.4; why.push("Same amount"); }
      if (rec.date && o.date && Math.abs(daysBetween(rec.date, o.date)) <= 2) { s += 0.3; why.push(rec.date === o.date ? "Same day" : "Within two days"); }
      if (nameScore(rec.merchant, o.merchant) >= 0.5) { s += 0.3; why.push("Same merchant"); }
      if (rec.accountId && o.accountId && rec.accountId !== o.accountId) s -= 0.5; // different accounts: a transfer's two sides, not a duplicate
    } else if (kind === "expense") {
      const am = toMinor(rec.actual ?? rec.estimate), bm = toMinor(o.actual ?? o.estimate);
      if (am != null && am === bm && (rec.currency || "") === (o.currency || "")) { s += 0.4; why.push("Same amount"); }
      if (rec.date && o.date && rec.date === o.date) { s += 0.2; why.push("Same day"); }
      if ((rec.tripId || null) === (o.tripId || null) && rec.tripId) { s += 0.1; why.push("Same trip"); }
      if (nameScore(rec.title, o.title) >= 0.6) { s += 0.3; why.push("Similar description"); }
      if (rec.reservationId && rec.reservationId === o.reservationId) { s += 0.3; why.push("Same reservation"); }
    } else if (kind === "peer") {
      if (rec.ref && o.ref && normId(rec.ref) === normId(o.ref) && rec.platform === o.platform) { s += 0.9; why.push("Same payment reference"); }
      if (toMinor(o.amount) === toMinor(rec.amount) && rec.person === o.person && rec.dir === o.dir) { s += 0.4; why.push("Same person, amount and direction"); }
      if (rec.date && o.date && Math.abs(daysBetween(rec.date, o.date)) <= 1) { s += 0.2; why.push("Same or next day"); }
    } else if (kind === "bill") {
      if (rec.merchantKey && rec.merchantKey === o.merchantKey) { s += 0.8; why.push("Same merchant"); }
      if (nameScore(rec.name, o.name) >= 0.7) { s += 0.4; why.push("Similar name"); }
    } else continue;
    if (s >= 0.6) out.push({ id: o.id, score: Math.min(1, +s.toFixed(2)), why });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Bank transactions that could be the payment for something (a reservation, an expense, a peer payment, a
 * subscription charge): amount (in the account's currency, with a tolerance for card conversion fees), date
 * window and name. → [{ id, score, why, auto }] — `auto` only when one candidate is clearly best; anything else
 * is for you to review.
 */
export function matchTxns(target, txns = [], { amount, currency = "USD", date, name, window = 7, tolerancePct = 0, direction = "out", taken = new Set() } = {}) {
  const want = toMinor(Math.abs(amount ?? 0), currency);
  if (!want) return [];
  const tol = Math.round((want * tolerancePct) / 100);
  const out = [];
  for (const t of txns) {
    if (!t?.id || taken.has(t.id) || t.archived) continue;
    if (direction === "out" && !(t.amount < 0)) continue;
    if (direction === "in" && !(t.amount > 0)) continue;
    const got = toMinor(Math.abs(t.amount), currency);
    const diff = Math.abs(got - want);
    if (diff > tol) continue;
    const gap = date && t.date ? Math.abs(daysBetween(date, t.date)) : null;
    if (gap != null && gap > window) continue;
    const why = [diff === 0 ? "Exact amount" : `Amount within ${tolerancePct}%`];
    let s = diff === 0 ? 0.55 : 0.4;
    if (gap != null) { s += gap === 0 ? 0.25 : gap <= 2 ? 0.18 : 0.08; why.push(gap === 0 ? "Same day" : `${gap} day${gap === 1 ? "" : "s"} apart`); }
    const ns = name ? Math.max(nameScore(name, t.merchant), nameScore(name, t.note)) : 0;
    if (ns >= 0.5) { s += 0.25; why.push("Name matches"); }
    out.push({ id: t.id, score: +Math.min(1, s).toFixed(2), why });
  }
  out.sort((a, b) => b.score - a.score);
  if (out.length && out[0].score >= 0.8 && (out.length === 1 || out[0].score - out[1].score >= 0.2)) out[0].auto = true;
  return out;
}

/* ── safe deletion ── */
/** Records that exist only as part of another (deleting the trip may offer to delete these, unticked unless they hold no money). */
const OWNED = {
  trip: [{ k: "reservation", via: "tripId" }, { k: "expense", via: "tripId" }],
  reservation: [{ k: "expense", via: "reservationId" }],
  loan: [],
  account: [{ k: "holding", via: "accountId" }],
};
const FINANCIAL = new Set(["txn", "expense", "peer", "loan", "account", "holding", "trade", "bill", "fgoal", "purchase"]);
const labelOf = (k, r) => r?.name || r?.title || r?.merchant || r?.item || r?.symbol || r?.text || `${k} ${r?.id || ""}`.trim();

/**
 * What deleting a record would touch. → { target, owned: [{ k, id, label, financial, suggest }], unlink: [{ k, id, label, rel }] }
 * `owned`: records that belong to it and could go too — never ticked for you when they hold money or link to a bank
 * transaction. `unlink`: records that point at it and stay, losing that link. Nothing is removed by this function.
 */
export function deletePlan(index, kind, id) {
  const target = index.get(kind, id);
  const backs = index.to(kind, id);
  const ownedRules = OWNED[kind] || [];
  const owned = [], unlink = [];
  for (const b of backs) {
    const r = index.get(b.k, b.id);
    if (!r) continue;
    const rule = ownedRules.find((o) => o.k === b.k && o.via === b.via);
    const label = labelOf(b.k, r);
    if (rule) {
      const money = r.actual != null || asList(r.txnIds).length > 0 || !!r.txnId || asList(r.payments).length > 0;
      owned.push({ k: b.k, id: b.id, label, financial: !!money, suggest: !money && !FINANCIAL.has(b.k) });
    } else unlink.push({ k: b.k, id: b.id, label, rel: b.rel });
  }
  return { target, owned, unlink };
}
/** The fields to clear on a record that pointed at a deleted one (its link goes, the record stays). */
export function unlinkPatch(kind, rec, gone) {
  const patch = {};
  for (const [f, t] of Object.entries(REFS[kind] || {})) {
    const k = t.replace("*", "");
    if (k !== gone.k) continue;
    if (t.endsWith("*")) { const l = asList(rec[f]); if (l.includes(gone.id)) patch[f] = l.filter((x) => x !== gone.id); }
    else if (rec[f] === gone.id) patch[f] = undefined;
  }
  if (Array.isArray(rec.links) && rec.links.some((l) => l.k === gone.k && l.id === gone.id)) patch.links = rec.links.filter((l) => !(l.k === gone.k && l.id === gone.id));
  if (rec.x && Object.values(rec.x).some((v) => v && typeof v === "object" && v.k === gone.k && v.id === gone.id)) { const x = Object.fromEntries(Object.entries(rec.x).filter(([, v]) => !(v && typeof v === "object" && v.k === gone.k && v.id === gone.id))); patch.x = Object.keys(x).length ? x : undefined; }
  if (kind === "expense" && gone.k === "person" && rec.split?.among?.includes(gone.id)) patch.split = { ...rec.split, among: rec.split.among.filter((x) => x !== gone.id) };
  return patch;
}
