/* ──────────────────────────────────────────────────────────────────────────
   Sprint 08: the automation engine ("Autopilot"). Pure and Node-importable
   (tested in test/s8autopilot.test.js); the page (autopilotview.js) gathers
   the records and applies what you allow.

   Detectors look across departments and PROPOSE: each proposal says what it
   found, why (its basis, in plain words), and offers one obvious next step.
   A few proposals carry "ops": small changes to your own records (a category,
   a link). Those can be applied with one press, or automatically once you
   trust that detector; every applied change is logged with what it was
   before, and can be undone.

   Hard limits (enforced here, not just in the page):
   - ops only patch fields in SAFE_FIELDS: categories, links between records,
     a duplicate mark. Nothing is created in another service, nothing is
     deleted, no amount or date is changed, no money moves;
   - nothing here sends a message, invites anyone, cancels or buys anything,
     or books travel: those stay buttons you press, elsewhere;
   - an op is applied at most once: if you undo it, it's never re-applied;
   - missing data is never filled with a guess: a category is suggested only
     when your own history agrees (at least twice, three times in four).
   ────────────────────────────────────────────────────────────────────────── */
import { nameScore } from "./links.js";
import { subCandidates, loanView, peopleBalances } from "./wealth2.js";
import { deadlines } from "./travel.js";
import { addDays, daysBetween, occurrences } from "./recur.js";

/** Autopilot 2.0: detectors are organised by department. */
export const AP_DEPTS = [["health", "Health", "health"], ["time", "Time", "clock"], ["wealth", "Wealth", "coins"], ["travel", "Travel", "plane"], ["lifestyle", "Lifestyle", "home"], ["goals", "Goals", "goals"], ["inbox", "Inbox", "inbox"], ["relationships", "Relationships", "people"], ["admin", "Personal admin", "file"]];

/** The detectors, in the order they're shown. trustable: its ops may run automatically once you allow it. */
export const DETECTORS = {
  categorize: { label: "Categorise transactions you've categorised before", dept: "wealth", ico: "tag", trustable: true,
    does: "Sets the category of an uncategorised transaction when at least two earlier transactions from the same merchant, and three in four of them, have that category. Marked as coming from your history, so a category you set yourself is never overwritten." },
  subcharge: { label: "Link charges to the subscriptions and bills they pay", dept: "wealth", ico: "repeat", trustable: true,
    does: "Links an unlinked charge to a subscription or bill when the names match closely and the amount is within 20%." },
  tripexp: { label: "Link spending during a trip to that trip", dept: "travel", ico: "plane", trustable: true,
    does: "Links a transaction to a trip when it's dated during the trip and was charged in the trip's currency (different from your own), or is categorised as travel." },
  dupes: { label: "Possible duplicate transactions", dept: "wealth", ico: "copy", trustable: false, does: "Lists pairs with the same account, amount, merchant and date. You decide; nothing is hidden on its own." },
  newsub: { label: "Charges that look like a new subscription", dept: "wealth", ico: "repeat", trustable: false, does: "Lists merchants that charge the same amount on a regular schedule and aren't tracked yet." },
  renewal: { label: "Free trials ending", dept: "wealth", ico: "hourglass", trustable: false, does: "Trials ending within a week (bills and renewals coming due are in the Action Center already). Cancelling is always done on the service's own page." },
  loanpay: { label: "Loan payments due or late", dept: "wealth", ico: "bank", trustable: false, does: "Payments due within a week, and ones that look late from the terms and payments you recorded." },
  reimburse: { label: "Money people owe you", dept: "wealth", ico: "handshake", trustable: false, does: "Balances with people from shared costs and repayments. Ash HQ never sends a request or a message; record the repayment when it arrives." },
  prep: { label: "Trip preparation due soon", dept: "travel", ico: "check", trustable: false, does: "Preparation steps due within a week for upcoming trips." },
  bookings: { label: "Bookings found in your email", dept: "travel", ico: "ticket", trustable: false, does: "Confirmations the Inbox recognised that aren't on a trip yet. Adding one is always your choice." },
  away: { label: "Things that land while you're away", dept: "travel", ico: "plane", trustable: false,
    does: "For a trip starting within a month: bills without autopay, open tasks and one-off appointments that fall during it, so you can pay, move or decline them before you go. Nothing is moved or declined for you." },
};

/**
 * Autopilot 2.0 levels, per detector:
 *   off      doesn't run;
 *   observe  shows what it noticed, as a recommendation (no change offered);
 *   propose  offers a change (or a next step) for you to approve;
 *   auto     applies its changes by itself. Only trustable detectors (reversible organising of your own records) can be
 *            set to auto, and none is unless you chose it. A Sprint 08 "trust" switch counts as auto.
 */
export const LEVELS = ["off", "observe", "propose", "auto"];
export function levelOf(hq, det) {
  const d = DETECTORS[det];
  if (!d) return "off";
  const lv = hq?.autopilot?.levels?.[det];
  if (lv === "auto") return d.trustable ? "auto" : "propose";
  if (LEVELS.includes(lv)) return lv;
  if (hq?.autopilot?.trust?.[det] && d.trustable) return "auto";
  return d.defaultLevel || "propose";
}

/** The only fields automation may change, per kind. Anything else in an op is refused. */
export const SAFE_FIELDS = { txn: ["category", "catBy", "billId", "tripId", "dupOf"] };

/** Keep only ops that change allowed fields of allowed kinds, with plain values. */
export function safeOps(ops = []) {
  return ops.filter((o) => o && SAFE_FIELDS[o.kind] && typeof o.id === "string" && /^[\w-]{1,60}$/.test(o.id) && o.set && typeof o.set === "object"
    && Object.keys(o.set).length && Object.entries(o.set).every(([k, v]) => SAFE_FIELDS[o.kind].includes(k) && (v === null || ["string", "number", "boolean"].includes(typeof v))));
}
/** One key per change, so each is applied at most once (even after an undo). */
export const opKey = (det, o) => `${det}:${o.kind}:${o.id}:${Object.keys(o.set).sort().join("+")}`;

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(inc|llc|ltd|co|the|com|www)\b/g, "").trim();
const live = (x) => x && !x.archived;
const spendish = (t) => !t.kind || ["expense", "income", "refund"].includes(t.kind);

/* ── categorisation from your own history ── */
export function categorySuggestions(txns = [], { today, days = 120 } = {}) {
  const hist = new Map(); // merchant → Map(category → count)
  for (const t of txns) {
    // learn only from categories you (or your rules) chose: never from ones filled in from history, or the bank's
    if (!live(t) || !t.category || !t.merchant || (t.catBy && t.catBy !== "you" && t.catBy !== "rule")) continue;
    const k = norm(t.merchant); if (!k) continue;
    const m = hist.get(k) || new Map(); m.set(t.category, (m.get(t.category) || 0) + 1); hist.set(k, m);
  }
  const since = today ? addDays(today, -days) : "";
  const out = [];
  for (const t of txns) {
    if (!live(t) || t.category || !t.merchant || !spendish(t) || (since && t.date < since)) continue;
    const m = hist.get(norm(t.merchant)); if (!m) continue;
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    const [cat, n] = [...m].sort((a, b) => b[1] - a[1])[0];
    if (n >= 2 && n / total >= 0.75) out.push({ t, category: cat, n, total });
  }
  return out;
}

/* ── charges that pay a subscription or bill ── */
export function chargeLinks(txns = [], bills = [], { today, days = 90 } = {}) {
  const since = today ? addDays(today, -days) : "";
  const active = bills.filter((b) => live(b) && b.status !== "cancelled" && (b.name || b.merchantKey));
  const out = [];
  for (const t of txns) {
    if (!live(t) || t.billId || t.loanId || !(t.amount < 0) || !t.merchant || (since && t.date < since)) continue;
    let best = null;
    for (const b of active) {
      const s = Math.max(nameScore(b.name || "", t.merchant), b.merchantKey ? nameScore(b.merchantKey, t.merchant) : 0);
      if (s < 0.7) continue;
      if (b.amount != null && Math.abs(Math.abs(t.amount) - Math.abs(b.amount)) > Math.abs(b.amount) * 0.2) continue;
      if (!best || s > best.s) best = { b, s };
    }
    if (best) out.push({ t, b: best.b, s: best.s });
  }
  return out;
}

/* ── spending during a trip ── */
export function tripLinks(txns = [], trips = [], { home = "USD", today } = {}) {
  const done = trips.filter((tr) => live(tr) && tr.start && tr.end && tr.status !== "cancelled" && tr.status !== "idea" && tr.start <= (today || "9999"));
  const out = [];
  for (const t of txns) {
    if (!live(t) || t.tripId || !(t.amount < 0)) continue;
    const tr = done.find((x) => t.date >= x.start && t.date <= x.end);
    if (!tr) continue;
    const foreign = t.origCurrency && t.origCurrency !== home && (!tr.currency || tr.currency === t.origCurrency);
    const travel = /^travel$/i.test(t.category || "");
    if (foreign || travel) out.push({ t, tr, why: foreign ? `charged in ${t.origCurrency}` : "categorised as travel" });
  }
  return out;
}

/* ── possible duplicates ── */
export function duplicatePairs(txns = [], { today, days = 90, dismissed = new Set() } = {}) {
  const since = today ? addDays(today, -days) : "";
  const rows = txns.filter((t) => live(t) && !t.dupOf && t.amount != null && t.date && (!since || t.date >= since));
  const by = new Map();
  for (const t of rows) { const k = `${t.accountId || ""}|${Math.round(t.amount * 100)}|${norm(t.merchant)}`; (by.get(k) || by.set(k, []).get(k)).push(t); }
  const pairs = [];
  for (const list of by.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (dismissed.has(`${a.id}~${b.id}`) || dismissed.has(`${b.id}~${a.id}`)) continue; // you said they're both real
      if (Math.abs(daysBetween(a.date, b.date)) <= 1 && !(a.importId && a.importId === b.importId && a.hash && a.hash !== b.hash)) pairs.push([a, b]);
    }
  }
  return pairs;
}

/**
 * Everything the engine proposes now. input: { lists: { txn, bill, trip, reservation, loan, expense, peer, person, doc },
 * today, cur, rates, mailBookings?: [{ key, title, sub, href }] }.
 * → [{ key, det, dept, ico, title, why, weight, when, primary, ops? }]
 */
export function proposals(input) {
  const { lists: L = {}, today, cur = "USD", rates = {}, money = (n) => String(n), date = (k) => k } = input;
  const txns = (L.txn || []).filter(live), bills = (L.bill || []).filter(live), trips = (L.trip || []).filter(live);
  const out = [];
  // with settings (hq) given, a detector that's off says nothing, and one that only observes offers no change
  const add = (p) => {
    const lv = input.hq ? levelOf(input.hq, p.det) : null;
    if (lv === "off") return;
    out.push({ ico: DETECTORS[p.det].ico, dept: DETECTORS[p.det].dept, ...p, level: lv, ops: p.ops && lv !== "observe" ? safeOps(p.ops) : undefined });
  };

  const cs = categorySuggestions(txns, { today });
  if (cs.length) {
    const eg = [...new Map(cs.map((x) => [norm(x.t.merchant), x])).values()].slice(0, 3).map((x) => `${x.t.merchant} → ${x.category} (${x.n} of ${x.total})`);
    add({ key: `categorize:${cs.length}:${cs.map((x) => x.t.id).sort().join(",").slice(0, 120)}`, det: "categorize", weight: 2, when: "soon",
      title: `Categorise ${cs.length} transaction${cs.length === 1 ? "" : "s"} from merchants you've categorised before`, why: `From your own earlier choices: ${eg.join("; ")}${cs.length > 3 ? "; …" : ""}`,
      ops: cs.map((x) => ({ kind: "txn", id: x.t.id, set: { category: x.category, catBy: "history" }, label: `${x.t.merchant}: ${x.category}` })), primary: { label: "Review", href: "#/transactions?t=" } });
  }
  const cl = chargeLinks(txns, bills, { today });
  if (cl.length) add({ key: `subcharge:${cl.map((x) => x.t.id).sort().join(",").slice(0, 120)}`, det: "subcharge", weight: 2, when: "soon",
    title: `Link ${cl.length} charge${cl.length === 1 ? "" : "s"} to ${cl.length === 1 ? "the subscription or bill it pays" : "the subscriptions and bills they pay"}`,
    why: cl.slice(0, 3).map((x) => `${x.t.merchant} ${money(x.t.amount)} on ${date(x.t.date)} → ${x.b.name}`).join("; "),
    ops: cl.map((x) => ({ kind: "txn", id: x.t.id, set: { billId: x.b.id }, label: `${x.t.merchant} → ${x.b.name}` })), primary: { label: "Subscriptions", href: "#/subscriptions" } });
  const tl = tripLinks(txns, trips, { home: cur, today });
  if (tl.length) {
    const tr = tl[0].tr, same = tl.filter((x) => x.tr.id === tr.id);
    add({ key: `tripexp:${tr.id}:${same.map((x) => x.t.id).sort().join(",").slice(0, 120)}`, det: "tripexp", weight: 1, when: "later",
      title: `Link ${same.length} transaction${same.length === 1 ? "" : "s"} to ${tr.name}`, why: `Dated during the trip (${date(tr.start)}–${date(tr.end)}) and ${same[0].why}`,
      ops: same.map((x) => ({ kind: "txn", id: x.t.id, set: { tripId: tr.id }, label: `${x.t.merchant || "A transaction"} → ${tr.name}` })), primary: { label: "Open the trip", href: `#/trip?id=${encodeURIComponent(tr.id)}&tab=expenses` } });
  }
  const dp = duplicatePairs(txns, { today, dismissed: input.notDupes || new Set() });
  if (dp.length) add({ key: `dupes:${dp.map(([a, b]) => `${a.id}~${b.id}`).join(",").slice(0, 140)}`, det: "dupes", weight: 3, when: "soon",
    title: `${dp.length} pair${dp.length === 1 ? "" : "s"} of transactions may be duplicates`, why: dp.slice(0, 2).map(([a, b]) => `${a.merchant || "Transaction"} ${money(a.amount)} on ${date(a.date)} and ${date(b.date)}`).join("; "),
    primary: { label: "Review", act: "ap-dupes" } });
  const subs = subCandidates(txns, bills, today).filter((c) => c.kind === "subscription");
  for (const c of subs.slice(0, 3)) add({ key: `newsub:${c.key}`, det: "newsub", weight: 1, when: "later", title: `${txns.find((t) => c.ids.includes(t.id))?.merchant || c.key} looks like a subscription`, why: c.why, primary: { label: "Review", href: "#/subscriptions" } });
  for (const b of bills) {
    if (b.status === "cancelled") continue;
    if (b.trialEnds && b.trialEnds >= today && daysBetween(today, b.trialEnds) <= 7) add({ key: `renewal:trial:${b.id}:${b.trialEnds}`, det: "renewal", weight: 4, when: "now", title: `${b.name} trial ends ${b.trialEnds === today ? "today" : `in ${daysBetween(today, b.trialEnds)} days`}`, why: `Trial end date you recorded (${date(b.trialEnds)}). Keep it, or cancel on ${b.name}'s own page.`, primary: { label: "Open", act: "hq-edit", data: { kind: "bill", id: b.id } } });
  }
  for (const l of (L.loan || []).filter((x) => live(x) && x.status === "active")) {
    const v = loanView(l, today);
    if (v.late?.length) add({ key: `loanpay:late:${l.id}:${v.late[0].date}`, det: "loanpay", weight: 4, when: "now", title: l.dir === "lent" ? `${l.name}: a repayment to you looks late` : `${l.name}: a payment looks late`, why: `${money(v.late[0].short)} short as of ${date(v.late[0].date)}, from the terms and payments you recorded`, primary: { label: "Open", href: `#/loans?id=${encodeURIComponent(l.id)}` } });
    else if (v.next && v.next >= today && daysBetween(today, v.next) <= 7 && l.payment) add({ key: `loanpay:due:${l.id}:${v.next}`, det: "loanpay", weight: 3, when: "soon", title: l.dir === "lent" ? `${l.name}: ${money(l.payment)} due to you ${v.next === today ? "today" : `in ${daysBetween(today, v.next)} days`}` : `${l.name}: ${money(l.payment)} due ${v.next === today ? "today" : `in ${daysBetween(today, v.next)} days`}`, why: `Next scheduled payment ${date(v.next)}`, primary: { label: "Record a payment", act: "loan-pay", data: { id: l.id } } });
  }
  const pb = peopleBalances({ expenses: L.expense || [], peers: L.peer || [], loans: [], reservations: L.reservation || [], cur, rates, today });
  const names = Object.fromEntries((L.person || []).map((p) => [p.id, p.name]));
  for (const [id, b] of Object.entries(pb.people || pb || {})) {
    if (!(b?.owesMe >= 20) || !names[id]) continue;
    add({ key: `reimburse:${id}:${Math.round(b.owesMe)}`, det: "reimburse", weight: 2, when: "later", title: `${names[id]} owes you ${money(b.owesMe)}`, why: "From shared costs and repayments you recorded (calculated). Nothing is sent: record a repayment when it arrives.", primary: { label: "Record a repayment", act: "peer-new", data: { person: id, dir: "received" } } });
  }
  for (const tr of trips.filter((x) => x.start && x.start >= today && daysBetween(today, x.start) <= 60 && x.status !== "cancelled")) {
    const due = deadlines(tr, L.reservation || [], today, { docs: L.doc || [] }).filter((d) => d.kind === "prep" && d.date <= addDays(today, 7));
    if (due.length) add({ key: `prep:${tr.id}:${due.map((d) => d.prep).join(",")}`, det: "prep", weight: due.some((d) => d.overdue) ? 4 : 3, when: due.some((d) => d.date <= today) ? "now" : "soon", title: `${due.length} preparation step${due.length === 1 ? "" : "s"} for ${tr.name} ${due.some((d) => d.overdue) ? "overdue" : "due this week"}`, why: due.slice(0, 3).map((d) => `${d.text} (${date(d.date)})`).join("; "), primary: { label: "Open", href: `#/trip?id=${encodeURIComponent(tr.id)}&tab=prep` } });
  }
  for (const tr of trips.filter((x) => x.start && x.end && x.start > today && daysBetween(today, x.start) <= 30 && !["cancelled", "idea"].includes(x.status))) {
    const hits = whileAway(tr, L);
    if (!hits.length) continue;
    const soon = daysBetween(today, tr.start) <= 7;
    add({ key: `away:${tr.id}:${hits.map((h) => h.id).sort().join(",").slice(0, 140)}`, det: "away", weight: soon ? 3 : 2, when: soon ? "soon" : "later",
      title: `${hits.length} thing${hits.length === 1 ? "" : "s"} ${hits.length === 1 ? "lands" : "land"} while you're away on ${tr.name}`,
      why: `${date(tr.start)}–${date(tr.end)}: ${hits.slice(0, 3).map((h) => `${h.text} (${date(h.date)})`).join("; ")}${hits.length > 3 ? "; …" : ""}`,
      primary: { label: "See that week", href: `#/calendar?v=week&d=${tr.start}` } });
  }
  for (const m of input.mailBookings || []) add({ key: `bookings:${m.key}`, det: "bookings", weight: 3, when: "soon", title: m.title, why: m.sub || "A confirmation the Inbox recognised", primary: { label: "Review", href: m.href || "#/inbox" } });
  return out.sort((a, b) => b.weight - a.weight);
}

/**
 * What falls inside a trip's dates that you may want to deal with before leaving: bills due without autopay, open
 * tasks due (not the trip's own), and one-off timed appointments (not repeating ones, not ones that mention the
 * trip's destination, not cancelled or free-time ones). → [{ kind, id, date, text }], by date
 */
export function whileAway(tr, L = {}) {
  const a = tr.start, b = tr.end, out = [];
  if (!a || !b || a > b) return out;
  const places = [tr.destination, ...(tr.destinations || []).flatMap((d) => [d.name, d.city])].filter(Boolean).map(norm).filter((p) => p.length >= 3);
  const mentions = (...xs) => places.some((p) => xs.some((x) => x && norm(x).includes(p)));
  for (const bl of (L.bill || []).filter(live)) {
    if (["cancelled", "paused", "expired"].includes(bl.status) || bl.autopay || !bl.due) continue;
    for (const d of occurrences(bl.recur || null, bl.due, a, b)) out.push({ kind: "bill", id: `${bl.id}@${d}`, date: d, text: `${bl.name} due` });
  }
  for (const t of (L.task || []).filter(live)) {
    if (t.status === "done" || t.status === "cancelled" || t.type === "idea" || t.tripId === tr.id || !t.due || t.due < a || t.due > b) continue;
    out.push({ kind: "task", id: t.id, date: t.due, text: t.title });
  }
  for (const e of (L.event || []).filter(live)) {
    if (e.status === "cancelled" || e.recur || e.of || e.allDay || e.transparent || !e.start || e.start < a || e.start > b || mentions(e.title, e.location)) continue;
    out.push({ kind: "event", id: e.id, date: e.start, text: e.title });
  }
  return out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
}

/**
 * Which ops trusted detectors should apply now: those with trust on, never applied before (applied holds every
 * op key ever applied, undone or not), and only safe ones. → [{ det, key, op }]
 */
export function planRun(props, { trust = {}, applied = new Set() } = {}) {
  const out = [];
  for (const p of props) {
    if (!DETECTORS[p.det]?.trustable || !trust[p.det] || !p.ops?.length) continue;
    for (const o of safeOps(p.ops)) { const key = opKey(p.det, o); if (!applied.has(key)) out.push({ det: p.det, key, op: o }); }
  }
  return out;
}

/**
 * Turn ops into a log entry against the records as they are: { ops: [{ kind, id, field, from, to, key }] }.
 * Fields already at the target value are left out (nothing to change, nothing to undo).
 */
export function logOps(entries, byId) {
  const ops = [];
  for (const { det, key, op } of entries) {
    const rec = byId(op.kind, op.id);
    if (!rec) continue;
    for (const [field, to] of Object.entries(op.set)) {
      const from = rec[field] ?? null;
      if (from === to) continue;
      ops.push({ kind: op.kind, id: op.id, field, from: from == null ? "" : String(from), to: to == null ? "" : String(to), key, det });
    }
  }
  return ops;
}

/**
 * Undo a log entry: each field goes back to what it was, but only where it still holds what Autopilot set
 * (a change you made since is kept). → [{ kind, id, patch }]
 */
export function undoPatches(logOpsList, byId) {
  const by = new Map();
  for (const o of logOpsList || []) {
    const rec = byId(o.kind, o.id);
    if (!rec) continue;
    const curVal = rec[o.field] == null ? "" : String(rec[o.field]);
    if (curVal !== o.to) continue;
    const k = `${o.kind}:${o.id}`;
    const e = by.get(k) || { kind: o.kind, id: o.id, patch: {} };
    e.patch[o.field] = o.from === "" ? undefined : o.from;
    by.set(k, e);
  }
  return [...by.values()];
}
