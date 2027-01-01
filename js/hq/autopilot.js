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
import { deadlines, zonedToUtc } from "./travel.js";
import { goalProgress } from "./goals.js";
import { shoppingList, datesSoon } from "./lifestyle.js";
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
  reimburse: { label: "Money people owe you", dept: "relationships", ico: "handshake", trustable: false, does: "Balances with people from shared costs and repayments. Ash HQ never sends a request or a message; record the repayment when it arrives." },
  prep: { label: "Trip preparation due soon", dept: "travel", ico: "check", trustable: false, does: "Preparation steps due within a week for upcoming trips." },
  bookings: { label: "Bookings found in your email", dept: "inbox", ico: "ticket", trustable: false, does: "Confirmations the Inbox recognised that aren't on a trip yet. Adding one is always your choice." },
  away: { label: "Things that land while you're away", dept: "travel", ico: "plane", trustable: false,
    does: "For a trip starting within a month: bills without autopay, open tasks and one-off appointments that fall during it, so you can pay, move or decline them before you go. Nothing is moved or declined for you." },
  // Sprint 09
  healthsync: { label: "Apple Health stopped sending", dept: "health", ico: "health", trustable: false, defaultLevel: "observe",
    does: "Tells you when Apple Health (or Health Auto Export) hasn't sent anything for three days, so steps and workouts don't quietly stop updating." },
  unscheduled: { label: "Tasks due this week with no time set aside", dept: "time", ico: "clock", trustable: false, defaultLevel: "observe",
    does: "Tasks due in the next seven days that have an estimate but no time on the calendar. The Plan tray lets you drag them onto the week." },
  pricechange: { label: "Subscription price rises", dept: "wealth", ico: "trend", trustable: false, defaultLevel: "observe",
    does: "A subscription or bill whose recorded price went up in the last six weeks, with how much more it costs." },
  transfers: { label: "Transfers and card payments between your accounts", dept: "wealth", ico: "repeat", trustable: false,
    does: "Pairs an amount leaving one of your accounts with the same amount arriving in another within three days, and proposes marking both as a transfer (or a card payment), so it isn't counted as spending and income." },
  unusual: { label: "Unusual spending", dept: "wealth", ico: "coins", trustable: false, defaultLevel: "observe",
    does: "A category where this month's spending so far is well above your average for the last three months." },
  refundmatch: { label: "Refunds that match a purchase", dept: "wealth", ico: "repeat", trustable: false, defaultLevel: "observe",
    does: "Money back from a merchant that matches an earlier charge of the same amount, so you can see the purchase was refunded." },
  loanmatch: { label: "Payments that look like a loan repayment", dept: "wealth", ico: "bank", trustable: false,
    does: "Money arriving from someone you lent to, for the amount of their usual payment, that isn't recorded on the loan yet." },
  checkin: { label: "Flight check-in", dept: "travel", ico: "plane", trustable: false, defaultLevel: "observe",
    does: "A flight leaving in the next two days, with the local departure time, as a reminder to check in with the airline." },
  traveldocs: { label: "Travel documents expiring", dept: "travel", ico: "file", trustable: false, defaultLevel: "observe",
    does: "An identity document (a passport) that expires within six months of returning from an upcoming trip." },
  supplies: { label: "Household supplies to buy", dept: "lifestyle", ico: "home", trustable: false, defaultLevel: "observe",
    does: "Supplies you marked low or out, or past their usual life since you last bought them." },
  goalpace: { label: "Goals behind their pace", dept: "goals", ico: "goals", trustable: false, defaultLevel: "observe",
    does: "A goal with a start and a target date whose recorded progress is well behind a straight line from start to finish." },
  birthdays: { label: "Birthdays and anniversaries coming up", dept: "relationships", ico: "people", trustable: false, defaultLevel: "observe",
    does: "Birthdays and anniversaries of people in your list within two weeks, with any gift ideas you saved." },
  warranty: { label: "Warranties ending", dept: "admin", ico: "file", trustable: false, defaultLevel: "observe",
    does: "Warranties on things you own or bought that end within a month, while you can still claim." },
};
/** Where each detector's facts come from and what it can't know: shown with every suggestion. */
const SOURCES = {
  categorize: ["Your own earlier categories for the same merchant.", "Only merchants you've categorised at least twice; a new merchant or a shop that sells many things is left for you."],
  subcharge: ["Your subscriptions and bills, and transaction names and amounts.", "Names must match closely; a charge billed under a different name isn't found."],
  tripexp: ["Trip dates and currencies, transaction dates, currencies and categories.", "A purchase for a trip made before it starts, or in your own currency and uncategorised, isn't linked."],
  dupes: ["Account, amount, merchant and date of each transaction.", "Two genuine identical purchases on the same day look the same; you decide."],
  newsub: ["Repeated charges of the same amount on a regular schedule.", "Needs at least three charges; prices that vary aren't treated as subscriptions."],
  renewal: ["Trial end dates you recorded on subscriptions.", "Only trials with an end date. Cancelling happens on the service's own page."],
  loanpay: ["Loan terms and the payments you recorded.", "A payment made but not recorded looks late."],
  reimburse: ["Shared costs, splits and repayments you recorded (calculated).", "Repayments you haven't recorded still count as owed. Nothing is sent to anyone."],
  prep: ["Preparation steps and their due dates on your trips.", "Only steps you added or that came from a template."],
  bookings: ["Confirmation emails in the Inbox's Travel category (last 60 days).", "Only formats the reader recognises; anything unclear is marked for review. Nothing is added without you."],
  away: ["Trip dates, bill due dates, task due dates and one-off events.", "Repeating events aren't listed; a plan that doesn't mention the destination may still be part of the trip."],
  healthsync: ["When Apple Health last sent data to Ash HQ.", "It knows when data arrived, not why it stopped (the Shortcut, the app or the phone)."],
  unscheduled: ["Tasks with a due date and an estimate, and whether they have time on the calendar.", "Tasks without an estimate aren't included."],
  pricechange: ["The price history recorded on each subscription or bill.", "Only prices you or an import recorded; a rise nobody recorded isn't known."],
  transfers: ["Amounts, dates and accounts of your transactions, and account types.", "Two unrelated amounts that happen to match can look like a transfer; you approve each pair."],
  unusual: ["This month's recorded spending by category against the last three months (calculated).", "Early in a month, or after a one-off purchase, it can look unusual; missing transactions make it look lower."],
  refundmatch: ["Money back and earlier charges from the same merchant.", "Partial refunds and refunds under a different name aren't matched."],
  loanmatch: ["Loan terms, the borrower's name and incoming transactions.", "The name must appear in the transaction; a payment from someone else's account isn't matched."],
  checkin: ["Flight reservations with a departure time and time zone.", "Airlines open check-in at different times. Ash HQ can't check in for you or see live flight status."],
  traveldocs: ["Expiry dates on identity documents you recorded, and trip dates.", "Entry rules vary by country; check the official rules for where you're going."],
  supplies: ["Supplies you marked low or out, and how often you usually buy them.", "It doesn't know what's in your cupboard."],
  goalpace: ["Your goal's start and target dates and the values you logged (calculated).", "Progress often comes in bursts; this is a guide, not a verdict."],
  birthdays: ["Birthdays and anniversaries saved on people.", "Only dates you saved."],
  warranty: ["Warranty end dates on things you own and purchases.", "Only warranties with an end date recorded."],
};
for (const [k, [source, limits]] of Object.entries(SOURCES)) if (DETECTORS[k]) Object.assign(DETECTORS[k], { source, limits });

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
export const SAFE_FIELDS = { txn: ["category", "catBy", "billId", "tripId", "dupOf", "kind", "toAccountId"] };
/** Fields limited to certain values: an op may only mark a transaction as a transfer or a card payment, nothing else. */
export const SAFE_VALUES = { kind: ["transfer", "payment"] };

/** Keep only ops that change allowed fields of allowed kinds, with plain values. */
export function safeOps(ops = []) {
  return ops.filter((o) => o && SAFE_FIELDS[o.kind] && typeof o.id === "string" && /^[\w-]{1,60}$/.test(o.id) && o.set && typeof o.set === "object"
    && Object.keys(o.set).length && Object.entries(o.set).every(([k, v]) => SAFE_FIELDS[o.kind].includes(k) && (v === null || ["string", "number", "boolean"].includes(typeof v)) && (!SAFE_VALUES[k] || SAFE_VALUES[k].includes(v))));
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

/* ── Sprint 09 helpers (pure, tested in test/s9autopilot.test.js) ── */
const cents = (n) => Math.round(Number(n) * 100);
const spend = (t) => live(t) && !t.dupOf && t.amount < 0 && (!t.kind || t.kind === "expense");
/** Amounts leaving one account and arriving in another within `days`: [{ out, in, payment }] (payment: into a credit card). */
export function transferPairs(txns = [], accounts = [], { today, days = 60, within = 3 } = {}) {
  const since = today ? addDays(today, -days) : "";
  const type = new Map(accounts.map((a) => [a.id, a.type]));
  const rows = txns.filter((t) => live(t) && !t.dupOf && t.accountId && t.amount && t.date && (!since || t.date >= since) && (!t.kind || t.kind === "expense" || t.kind === "income"));
  const ins = rows.filter((t) => t.amount > 0), used = new Set(), out = [];
  for (const o of rows.filter((t) => t.amount < 0).sort((a, b) => a.date.localeCompare(b.date))) {
    const m = ins.find((i) => !used.has(i.id) && i.accountId !== o.accountId && cents(i.amount) === -cents(o.amount) && Math.abs(daysBetween(o.date, i.date)) <= within);
    if (m) { used.add(m.id); out.push({ out: o, in: m, payment: type.get(m.accountId) === "credit" }); }
  }
  return out;
}
/** Categories where this month so far is well above the average of the last three months (calculated). */
export function unusualSpending(txns = [], { today, min = 100, factor = 1.5 } = {}) {
  if (!today) return [];
  const month = today.slice(0, 7);
  const prev = [1, 2, 3].map((n) => { const d = new Date(`${month}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); });
  const by = new Map();
  for (const t of txns) {
    if (!spend(t) || !t.category || !t.date) continue;
    const m = t.date.slice(0, 7), i = m === month ? 0 : prev.indexOf(m) + 1;
    if (i < 0 || (i === 0 && t.date > today)) continue;
    const row = by.get(t.category) || [0, 0, 0, 0];
    row[i] += -t.amount;
    by.set(t.category, row);
  }
  const out = [];
  for (const [category, [now, ...past]] of by) {
    const months = past.filter((v) => v > 0);
    if (months.length < 2) continue; // not enough history to call anything unusual
    const avg = months.reduce((a, b) => a + b, 0) / months.length;
    if (now > avg * factor && now - avg >= min) out.push({ category, now, avg, months: months.length });
  }
  return out.sort((a, b) => (b.now - b.avg) - (a.now - a.avg));
}
/** Money back (last 30 days) that matches an earlier charge of the same amount from the same merchant (90 days before). */
export function refundMatches(txns = [], { today } = {}) {
  const since = today ? addDays(today, -30) : "";
  const backs = txns.filter((t) => live(t) && t.amount > 0 && t.date && (!since || t.date >= since) && (t.kind === "refund" || /refund|return/i.test(`${t.merchant || ""} ${t.note || ""}`)));
  const out = [];
  for (const r of backs) {
    const m = txns.find((c) => live(c) && c.id !== r.id && c.amount < 0 && cents(c.amount) === -cents(r.amount) && norm(c.merchant) && norm(c.merchant) === norm(r.merchant) && c.date <= r.date && daysBetween(c.date, r.date) <= 90);
    if (m) out.push({ refund: r, charge: m });
  }
  return out;
}
/** Incoming money that looks like a repayment of a loan you made and isn't recorded on it. */
export function loanMatches(txns = [], loans = [], people = [], { today } = {}) {
  const since = today ? addDays(today, -30) : "";
  const names = new Map(people.map((p) => [p.id, p.name]));
  const out = [];
  for (const l of loans.filter((x) => live(x) && x.status === "active" && x.dir === "lent" && x.payment > 0)) {
    const who = norm(names.get(l.person) || "").split(" ")[0];
    if (!who || who.length < 3) continue;
    const linked = new Set((l.events || []).map((e) => e.txnId).filter(Boolean));
    for (const t of txns) {
      if (!live(t) || t.amount <= 0 || !t.date || (since && t.date < since) || linked.has(t.id)) continue;
      if (!norm(`${t.merchant || ""} ${t.note || ""}`).split(" ").includes(who)) continue;
      if (Math.abs(t.amount - l.payment) > Math.max(1, l.payment * 0.02)) continue;
      if ((l.events || []).some((e) => e.type === "payment" && Math.abs(daysBetween(e.date, t.date)) <= 2 && Math.abs(e.amount - t.amount) < 0.01)) continue;
      out.push({ loan: l, t, who: names.get(l.person) });
    }
  }
  return out;
}
/** A goal's progress against a straight line from its start to its target date (calculated), or null. */
export function behindPace(g, today) {
  if (!g?.start || !g?.target || g.status === "completed" || g.status === "paused" || g.status === "dropped" || today <= g.start || today >= g.target) return null;
  if (g.measure !== "number" && g.measure !== "milestones") return null;
  const p = goalProgress(g, {});
  if (p.frac == null) return null;
  const expected = daysBetween(g.start, today) / daysBetween(g.start, g.target);
  return expected - p.frac >= 0.2 ? { actual: p.frac, expected, label: p.label } : null;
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
  // ── Sprint 09 ──
  const nowMs = input.now ?? Date.parse(`${today}T12:00:00Z`);
  const accounts = (L.account || []).filter(live);
  const hs = input.healthSync;
  if (hs?.last) {
    const d = daysBetween(String(hs.last).slice(0, 10), today);
    if (d >= 3) add({ key: `healthsync:${String(hs.last).slice(0, 10)}`, det: "healthsync", weight: 2, when: d >= 7 ? "soon" : "later", title: `Apple Health hasn't sent anything for ${d} days`, why: `The last data arrived ${date(String(hs.last).slice(0, 10))}${hs.source ? ` from ${hs.source}` : ""}. Steps, workouts and other synced numbers won't update until it sends again; what you log yourself is unaffected.`, primary: { label: "Check Apple Health", href: "#/settings?s=apple" } });
  }
  const week = addDays(today, 7);
  const un = (L.task || []).filter((t) => live(t) && t.status !== "done" && t.status !== "cancelled" && t.type !== "idea" && t.due && t.due >= today && t.due <= week && !t.scheduledFor && t.estimateMin > 0);
  if (un.length >= 2) {
    const mins = un.reduce((a, t) => a + t.estimateMin, 0);
    add({ key: `unscheduled:${today}:${un.map((t) => t.id).sort().join(",").slice(0, 120)}`, det: "unscheduled", weight: 1, when: "later", title: `${un.length} tasks due this week have no time set aside`, why: `${un.slice(0, 3).map((t) => `${t.title} (${t.estimateMin} min, due ${date(t.due)})`).join("; ")}${un.length > 3 ? "; …" : ""}. About ${Math.round(mins / 6) / 10} hours in all, from your estimates.`, primary: { label: "Plan the week", href: "#/calendar?v=week&plan=1" } });
  }
  for (const b of bills) {
    if (b.status === "cancelled") continue;
    const pr = (b.prices || []).slice().sort((x, y) => x.date.localeCompare(y.date));
    if (pr.length < 2) continue;
    const [a, z] = pr.slice(-2);
    if (!(z.amount > a.amount) || daysBetween(z.date, today) > 45 || z.date > today) continue;
    const pct = Math.round(((z.amount - a.amount) / a.amount) * 100);
    const yearly = b.recur?.freq === "monthly" ? (z.amount - a.amount) * 12 : b.recur?.freq === "yearly" ? z.amount - a.amount : null;
    add({ key: `pricechange:${b.id}:${z.date}`, det: "pricechange", weight: 2, when: "soon", title: `${b.name} went up to ${money(z.amount)}`, why: `From ${money(a.amount)} to ${money(z.amount)} on ${date(z.date)} (${pct}% more${yearly ? `, about ${money(yearly)} more a year` : ""}), from the prices recorded on it. Keeping or cancelling is your call, on ${b.name}'s own page.`, primary: { label: "Open", act: "hq-edit", data: { kind: "bill", id: b.id } } });
  }
  const tp = transferPairs(txns, accounts, { today });
  if (tp.length) {
    const acc = new Map(accounts.map((a) => [a.id, a.name]));
    add({ key: `transfers:${tp.map((x) => `${x.out.id}~${x.in.id}`).join(",").slice(0, 140)}`, det: "transfers", weight: 2, when: "soon",
      title: `${tp.length} transfer${tp.length === 1 ? "" : "s"} between your accounts ${tp.length === 1 ? "is" : "are"} counted as spending and income`,
      why: tp.slice(0, 3).map((x) => `${money(-x.out.amount)} from ${acc.get(x.out.accountId) || "an account"} (${date(x.out.date)}) to ${acc.get(x.in.accountId) || "an account"} (${date(x.in.date)})`).join("; "),
      ops: tp.flatMap((x) => { const k = x.payment ? "payment" : "transfer"; return [{ kind: "txn", id: x.out.id, set: { kind: k, toAccountId: x.in.accountId }, label: `${money(-x.out.amount)} on ${date(x.out.date)}: mark as ${x.payment ? "a card payment" : "a transfer"}` }, { kind: "txn", id: x.in.id, set: { kind: k }, label: `${money(x.in.amount)} arriving ${date(x.in.date)}: mark as ${x.payment ? "a card payment" : "a transfer"}` }]; }),
      primary: { label: "Transactions", href: "#/transactions" } });
  }
  for (const u of unusualSpending(txns, { today }).slice(0, 2)) add({ key: `unusual:${today.slice(0, 7)}:${u.category}`, det: "unusual", weight: 1, when: "later", title: `Spending on ${u.category} is higher than usual`, why: `${money(u.now)} so far this month, against about ${money(u.avg)} a month over the last ${u.months} months (calculated from recorded transactions).`, primary: { label: "See the month", href: "#/cashflow" } });
  for (const r of refundMatches(txns, { today }).slice(0, 3)) add({ key: `refundmatch:${r.refund.id}`, det: "refundmatch", weight: 1, when: "later", title: `${r.refund.merchant || "A merchant"} refunded ${money(r.refund.amount)}`, why: `Matches your ${money(-r.charge.amount)} purchase on ${date(r.charge.date)}; the money came back ${date(r.refund.date)}.`, primary: { label: "Transactions", href: "#/transactions" } });
  for (const m of loanMatches(txns, L.loan || [], L.person || [], { today }).slice(0, 3)) add({ key: `loanmatch:${m.loan.id}:${m.t.id}`, det: "loanmatch", weight: 3, when: "soon", title: `${m.who} may have paid you back ${money(m.t.amount)}`, why: `${money(m.t.amount)} arrived ${date(m.t.date)} ("${m.t.merchant || m.t.note || "transaction"}"), the size of the usual payment on "${m.loan.name}", and it isn't recorded on the loan yet.`, primary: { label: "Record the payment", act: "loan-pay", data: { id: m.loan.id } } });
  for (const r of (L.reservation || []).filter((x) => live(x) && x.type === "flight" && x.status !== "cancelled" && x.start)) {
    const dep = zonedToUtc(r.start, r.startTz || "UTC");
    const h = (dep - nowMs) / 3_600_000;
    if (!(h > 0 && h <= 48)) continue;
    const tr = trips.find((t) => t.id === r.tripId);
    add({ key: `checkin:${r.id}:${String(r.start).slice(0, 10)}`, det: "checkin", weight: h <= 24 ? 4 : 3, when: h <= 24 ? "now" : "soon", title: `${r.name || "Your flight"} leaves ${h <= 24 ? "within a day" : "in under two days"}`, why: `Departs ${String(r.start).slice(11, 16)} local time (${r.startTz || "time zone not recorded"}) on ${date(String(r.start).slice(0, 10))}${r.provider ? ` with ${r.provider}` : ""}. Online check-in often opens about 24 hours before; check with the airline.`, primary: { label: "Open the trip", href: tr ? `#/trip?id=${encodeURIComponent(tr.id)}&tab=reservations` : "#/travel" } });
  }
  for (const tr of trips.filter((x) => x.start && x.end && x.start >= today && daysBetween(today, x.start) <= 120 && x.status !== "cancelled")) {
    for (const d of (L.doc || []).filter((x) => live(x) && x.identity && x.expires)) {
      if (d.expires >= addDays(tr.end, 183)) continue;
      add({ key: `traveldocs:${d.id}:${tr.id}`, det: "traveldocs", weight: d.expires < tr.end ? 4 : 3, when: "soon", title: `${d.title} ${d.expires < tr.end ? "expires before" : "expires within six months of"} ${tr.name}`, why: `It expires ${date(d.expires)}; the trip ends ${date(tr.end)}. Many countries want a passport valid for months after you leave; check the official rules for where you're going.`, primary: { label: "Open the document", act: "hq-edit", data: { kind: "doc", id: d.id } } });
    }
  }
  const buy = shoppingList((L.supply || []).filter(live), today).filter((x) => x.reason !== "on the list");
  if (buy.length) add({ key: `supplies:${today}:${buy.map((x) => x.s.id).sort().join(",").slice(0, 120)}`, det: "supplies", weight: 1, when: "later", title: `${buy.length} household suppl${buy.length === 1 ? "y" : "ies"} to buy`, why: buy.slice(0, 4).map((x) => `${x.s.name} (${x.reason})`).join("; "), primary: { label: "Supplies", href: "#/supplies" } });
  for (const g of (L.goal || []).filter(live)) {
    const b = behindPace(g, today);
    if (b) add({ key: `goalpace:${g.id}:${today.slice(0, 7)}`, det: "goalpace", weight: 1, when: "later", title: `${g.title} is behind its straight-line pace`, why: `${Math.round(b.actual * 100)}% of the way there with ${Math.round(b.expected * 100)}% of the time gone (${b.label}; calculated). Progress often comes in bursts, so this is a guide, not a verdict.`, primary: { label: "Open the goal", act: "hq-edit", data: { kind: "goal", id: g.id } } });
  }
  for (const d of datesSoon((L.person || []).filter(live), today, 14).slice(0, 4)) add({ key: `birthdays:${d.p.id}:${d.label}:${d.date}`, det: "birthdays", weight: d.inDays <= 3 ? 3 : 1, when: d.inDays <= 3 ? "soon" : "later", title: `${d.p.name}'s ${d.label.toLowerCase()} is ${d.inDays === 0 ? "today" : d.inDays === 1 ? "tomorrow" : `in ${d.inDays} days`}`, why: `${date(d.date)}${d.years ? ` (${d.years} years)` : ""}.${d.p.gifts ? ` Gift ideas you saved: ${String(d.p.gifts).slice(0, 120)}` : ""}`, primary: { label: "Open", act: "hq-edit", data: { kind: "person", id: d.p.id } } });
  const ends = [...(L.asset || []).filter(live).map((a) => ({ kind: "asset", rec: a, name: a.name })), ...(L.purchase || []).filter(live).map((p) => ({ kind: "purchase", rec: p, name: p.item || p.title }))].filter((x) => x.rec.warrantyUntil && x.rec.warrantyUntil >= today && daysBetween(today, x.rec.warrantyUntil) <= 30);
  for (const w of ends.slice(0, 3)) add({ key: `warranty:${w.kind}:${w.rec.id}:${w.rec.warrantyUntil}`, det: "warranty", weight: 1, when: "later", title: `The warranty on ${w.name || "something you bought"} ends ${daysBetween(today, w.rec.warrantyUntil) <= 1 ? "very soon" : `in ${daysBetween(today, w.rec.warrantyUntil)} days`}`, why: `Recorded warranty end: ${date(w.rec.warrantyUntil)}. If anything's wrong with it, claim before then.`, primary: { label: "Open", act: "hq-edit", data: { kind: w.kind, id: w.rec.id } } });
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
