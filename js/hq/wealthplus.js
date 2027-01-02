/* ──────────────────────────────────────────────────────────────────────────
   Wealth 2.0 pages (Sprint 07, milestones 15, 18, 19, 22, 24, 27, 28):
   Subscriptions, Bills & payments (with the financial calendar and credit
   cards), Assets & liabilities, Tax records, Reports, and the new tiles and
   observations on the Wealth overview. Every figure links back to records;
   wealth2.js and money.js do the arithmetic.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, shortDate, plural, relDays, bar, MO } from "./kit.js";
import { R, H, list, byId, saveRecord, isDemo } from "./registry.js";
import { hqOf } from "./records.js";
import { cachedBy, stateDeps } from "./cache.js";
import { reconcile, contribVsGrowth, subsView, whatIf, overlaps, subCandidates, freqOf, freqText, finCalendar, cardView, utilization, loanView, peopleBalances, netWorth2, taxYear, taxCsv, rewardView, observations, milestoneTrack } from "./wealth2.js";
import { balanceOn, netWorthSeries, cashFlow, monthStart, monthEnd, prevMonth, goalProgress as wealthGoalProgress } from "./wealth.js";
import { monthlyFlow, merchantKey } from "./wealthintel.js";
import { scopedAccounts, scopedTxns, duplicateIds } from "./wealthview.js";
import { equivalents, nextDate, toMinor, fromMinor, goalOverlap, goalEta } from "./money.js";
import { tripCosts, deadlines as tripDeadlines, tripGroups } from "./travel.js";
import { ownImage } from "./travelview.js";
import { tiles, segmented, chips, more, toggle, preview, previews, stepper, slider, people as pickPeople } from "./ix.js";
import { cancelDeadlines, myShare } from "./wealth3.js";
import { addDays, daysBetween } from "./recur.js";
import { frame } from "./widgets.js";

/* ── shared context ── */
export function wctx(ctx) {
  const st = ctx.state, hq = hqOf(st);
  const cur = hq.wealth.currency || "USD";
  const rates = Object.fromEntries(Object.entries(hq.wealth.fx || {}).map(([c, v]) => [c, { rate: v.rate, asOf: v.date, estimated: v.source === "estimate" }]));
  return { st, hq, cur, rates, today: ctx.today, accounts: scopedAccounts(st), allAccounts: list(st, "account"), txns: scopedTxns(st), bills: list(st, "bill", { archived: true }), loans: list(st, "loan"), peers: list(st, "peer"), expenses: list(st, "expense"), reservations: list(st, "reservation"), trips: list(st, "trip"), people: list(st, "person"), docs: list(st, "doc"), rewards: list(st, "loyalty"), goals: list(st, "fgoal") };
}
const M = (v, c, o) => money(v, c, { cents: false, ...o });
const nameOf = (w, id) => (id === "me" ? "You" : w.people.find((p) => p.id === id)?.name || "Someone");
const SUB_CATS = ["Video", "Music", "Software", "Cloud storage", "News", "Fitness", "Gaming", "Food", "Shopping", "Utilities", "Phone", "Insurance", "Education", "Other"];

/* ══ overview tiles and observations ════════════════════════════════════ */
R.wealthTiles = (ctx) => {
  const w = wctx(ctx);
  const sv = subsView(w.bills, { txns: w.txns, today: w.today, cur: w.cur, rates: w.rates });
  const pb = peopleBalances({ expenses: w.expenses, peers: w.peers, loans: w.loans, reservations: w.reservations, cur: w.cur, rates: w.rates, today: w.today }).people;
  const owed = Object.values(pb).reduce((a, p) => a + p.owesMe + p.loanOwesMe, 0), owe = Object.values(pb).reduce((a, p) => a + p.iOwe + p.loanIOwe, 0);
  const borrowed = w.loans.filter((l) => l.dir === "borrowed" && l.status === "active").reduce((a, l) => a + (loanView(l, w.today).balance || 0), 0);
  const yr = w.today.slice(0, 4);
  const travel = w.trips.filter((t) => (t.start || "").startsWith(yr)).map((t) => tripCosts(t, { reservations: w.reservations, expenses: w.expenses, peers: w.peers, rates: w.rates, cur: w.cur })).reduce((a, m) => a + (m.mine || 0), 0);
  const tile = (href, ico, label, v, sub) => `<a class="wtl" href="${href}">${icon(ico)}<span>${esc(label)}</span><b>${v}</b>${sub ? `<em>${sub}</em>` : ""}</a>`;
  return `<div class="wtl-row">
    ${tile("#/shared", "handshake", "Owed to you", M(owed, w.cur), owe ? `you owe ${M(owe, w.cur)}` : "you owe nothing")}
    ${tile("#/subscriptions", "repeat", "Subscriptions", `${M(sv.monthly, w.cur)}<small>/mo</small>`, `${plural(sv.live.length, "active")} · ${M(sv.yearly, w.cur)} a year`)}
    ${tile("#/loans", "bank", "Loans owed", M(borrowed, w.cur), `${plural(w.loans.filter((l) => l.status === "active").length, "loan")} tracked`)}
    ${tile("#/travel-money", "plane", `Travel in ${yr}`, M(travel, w.cur), "your share")}
  </div>`;
};
R.wealthObs = (ctx) => {
  const obs = buildObs(wctx(ctx));
  if (!obs.length) return "";
  return section("Worth knowing", `<ul class="wo-list">${obs.slice(0, 6).map((o) => `<li><a href="${esc(o.href)}"><b>${esc(o.title)}</b><small>${esc(o.basis)}</small></a></li>`).join("")}</ul>${obs.length > 6 ? `<a class="linkbtn" href="#/reports">All ${obs.length} on Reports</a>` : ""}`, { ico: "spark" });
};
function buildObs(w) {
  const sv = subsView(w.bills, { txns: w.txns, today: w.today, cur: w.cur, rates: w.rates });
  const cards = w.accounts.filter((a) => a.type === "credit" && !a.archived).map((a) => ({ a, v: cardView(a, w.txns, w.today, { balanceOf: balanceOn }) }));
  const loans = w.loans.filter((l) => l.status === "active").map((l) => ({ l, v: loanView(l, w.today) }));
  const pb = peopleBalances({ expenses: w.expenses, peers: w.peers, loans: w.loans, reservations: w.reservations, cur: w.cur, rates: w.rates, today: w.today }).people;
  const mo = { accounts: w.allAccounts, base: w.cur, fx: w.hq.wealth.fx };
  const k = w.today;
  const flows = { this: cashFlow(w.txns, monthStart(k), k, mo), last: cashFlow(w.txns, prevMonth(k), monthEnd(prevMonth(k)), mo) };
  const stale = w.accounts.filter((a) => !a.exclude && !a.archived && (!balanceOn(a, k) || daysBetween(balanceOn(a, k).date, k) > 45)).map((a) => a.id);
  const uncategorized = w.txns.filter((t) => t.date >= addDays(k, -90) && !t.category && t.kind !== "transfer" && t.kind !== "payment").length;
  const unmatched = w.peers.filter((p) => p.status === "completed" && !p.txnId && p.platform !== "cash").length;
  return observations({ subs: sv, cards, loans, people: pb, names: Object.fromEntries(w.people.map((p) => [p.id, p.name])), flows, stale, unmatched, uncategorized, cur: w.cur, today: k,
    fmt: { money: (n) => (n == null ? "—" : M(Number(n), w.cur, { cents: Number(n) % 1 !== 0 })), date: (d) => (d ? shortDate(d) : "—") } });
}

/* ══ Subscriptions ══════════════════════════════════════════════════════ */
R.pages.subscriptions = {
  title: "Subscriptions",
  render: (ctx) => {
    const w = wctx(ctx);
    const v = subsView(w.bills, { txns: w.txns, today: w.today, cur: w.cur, rates: w.rates });
    const ol = overlaps(v);
    const cands = subCandidates(w.txns, w.bills, w.today).filter((c) => !(w.hq.wealth.dismissed?.[`sub:${c.key}`]));
    const sel = new Set((ctx.params?.wi || "").split(",").filter(Boolean));
    const wi = whatIf(v, [...sel], w.cur);
    const f = ctx.params?.f || "live";
    const rows = (f === "live" ? v.live : f === "all" ? v.rows : v.rows.filter((r) => !r.live)).sort((a, b) => (b.monthly || 0) - (a.monthly || 0));
    const maxCat = Math.max(1, ...Object.values(v.byCategory));
    const yr = w.today.slice(0, 4);
    const histYear = w.txns.filter((t) => (t.date || "").startsWith(yr) && t.amount < 0 && v.rows.some((r) => r.b.merchantKey && merchantKey(t.merchant) === r.b.merchantKey)).reduce((a, t) => a - t.amount, 0);
    const card = (r) => `<article class="sb${sel.has(r.b.id) ? " cut" : ""}${r.live ? "" : " off"}" style="--h:${hueOf(r.b.name)}">
      <header>${ownImage(r.b.logo) ? `<span class="sb-logo" style="background-image:url('${esc(ownImage(r.b.logo))}')" role="img" aria-label=""></span>` : `<span class="sb-logo ph">${esc(r.b.name.slice(0, 1).toUpperCase())}</span>`}
        <span class="sb-n"><b>${esc(r.b.name)}</b><small>${esc([r.category, freqText(r.freq), r.scope === "business" ? "business" : ""].filter(Boolean).join(" · "))}</small></span>
        <span class="sb-st ${esc(r.b.status || "active")}">${esc({ active: "Active", trial: "Trial", paused: "Paused", cancelled: "Cancelled", expired: "Expired" }[r.b.status || "active"])}</span></header>
      <div class="sb-m"><b>${r.b.amount != null ? money(r.b.amount, r.b.currency || w.cur) : "—"}</b><span>${r.monthly != null && r.freq?.unit !== "month" ? `${money(r.monthly, w.cur)}/mo · ` : ""}${r.yearly != null ? `${M(r.yearly, w.cur)}/yr` : ""}${r.estimated ? " · estimated" : ""}${r.missingRate ? " · no exchange rate" : ""}</span></div>
      <p class="sb-x">${r.trialIn != null && r.trialIn >= 0 ? `<span class="hq-chip warn">${icon("hourglass")}Trial ends ${esc(relDays(r.b.trialEnds, w.today))}</span>` : ""}${r.priceUp ? `<span class="hq-chip warn">${icon("trend")}Up from ${money(r.priceUp.from, r.b.currency || w.cur)}</span>` : ""}${r.next ? `<span>Next ${esc(shortDate(r.next))} (${esc(relDays(r.next, w.today))})</span>` : ""}${(r.b.sharedWith || []).length || r.b.sharePct != null ? `<span class="hq-chip">${icon("users")}Shared${r.b.sharePct != null ? ` · your share ${money(myShare(r.b), r.b.currency || w.cur)}` : ""}</span>` : ""}</p>
      <footer>${r.live ? `<label class="sb-wi"><input type="checkbox" data-act-change="sub-wi" value="${esc(r.b.id)}"${sel.has(r.b.id) ? " checked" : ""}><span>What if I cancelled it?</span></label>` : ""}<button type="button" class="btn xs" data-act="sub-edit" data-id="${esc(r.b.id)}">${icon("edit")}<span>Open</span></button></footer>
    </article>`;
    return `${header(ctx, { title: "Subscriptions", actions: `<button type="button" class="btn primary" data-act="sub-new">${icon("plus")}<span>Add subscription</span></button>` })}
    <section class="card sb-hero">
      <div><span class="hs-l">Each month</span><b class="sb-big" data-count="${v.monthly}">${money(v.monthly, w.cur)}</b><span class="hs-s">${M(v.yearly, w.cur)} a year · ${plural(v.live.length, "active subscription")}${v.missingRate ? ` · ${v.missingRate} without a rate not counted` : ""}</span></div>
      <div><span class="hs-l">Personal</span><b>${money(v.personal, w.cur)}</b><span class="hs-s">a month</span></div>
      <div><span class="hs-l">Business</span><b>${money(v.business, w.cur)}</b><span class="hs-s">a month</span></div>
      <div><span class="hs-l">Charged in ${yr}</span><b>${M(histYear, w.cur)}</b><span class="hs-s">matched charges</span></div>
      ${sel.size ? `<div class="sb-wires"><span class="hs-l">Hypothetical: cancel ${sel.size}</span><b class="pos">−${money(wi.monthly, w.cur)}/mo</b><span class="hs-s">saves ${M(wi.yearly, w.cur)} a year · you'd pay ${money(wi.after, w.cur)} a month. Nothing is cancelled: that's done with each service.</span><button type="button" class="btn xs ghost" data-act="sub-wi-clear">Clear</button></div>` : ""}
    </section>
    <div class="tw-cols">
      ${section("By category", Object.keys(v.byCategory).length ? `<ul class="tm-cats">${Object.entries(v.byCategory).sort((a, b) => b[1] - a[1]).map(([k, x]) => `<li><span class="tm-cat static"><span>${esc(k)}</span><i style="--w:${(x / maxCat) * 100}%" data-fill></i><b>${money(x, w.cur)}</b></span></li>`).join("")}</ul>` : `<p class="hint small">No active subscriptions.</p>`, { ico: "pie" })}
      ${(() => { const dl = cancelDeadlines(w.bills, w.today, 45); return dl.length ? section("Decide by", `<ul class="sb-cal">${dl.map((x) => `<li><span class="dl-d"><b>${esc(shortDate(x.date))}</b><small>${esc(relDays(x.date, w.today))}</small></span><span>${esc(x.bill.name)}<small class="sb-why">${x.basis === "trial" ? "the trial converts" : "it renews"} ${esc(shortDate(x.end))}${x.bill.noticeDays ? `, ${x.bill.noticeDays} days' notice` : ""}</small></span><b>${x.bill.amount != null ? money(x.bill.amount, x.bill.currency || w.cur) : "—"}</b></li>`).join("")}</ul><p class="hint small">The last day to change your mind before the next charge. A reminder only: keeping or cancelling is your call.</p>`, { ico: "hourglass" }) : ""; })()}
      ${section("Next 30 days", v.upcoming.length ? `<ul class="sb-cal">${v.upcoming.map((r) => `<li><span class="dl-d"><b>${esc(shortDate(r.next))}</b><small>${esc(relDays(r.next, w.today))}</small></span><span>${esc(r.b.name)}</span><b>${r.b.amount != null ? money(r.b.amount, r.b.currency || w.cur) : "—"}</b></li>`).join("")}</ul>` : `<p class="hint small">No renewals in the next 30 days.</p>`, { ico: "calendar" })}
    </div>
    ${cands.length ? (() => { const candLi = (c) => `<li class="${c.kind}"><span><b>${esc(c.name)}</b><small>${esc(c.why)}</small></span><em>${money(c.amount, w.cur)} ${esc(c.freq)}</em>${c.kind === "subscription" ? `<button type="button" class="btn xs" data-act="sub-confirm" data-key="${esc(c.key)}" data-name="${esc(c.name)}" data-amount="${c.amount}" data-freq="${esc(c.freq)}" data-next="${esc(c.next)}">Track it</button>` : `<span class="hq-chip">${c.kind === "installment" ? "Payment plan" : "Regular shopping"}</span>`}<button type="button" class="btn xs ghost" data-act="sub-dismiss" data-key="${esc(c.key)}">Not one</button></li>`; const strong = cands.filter((c) => c.kind !== "repeat"), loose = cands.filter((c) => c.kind === "repeat");
      return section("Possibly subscriptions", `<p class="hint small">Found in your transactions. Nothing is added until you say so.</p>${strong.length ? `<ul class="sb-cand">${strong.map(candLi).join("")}</ul>` : `<p class="hint small">No steady repeating charges found.</p>`}${loose.length ? more("Repeats with varying amounts: probably regular shopping", `<ul class="sb-cand">${loose.map(candLi).join("")}</ul>`, { count: String(loose.length) }) : ""}`, { ico: "spark" }); })() : ""}
    ${ol.length ? section("Overlap", ol.map((o) => `<p class="hint">${plural(o.rows.length, "subscription")} in ${esc(o.category)}: ${o.rows.map((r) => esc(r.b.name)).join(", ")} — ${money(o.monthly, w.cur)} a month together. Worth a look; only you know if you use them all.</p>`).join(""), { ico: "alert" }) : ""}
    <div class="kx-seg sm sb-f" role="group" aria-label="Show">${[["live", "Active & trials"], ["off", "Paused & cancelled"], ["all", "All"]].map(([x, l]) => `<button type="button" class="kx-sgb${f === x ? " on" : ""}" aria-pressed="${f === x}" data-act="sub-f" data-v="${x}">${l}</button>`).join("")}</div>
    ${rows.length ? `<div class="sb-grid">${rows.map(card).join("")}</div>` : section("", empty({ ico: "repeat", title: "No subscriptions here", text: "Add the services you pay for regularly, or confirm ones found in your transactions.", action: `<button type="button" class="btn primary" data-act="sub-new">Add subscription</button>` }))}
    <p class="hint small">${icon("lock")} Ash HQ never cancels or changes a subscription with the service: cancellation links open the service's own page.</p>`;
  },
};
const hueOf = (s) => { let h = 0; for (const c of String(s || "")) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const setP = (k, v) => { const p = { ...(H.ctx().params || {}) }; p[k] = v; H.setRouteParams(p); };
R.acts["sub-f"] = (el) => { setP("f", el.dataset.v === "live" ? "" : el.dataset.v); return false; };
R.acts["sub-wi"] = (el) => { const s = new Set((H.ctx().params?.wi || "").split(",").filter(Boolean)); if (el.checked) s.add(el.value); else s.delete(el.value); setP("wi", [...s].join(",")); return false; };
R.acts["sub-wi-clear"] = () => { setP("wi", ""); return false; };
R.acts["sub-dismiss"] = async (el) => { const { saveHQ } = await import("./registry.js"); const hq = hqOf(H.state()); saveHQ({ ...hq, wealth: { ...hq.wealth, dismissed: { ...(hq.wealth.dismissed || {}), [`sub:${el.dataset.key}`]: H.ctx().today } } }); H.toast("Won't suggest it again"); return false; };
R.acts["sub-confirm"] = (el) => {
  const freq = { weekly: { freq: "weekly", interval: 1 }, biweekly: { freq: "weekly", interval: 2 }, monthly: { freq: "monthly", interval: 1 }, quarterly: { freq: "monthly", interval: 3 }, yearly: { freq: "yearly", interval: 1 } }[el.dataset.freq] || { freq: "monthly", interval: 1 };
  openBill({ kind: "subscription", name: el.dataset.name, amount: Number(el.dataset.amount), recur: freq, due: el.dataset.next, merchantKey: el.dataset.key, status: "active", prov: { via: "calculated", label: "Detected from repeated charges" } });
  return false;
};
R.acts["sub-new"] = () => { openBill({ kind: "subscription", status: "active", recur: { freq: "monthly", interval: 1 }, due: H.ctx().today }); return false; };
R.acts["sub-edit"] = (el) => { const b = byId(H.state(), "bill", el.dataset.id); if (b) openBill(b); return false; };
R.acts["bill-new"] = () => { openBill({ kind: "bill", status: "active", recur: { freq: "monthly", interval: 1 }, due: H.ctx().today }); return false; };
R.acts["bill-edit"] = (el) => { const b = byId(H.state(), "bill", el.dataset.id); if (b) openBill(b); return false; };
export function openBill(d) { H.openPanel({ kind: "billedit", draft: { _new: !d.id, currency: hqOf(H.state()).wealth.currency, scope: "personal", ...structuredClone(d) }, wide: true }); }

/* the subscription / bill editor: frequency control with live monthly and yearly cost */
const FREQS = [["m1", "Monthly", { freq: "monthly", interval: 1 }], ["y1", "Yearly", { freq: "yearly", interval: 1 }], ["m3", "Quarterly", { freq: "monthly", interval: 3 }], ["w1", "Weekly", { freq: "weekly", interval: 1 }], ["custom", "Custom", null]];
const freqKey = (r) => { if (!r) return "once"; const x = FREQS.find(([, , f]) => f && f.freq === r.freq && (f.interval || 1) === (r.interval || 1)); return x ? x[0] : "custom"; };
R.panels.billedit = (ctx, p) => {
  const d = p.draft, st = ctx.state;
  const fk = freqKey(d.recur);
  const accts = list(st, "account").filter((a) => ["checking", "credit", "savings", "cash"].includes(a.type));
  const sub = d.kind === "subscription";
  const ph = (d.prices || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  return `<form class="rse bie" data-form="billedit" data-kind="bill" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">Wealth</div><h2>${d._new ? (sub ? "New subscription" : "New bill") : esc(d.name)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="rse-body">
      <div class="rse-main">
        ${segmented({ name: "f.kind", value: d.kind || "subscription", label: "What it is", options: [["subscription", "Subscription"], ["bill", "Bill"], ["insurance", "Insurance"], ["debt", "Debt payment"], ["other", "Other"]] })}
        <label class="kxf"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="f.name" value="${esc(d.name || "")}" required maxlength="200" placeholder="${sub ? "StreamCo Premium" : "Electricity"}" data-focus></span></label>
        <div class="exp-amt"><label><span class="sr-only">Amount</span><input type="number" name="f.amount" value="${esc(d.amount ?? "")}" step="any" min="0" inputmode="decimal" placeholder="0.00"></label><input name="f.currency" value="${esc(d.currency || "USD")}" maxlength="3" aria-label="Currency"></div>
        <div class="kxf"><span class="kxf-l">How often</span>
          <div class="kx-seg" role="radiogroup" aria-label="How often">${[...FREQS, ["once", "Once", null]].map(([k, l]) => `<label class="kx-sgo"><input type="radio" name="bfreq" value="${k}"${fk === k ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
          <div class="bie-custom"${fk === "custom" ? "" : " hidden"}><span>Every</span>${stepper({ name: "bevery", value: d.recur?.interval || 1, min: 1, max: 52 })}<select name="bunit" aria-label="Unit"><option value="monthly"${d.recur?.freq === "monthly" ? " selected" : ""}>months</option><option value="weekly"${d.recur?.freq === "weekly" ? " selected" : ""}>weeks</option><option value="yearly"${d.recur?.freq === "yearly" ? " selected" : ""}>years</option><option value="every"${d.recur?.freq === "every" ? " selected" : ""}>days</option></select></div></div>
        <div class="rse-g"><label class="kxf"><span class="kxf-l">${sub ? "Next payment" : "Next due"}</span><span class="kx-sv"><input type="date" name="f.due" value="${esc(d.due || "")}"></span></label>
          ${accts.length ? `<label class="kxf"><span class="kxf-l">Paid from</span><span class="kx-sv wide"><select name="f.accountId"><option value="">Not set</option>${accts.map((a) => `<option value="${esc(a.id)}"${a.id === d.accountId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></span></label>` : ""}</div>
        ${chips({ name: "f.category", value: d.category || "", multi: false, label: "Category", options: (sub ? SUB_CATS : hqOf(st).wealth.spend).map((c) => [c, c]) })}
        ${segmented({ name: "f.status", value: d.status || "active", label: "Status", options: [["active", "Active"], ["trial", "Free trial"], ["paused", "Paused"], ["cancelled", "Cancelled"], ["expired", "Expired"]] })}
        <label class="kxf bie-trial"><span class="kxf-l">Trial ends</span><span class="kx-sv"><input type="date" name="f.trialEnds" value="${esc(d.trialEnds || "")}"></span></label>
        <div class="rse-g">${segmented({ name: "f.scope", value: d.scope || "personal", label: "Personal or business", options: [["personal", "Personal"], ["business", "Business"]] })}${toggle({ name: "f.autopay", checked: !!d.autopay, label: "Autopay", hint: "Paid automatically" })}</div>
        ${more("Cancellation, terms, history and notes", `<div class="rse-g"><label class="kxf"><span class="kxf-l">Started</span><span class="kx-sv"><input type="date" name="f.started" value="${esc(d.started || "")}"></span></label><label class="kxf"><span class="kxf-l">Renews or contract ends</span><span class="kx-sv"><input type="date" name="f.renewsOn" value="${esc(d.renewsOn || "")}"></span></label><label class="kxf"><span class="kxf-l">Cancel page (https)</span><span class="kx-sv wide"><input type="url" name="f.cancelUrl" value="${esc(d.cancelUrl || "")}"></span></label><label class="kxf"><span class="kxf-l">Logo link (https)</span><span class="kx-sv wide"><input type="url" name="f.logo" value="${esc(d.logo || "")}"></span><em class="kxf-h">Only images stored in Ash HQ itself are shown (privacy: outside images are never loaded); otherwise the first letter is used.</em></label></div>
          <label class="kxf wide"><span class="kxf-l">How to cancel</span><textarea name="f.cancelHow" rows="2">${esc(d.cancelHow || "")}</textarea></label><label class="kxf wide"><span class="kxf-l">Contract terms</span><textarea name="f.terms" rows="2">${esc(d.terms || "")}</textarea></label><label class="kxf wide"><span class="kxf-l">How much you use it</span><textarea name="f.usage" rows="2">${esc(d.usage || "")}</textarea></label>
          <div class="kxf"><span class="kxf-l">Price history</span>${ph.length ? `<ul class="bie-ph">${ph.map((x) => `<li><span>${esc(shortDate(x.date))} ${x.date.slice(0, 4)}</span><b>${money(x.amount, d.currency || "USD")}</b></li>`).join("")}</ul>` : `<p class="kxf-h">Changing the amount and saving records the old price here, dated today.</p>`}</div>
          <div class="rse-g"><label class="kxf"><span class="kxf-l">Notice needed to cancel (days)</span><span class="kx-sv"><input type="number" name="f.noticeDays" value="${esc(d.noticeDays ?? "")}" min="0" max="365" inputmode="numeric"></span></label>
            <label class="kxf"><span class="kxf-l">Your share if it's shared (%)</span><span class="kx-sv"><input type="number" name="f.sharePct" value="${esc(d.sharePct ?? "")}" min="0" max="100" step="any" inputmode="decimal"></span></label></div>
          ${pickPeople({ name: "f.sharedWith", value: d.sharedWith || [], list: list(st, "person").sort((a, b) => a.name.localeCompare(b.name)), label: "Shared with", withMe: false, empty: "Add people on the People page to note who shares it." })}
          <label class="kxf wide"><span class="kxf-l">Alternatives you've noted</span><textarea name="f.alternatives" rows="2">${esc(d.alternatives || "")}</textarea></label>
          ${d.cancelUrl ? `<p><a class="linkish" href="${esc(d.cancelUrl)}" target="_blank" rel="noopener noreferrer nofollow">Open the service's cancellation page ${icon("link")}</a></p>` : ""}`)}
      </div>
      <div class="rse-side" role="complementary" aria-label="Preview">${preview("bill", billPreview(d))}</div>
    </div>
    <footer class="rse-f">${!d._new ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="bill" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${d._new ? "Add" : "Save"}</button></footer>
  </form>`;
};
function readFreq(form) {
  const k = form.querySelector('input[name="bfreq"]:checked')?.value || "m1";
  if (k === "once") return undefined;
  if (k === "custom") return { freq: form.elements.bunit?.value || "monthly", interval: Math.max(1, Number(form.elements.bevery?.value) || 1) };
  return FREQS.find(([x]) => x === k)?.[2];
}
function billPreview(d) {
  const f = freqOf(d);
  const eq = d.amount != null && f ? equivalents(d.amount, d.currency || "USD", f) : null;
  const c = d.currency || "USD";
  return `<span class="kx-prev-l">What it costs</span><div class="bie-prev">
    <div><small>${esc(freqText(f))}</small><b>${d.amount != null && d.amount !== "" ? money(Number(d.amount), c) : "—"}</b></div>
    <div><small>A month${eq && !eq.exact ? " (about)" : ""}</small><b>${eq ? money(eq.monthly, c) : "—"}</b></div>
    <div><small>A year${eq && !eq.exact ? " (about)" : ""}</small><b>${eq ? money(eq.yearly, c) : "—"}</b></div>
    ${d.due && f ? `<div><small>Next three</small><span>${[0, 1, 2].map((i) => { let x = nextDate(d.due, f, d.due); for (let j = 0; j < i; j++) x = nextDate(d.due, f, addDays(x, 1)); return shortDate(x); }).join(" · ")}</span></div>` : ""}
    ${d.status === "trial" && d.trialEnds ? `<div class="warn"><small>Trial</small><span>Ends ${esc(shortDate(d.trialEnds))}: the first charge would follow.</span></div>` : ""}
  </div>`;
}
previews.bill = (form) => {
  const p = H.panel(); if (!p) return "";
  const amount = form.elements["f.amount"]?.value;
  const d = { ...p.draft, amount: amount === "" ? null : Number(amount), currency: (form.elements["f.currency"]?.value || "USD").toUpperCase(), recur: readFreq(form), due: form.elements["f.due"]?.value, status: form.querySelector('input[name="f.status"]:checked')?.value, trialEnds: form.elements["f.trialEnds"]?.value };
  form.querySelector(".bie-custom")?.toggleAttribute("hidden", form.querySelector('input[name="bfreq"]:checked')?.value !== "custom");
  form.querySelector(".bie-trial")?.toggleAttribute("hidden", d.status !== "trial");
  return billPreview(d);
};
R.forms.billedit = async (f) => {
  const p = H.panel(); if (!p) return;
  const { readRecordForm } = await import("./kit.js");
  const { _new, ...base } = p.draft;
  const raw = readRecordForm(f, base);
  raw.recur = readFreq(f);
  if (raw.currency) raw.currency = String(raw.currency).toUpperCase();
  if (raw.status !== "trial") raw.trialEnds = raw.trialEnds || undefined;
  if (raw.status === "cancelled" && !base.cancelledOn) raw.cancelledOn = H.ctx().today;
  // a changed price keeps the old one in the history (a fact with today's date)
  if (!_new && base.amount != null && raw.amount != null && Number(raw.amount) !== Number(base.amount)) {
    const hist = (base.prices || []).slice();
    if (!hist.length) hist.push({ date: base.updatedAt?.slice(0, 10) || H.ctx().today, amount: base.amount });
    hist.push({ date: H.ctx().today, amount: Number(raw.amount) });
    raw.prices = hist;
  }
  const rec = saveRecord("bill", raw);
  if (rec) { H.closePanel(); H.toast(_new ? "Added" : "Saved"); }
};

/* ══ Bills & payments: the financial calendar and credit cards ══════════ */
R.pages.bills = {
  title: "Bills & payments",
  render: (ctx) => {
    const w = wctx(ctx);
    const m = /^\d{4}-\d{2}$/.test(ctx.params?.m || "") ? ctx.params.m : w.today.slice(0, 7);
    const from = `${m}-01`, to = monthEnd(from);
    const g = tripGroups(w.trips, w.today);
    const tdl = [...g.active, ...g.upcoming].flatMap((t) => tripDeadlines(t, w.reservations, w.today, { docs: w.docs }).filter((x) => x.kind === "pay").map((x) => ({ ...x, ref: { k: "trip", id: t.id } })));
    const pb = peopleBalances({ expenses: w.expenses, peers: w.peers, loans: w.loans, reservations: w.reservations, cur: w.cur, rates: w.rates, today: w.today }).people;
    const owed = Object.entries(pb).filter(([, p]) => p.owesMe > 0).map(([id, p]) => ({ name: nameOf(w, id), amount: p.owesMe, currency: w.cur, ref: { k: "person", id } }));
    const cal = finCalendar({ bills: w.bills, accounts: w.accounts, loans: w.loans, expected: (w.hq.wealth.expected || []), tripDeadlines: tdl, owedToMe: owed }, from, to);
    const dated = cal.filter((x) => !x.undated);
    const byDay = {};
    for (const x of dated) (byDay[x.date] ||= []).push(x);
    const outM = dated.filter((x) => x.dir === "out" && x.amount != null).reduce((a, x) => a + (x.currency && x.currency !== w.cur ? 0 : x.amount), 0);
    const inM = dated.filter((x) => x.dir === "in" && x.amount != null).reduce((a, x) => a + x.amount, 0);
    const cards = w.accounts.filter((a) => a.type === "credit" && !a.archived).map((a) => ({ a, v: cardView(a, w.txns, w.today, { balanceOf: balanceOn }) }));
    const u = utilization(cards.map((c) => c.v));
    const prev = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 2, 1)).toISOString().slice(0, 7), next = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 1)).toISOString().slice(0, 7);
    const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7, days = Number(to.slice(8));
    const KIND = { bill: ["Bill", "receipt"], subscription: ["Subscription", "repeat"], card: ["Card payment", "card"], fee: ["Annual fee", "card"], loan: ["Loan", "bank"], travel: ["Trip payment", "plane"], trial: ["Trial ends", "hourglass"], income: ["Expected income", "trend"], reimburse: ["Owed to you", "handshake"] };
    const rows = cal.filter((x) => x.date >= w.today || x.date.slice(0, 7) !== w.today.slice(0, 7));
    const overdue = w.bills.filter((b) => !b.archived && b.status === "active" && !b.recur && b.due && b.due < w.today);
    return `${header(ctx, { title: "Bills & payments", actions: `<button type="button" class="btn" data-act="exp-income">${icon("trend")}<span>Expected income</span></button><button type="button" class="btn primary" data-act="bill-new">${icon("plus")}<span>Add a bill</span></button>` })}
    <section class="card fca">
      <div class="fca-h"><button type="button" class="btn sm ghost" data-act="fca-m" data-v="${prev}" aria-label="Previous month">${icon("chevl")}</button><h2>${esc(MO[Number(m.slice(5)) - 1])} ${m.slice(0, 4)}</h2><button type="button" class="btn sm ghost" data-act="fca-m" data-v="${next}" aria-label="Next month">${icon("chevr")}</button>
        <span class="fca-sum"><span>Going out <b>${M(outM, w.cur)}</b></span><span>Expected in <b>${M(inM, w.cur)}</b> <em>not received yet</em></span></span></div>
      <div class="fca-grid" role="grid" aria-label="Money dates this month">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<span class="fca-wd">${d}</span>`).join("")}${Array.from({ length: lead }, () => "<span></span>").join("")}${Array.from({ length: days }, (_, i) => { const k = `${m}-${String(i + 1).padStart(2, "0")}`; const xs = byDay[k] || []; return `<div class="fca-d${k === w.today ? " t" : ""}${xs.length ? " has" : ""}" role="gridcell"><b>${i + 1}</b>${xs.slice(0, 3).map((x) => `<span class="fca-e ${x.kind}${x.expected ? " exp" : ""}" title="${esc(`${x.title}${x.amount != null ? ` · ${money(x.amount, x.currency || w.cur)}` : ""}${x.expected ? " (expected)" : ""}`)}">${icon(KIND[x.kind]?.[1] || "dots")}<i>${esc(x.title)}</i></span>`).join("")}${xs.length > 3 ? `<span class="fca-more">+${xs.length - 3}</span>` : ""}</div>`; }).join("")}</div>
    </section>
    <div class="tw-cols">
      ${section("Coming up", rows.length ? `<ul class="fca-list">${rows.slice(0, 18).map((x) => `<li class="${x.kind}${x.expected ? " exp" : ""}"><span class="dl-d"><b>${x.undated ? "Any time" : esc(shortDate(x.date))}</b><small>${x.undated ? "no date" : esc(relDays(x.date, w.today))}</small></span><span class="fca-t">${icon(KIND[x.kind]?.[1] || "dots")}<span><b>${esc(x.title)}</b><small>${esc([KIND[x.kind]?.[0], x.autopay ? "autopay" : "", x.minimum ? "minimum shown" : "", x.expected ? "expected, not received" : ""].filter(Boolean).join(" · "))}</small></span></span><b class="fca-a ${x.dir}">${x.amount != null ? `${x.dir === "in" ? "+" : ""}${money(x.amount, x.currency || w.cur)}` : "—"}</b></li>`).join("")}</ul>` : `<p class="hint small">Nothing this month.</p>`, { ico: "calendar" })}
      <div class="col">
        ${overdue.length ? section("Past due", `<ul class="hq-list">${overdue.map((b) => `<li><button type="button" class="hq-row" data-act="bill-edit" data-id="${esc(b.id)}"><span class="rt"><b>${esc(b.name)}</b><span>was due ${esc(relDays(b.due, w.today))}</span></span><span class="rv">${b.amount != null ? money(b.amount, w.cur) : ""}</span></button></li>`).join("")}</ul>`, { ico: "alert" }) : ""}
        ${section("Credit cards", cards.length ? `${u ? `<div class="crd-u"><span>Overall utilization</span>${bar(u.frac, "Utilization", u.frac > 0.3 ? "over" : "")}<b>${Math.round(u.frac * 100)}%</b><small>${M(u.owed, w.cur)} of ${M(u.limit, w.cur)}${u.cards < u.of ? ` · ${u.of - u.cards} card${u.of - u.cards === 1 ? "" : "s"} without a limit or balance left out` : ""}</small></div>` : ""}
          <div class="crd-grid">${cards.map(({ a, v }) => `<button type="button" class="crd" data-act="hq-edit" data-kind="account" data-id="${esc(a.id)}" style="--h:${hueOf(a.institution || a.name)}">
            <span class="crd-top"><b>${esc(a.name)}</b><small>${esc(a.institution || "")}${a.last4 ? ` ·· ${esc(a.last4)}` : ""}</small></span>
            <span class="crd-bal"><small>Balance${v.asOf ? ` (${esc(shortDate(v.asOf))})` : ""}</small><b>${v.owed != null ? money(v.owed, a.currency || w.cur) : "—"}</b></span>
            ${R.cardCycleHtml ? R.cardCycleHtml(a, w.txns, w.today, w.cur) : ""}
            ${v.util != null ? `<span class="crd-util">${bar(v.util, "Utilization", v.util > 0.3 ? "over" : "")}<small>${Math.round(v.util * 100)}% of ${M(v.limit, a.currency || w.cur)} · ${M(v.available, a.currency || w.cur)} available</small></span>` : ""}
            <span class="crd-f">${v.due ? `<span>Due ${esc(shortDate(v.due))}${v.minPay != null ? ` · min ${money(v.minPay, a.currency || w.cur)}` : ""}${a.autopay ? ` · autopay ${esc(a.autopay)}` : ""}</span>` : ""}${a.apr ? `<span>APR ${a.apr}%</span>` : ""}${v.interest12 ? `<span>Interest this year ${money(v.interest12, a.currency || w.cur)}</span>` : ""}${a.annualFee ? `<span>Annual fee ${money(a.annualFee, a.currency || w.cur)}${a.feeMonth ? ` in ${MO[a.feeMonth - 1]}` : ""}</span>` : ""}${a.rewardsProgram ? `<span>${esc(a.rewardsProgram)}</span>` : ""}</span>
            ${v.missing.length ? `<span class="crd-miss">${icon("alert")}Not recorded: ${esc(v.missing.join(", "))}</span>` : ""}
          </button>`).join("")}</div><p class="hint small">Payments to a card are never counted as spending: the purchases already were. Only statement details go here — never the card number or security code.</p>` : `<p class="hint small">Add a credit card under Accounts (type: credit) with its limit and due day to see utilization and due dates here.</p>`, { ico: "card" })}
        ${rewardsCard(w)}
      </div>
    </div>`;
  },
};
const monthEndK = (k) => monthEnd(k);
R.acts["fca-m"] = (el) => { H.setRouteParams({ m: el.dataset.v }); return false; };
function rewardsCard(w) {
  if (!w.rewards.length) return section("Rewards and points", `<p class="hint small">Track points and miles balances. They're never counted as cash unless you set a value per point.</p><button type="button" class="btn sm" data-act="hq-new" data-kind="loyalty">${icon("plus")}<span>Add a programme</span></button>`, { ico: "star" });
  return section("Rewards and points", `<ul class="hq-list">${w.rewards.map((r) => { const v = rewardView(r); return `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="loyalty" data-id="${esc(r.id)}"><span class="rt"><b>${esc(r.program)}</b><span>${esc(v.basis)}${v.asOf ? ` · as of ${shortDate(v.asOf)}` : ""}${r.expires ? ` · expires ${shortDate(r.expires)}` : ""}</span></span><span class="rv">${v.balance != null ? v.balance.toLocaleString("en-US") : "—"}${v.value != null ? `<small> ≈ ${money(v.value, w.cur)}</small>` : ""}</span></button></li>`; }).join("")}</ul>`, { ico: "star", action: `<button type="button" class="linkbtn" data-act="hq-new" data-kind="loyalty">Add</button>` });
}
/* expected income: a list in Wealth settings, shown as expected (never as money received) */
R.acts["exp-income"] = () => { H.openPanel({ kind: "expinc" }); return false; };
R.panels.expinc = (ctx) => {
  const hq = hqOf(ctx.state), xs = hq.wealth.expected || [];
  return `<form class="rse" data-form="expinc">
    <header class="rse-h"><div><div class="eyebrow">Bills & payments</div><h2>Expected income</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">Money you expect, for the calendar and planning. It's always shown as expected — never counted as received until a transaction arrives.</p>
    ${xs.length ? `<ul class="hq-list">${xs.map((x, i) => `<li><span class="hq-row"><span class="rt"><b>${esc(x.title)}</b><span>${esc(shortDate(x.date))} ${x.date.slice(0, 4)}</span></span><span class="rv">${money(x.amount, hq.wealth.currency)}</span><button type="button" class="btn xs ghost" data-act="expinc-del" data-i="${i}" aria-label="Remove">${icon("x")}</button></span></li>`).join("")}</ul>` : ""}
    <div class="rse-g"><label class="kxf"><span class="kxf-l">What</span><span class="kx-sv wide"><input name="title" placeholder="Paycheck" maxlength="80" required></span></label><label class="kxf"><span class="kxf-l">When</span><span class="kx-sv"><input type="date" name="date" required></span></label><label class="kxf"><span class="kxf-l">Amount</span><span class="kx-sv"><input type="number" name="amount" step="any" min="0" inputmode="decimal" required></span></label></div>
    ${segmented({ name: "rep", value: "", label: "Repeats", options: [["", "Once"], ["2w", "Every 2 weeks"], ["1m", "Monthly"]] })}
    <footer class="rse-f"><button type="button" class="btn" data-close>Done</button><button class="btn primary">Add</button></footer></form>`;
};
R.forms.expinc = async (f) => {
  const { saveHQ } = await import("./registry.js");
  const hq = hqOf(H.state());
  const base = { title: f.elements.title.value.trim(), date: f.elements.date.value, amount: Number(f.elements.amount.value), kind: "income" };
  if (!base.title || !base.date || !(base.amount > 0)) return;
  const rep = f.querySelector('input[name="rep"]:checked')?.value;
  const add = [base];
  if (rep) for (let i = 1; i < (rep === "2w" ? 13 : 6); i++) add.push({ ...base, date: rep === "2w" ? addDays(base.date, 14 * i) : new Date(Date.UTC(Number(base.date.slice(0, 4)), Number(base.date.slice(5, 7)) - 1 + i, Number(base.date.slice(8)))).toISOString().slice(0, 10) });
  saveHQ({ ...hq, wealth: { ...hq.wealth, expected: [...(hq.wealth.expected || []), ...add].sort((a, b) => a.date.localeCompare(b.date)).slice(-60) } });
  H.refreshPanel(); H.toast(`${plural(add.length, "date")} added`);
};
R.acts["expinc-del"] = async (el) => { const { saveHQ } = await import("./registry.js"); const hq = hqOf(H.state()); const xs = (hq.wealth.expected || []).slice(); xs.splice(Number(el.dataset.i), 1); saveHQ({ ...hq, wealth: { ...hq.wealth, expected: xs } }); H.refreshPanel(); return false; };

/* ══ Assets & liabilities ═══════════════════════════════════════════════ */
R.pages.networth = {
  title: "Assets & liabilities",
  render: (ctx) => {
    const w = wctx(ctx);
    const scope = ctx.params?.s === "business" ? "business" : ctx.params?.s === "all" ? "all" : "personal";
    const nw = netWorth2({ accounts: w.allAccounts, loans: w.loans, balanceOf: balanceOn, today: w.today, cur: w.cur, rates: w.rates, includeLent: ctx.params?.lent !== "0", scope });
    const series = netWorthSeries(w.accounts, w.today, 12, w.cur, w.hq.wealth.fx);
    const GROUP = { checking: "Cash", savings: "Cash", cash: "Cash", investment: "Investments", retirement: "Investments", asset: "Property & other assets", receivable: "Money lent", credit: "Credit cards", loan: "Loans", liability: "Other debts" };
    const groups = {};
    for (const r of nw.rows) (groups[GROUP[r.type] || "Other"] ||= []).push(r);
    const maxAbs = Math.max(1, ...nw.rows.map((r) => Math.abs(r.value)));
    const sv = series.filter((p) => p.v != null);
    return `${header(ctx, { title: "Assets & liabilities", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="account" data-preset='${esc(JSON.stringify({ type: "asset" }))}'>${icon("plus")}<span>Add an asset</span></button>` })}
    <section class="card nw2">
      <div><span class="hs-l">Net worth <em class="calc">calculated</em></span><b class="nw2-v" data-count="${nw.total}">${M(nw.total, w.cur)}</b>
        <span class="hs-s">${plural(nw.rows.length, "item")}${nw.missing.length ? ` · ${nw.missing.length} left out (${esc([...new Set(nw.missing.map((x) => x.why))].join(", "))})` : ""}${nw.stale.length ? ` · ${nw.stale.length} older than 45 days` : ""}${nw.estimated.length ? ` · ${nw.estimated.length} estimated valuation${nw.estimated.length === 1 ? "" : "s"}` : ""}</span></div>
      <div class="nw2-bars"><div><span>Assets</span><i style="--w:${(nw.assets / Math.max(1, nw.assets + nw.liabilities)) * 100}%" class="a" data-fill></i><b>${M(nw.assets, w.cur)}</b></div><div><span>Liabilities</span><i style="--w:${(nw.liabilities / Math.max(1, nw.assets + nw.liabilities)) * 100}%" class="l" data-fill></i><b>${M(nw.liabilities, w.cur)}</b></div><div><span>Liquid</span><i style="--w:${(nw.liquid / Math.max(1, nw.assets)) * 100}%" class="q" data-fill></i><b>${M(nw.liquid, w.cur)}</b></div></div>
      <div class="nw2-tools"><div class="kx-seg sm" role="group" aria-label="Scope">${[["personal", "Personal"], ["business", "Business"], ["all", "Both"]].map(([v, l]) => `<button type="button" class="kx-sgb${scope === v ? " on" : ""}" aria-pressed="${scope === v}" data-act="nw2-s" data-v="${v}">${l}</button>`).join("")}</div>
        <label class="kx-tog sm"><input type="checkbox" role="switch" data-act-change="nw2-lent"${ctx.params?.lent !== "0" ? " checked" : ""}><i></i><span><b>Count money lent to people</b></span></label></div>
    </section>
    ${sv.length > 1 ? section("Over the last year", `<div class="tm-days nw2-t">${series.map((p) => `<span title="${esc(`${p.k.slice(0, 7)}: ${p.v != null ? M(p.v, w.cur) : "no balances"}`)}"><i style="--h:${p.v != null ? Math.max(2, ((p.v - Math.min(...sv.map((x) => x.v))) / Math.max(1, Math.max(...sv.map((x) => x.v)) - Math.min(...sv.map((x) => x.v)))) * 100) : 0}%"${p.v == null ? ' class="gap"' : ""}></i><small>${esc(MO[Number(p.k.slice(5, 7)) - 1])}</small></span>`).join("")}</div><p class="hint small">Month-end net worth from accounts with recorded balances (calculated). Gaps are months with nothing recorded.</p>`, { ico: "trend" }) : ""}
    <div class="nw2-groups">${Object.entries(groups).map(([gname, rs]) => section(gname, `<ul class="nw2-l">${rs.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).map((r) => `<li><button type="button" class="nw2-r" data-act="hq-edit" data-kind="${r.k === "loan" ? "loan" : "account"}" data-id="${esc(r.id)}"><span><b>${esc(r.name)}</b><small>${esc([r.k === "loan" ? "from the loan's records (calculated)" : `as of ${shortDate(r.asOf)}`, r.ownership != null && r.ownership < 100 ? `your ${r.ownership}%` : "", r.estimated ? (r.valueSource ? `valued: ${r.valueSource}` : "estimated value") : "", r.stale ? "older than 45 days" : "", r.source === "connected" ? "synced" : r.source === "import" ? "imported" : ""].filter(Boolean).join(" · "))}</small></span><i class="${r.value < 0 ? "l" : "a"}" style="--w:${(Math.abs(r.value) / maxAbs) * 100}%"></i><b class="${r.value < 0 ? "neg" : ""}">${M(r.value, w.cur)}</b></button></li>`).join("")}</ul>`, { ico: gname === "Cash" ? "wallet" : gname === "Investments" ? "trend" : gname.startsWith("Property") ? "home" : gname === "Money lent" ? "handshake" : gname === "Credit cards" ? "card" : "bank" })).join("") || section("", empty({ ico: "scale", title: "Nothing to add up yet", text: "Accounts with balances, assets you own (at your share) and loans appear here." }))}</div>
    ${nw.missing.length ? section("Not counted", `<ul class="hq-list">${nw.missing.map((x) => `<li><span class="hq-row"><span class="rt"><b>${esc(x.name)}</b><span>${esc(x.why)}</span></span></span></li>`).join("")}</ul>`, { ico: "alert" }) : ""}
    <p class="hint small">A loan that already has its own account (a mortgage tracked as an account) counts once, through the account. Property and vehicles count at your ownership share, at the value and date you recorded.</p>`;
  },
};
R.acts["nw2-s"] = (el) => { setP("s", el.dataset.v === "personal" ? "" : el.dataset.v); return false; };
R.acts["nw2-lent"] = (el) => { setP("lent", el.checked ? "" : "0"); return false; };

/* ══ Tax records ════════════════════════════════════════════════════════ */
R.pages.tax = {
  title: "Tax records",
  render: (ctx) => {
    const w = wctx(ctx);
    const years = [...new Set([...w.docs.map((d) => d.taxYear).filter(Boolean).map(String), ...w.txns.filter((t) => (t.tags || []).some((g) => g.startsWith("tax"))).map((t) => t.date.slice(0, 4)), String(Number(w.today.slice(0, 4)) - 1), w.today.slice(0, 4)])].sort().reverse();
    const y = years.includes(ctx.params?.y) ? ctx.params.y : String(Number(w.today.slice(0, 4)) - (Number(w.today.slice(5, 7)) <= 4 ? 1 : 0));
    const ty = taxYear(y, { docs: w.docs, txns: w.txns, cur: w.cur });
    return `${header(ctx, { title: "Tax records", actions: `<button type="button" class="btn" data-act="tax-csv" data-y="${esc(y)}">${icon("upload")}<span>Export summary (CSV)</span></button><button type="button" class="btn primary" data-act="tax-doc" data-y="${esc(y)}">${icon("plus")}<span>Add a document</span></button>` })}
    <p class="hint">${icon("lock")} Organises statements, forms and the transactions you tag (any tag starting “tax”, like tax-donation or tax-medical). It doesn't decide what's deductible and doesn't prepare or file anything. Business bookkeeping stays in Specular HQ.</p>
    <div class="kx-seg sm" role="group" aria-label="Tax year">${years.map((x) => `<button type="button" class="kx-sgb${x === y ? " on" : ""}" aria-pressed="${x === y}" data-act="tax-y" data-v="${x}">${x}</button>`).join("")}</div>
    <div class="tw-kpis k4 tmo-k">${[["Documents", String(ty.docs.length), ""], ["Tagged transactions", String(ty.tagged.length), ty.business ? `${ty.business} business` : ""], ["Income received", M(ty.income, w.cur), `${plural(ty.incomeCount, "transaction")} marked income`], ["Tags used", String(Object.keys(ty.byTag).length), ""]].map(([l, v, s]) => `<div class="tw-kpi"><span>${esc(l)}</span><b>${v}</b>${s ? `<em>${esc(s)}</em>` : ""}</div>`).join("")}</div>
    <div class="tw-cols">
      ${section("Documents", ty.docs.length ? Object.entries(ty.byDocCat).map(([c, ds]) => `<h3 class="sub-h">${esc(c)}</h3><ul class="hq-list">${ds.map((d) => `<li><button type="button" class="hq-row" data-act="doc-edit" data-id="${esc(d.id)}"><span class="rt"><b>${icon("file")} ${esc(d.title)}</b><span>${esc([d.issuer, d.scope === "business" ? "business" : "", d.fileName ? "file encrypted" : "details only"].filter(Boolean).join(" · "))}</span></span></button></li>`).join("")}</ul>`).join("") : `<p class="hint small">Add W-2s, 1099s, brokerage and bank statements with tax year ${esc(y)}.</p>`, { ico: "file" })}
      ${section("By tag", Object.keys(ty.byTag).length ? `<ul class="hq-list">${Object.entries(ty.byTag).map(([g, v]) => `<li><a class="hq-row" href="#/transactions?q=${encodeURIComponent(g)}"><span class="rt"><b>${esc(g)}</b><span>${plural(ty.tagged.filter((t) => t.tags.includes(g)).length, "transaction")}</span></span><span class="rv">${money(v, w.cur)}</span></a></li>`).join("")}</ul>` : `<p class="hint small">Tag transactions with “tax-…” on the Transactions page to gather them here.</p>`, { ico: "tag" })}
    </div>`;
  },
};
R.acts["tax-y"] = (el) => { H.setRouteParams({ y: el.dataset.v }); return false; };
R.acts["tax-doc"] = (el) => { H.openPanel({ kind: "docedit", doc: { id: null, title: "", category: "tax", taxYear: Number(el.dataset.y) } }); return false; };
R.acts["tax-csv"] = (el) => {
  const w = wctx(H.ctx());
  const csv = taxCsv(taxYear(el.dataset.y, { docs: w.docs, txns: w.txns, cur: w.cur }));
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `tax-records-${el.dataset.y}.csv`; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  H.toast("Saved: a summary of tagged transactions and document names");
  return false;
};

/* ══ Reports & intelligence ═════════════════════════════════════════════ */
const ESSENTIAL = new Set(["Housing", "Utilities", "Groceries", "Transport", "Health", "Insurance", "Fees", "Education"]);
R.pages.reports = {
  title: "Reports",
  render: (ctx) => {
    const w = wctx(ctx);
    const obs = buildObs(w);
    const mo = { accounts: w.allAccounts, base: w.cur, fx: w.hq.wealth.fx };
    const flow = monthlyFlow(w.txns, w.today, 12, mo);
    const known = flow.filter((f) => f.n);
    const maxF = Math.max(1, ...flow.map((f) => Math.max(f.income, f.spending)));
    const m = /^\d{4}-\d{2}$/.test(ctx.params?.m || "") ? ctx.params.m : w.today.slice(0, 7);
    const cf = cashFlow(w.txns, `${m}-01`, monthEnd(`${m}-01`), mo);
    const cats = Object.entries(cf.byCat || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const ess = cats.filter(([k]) => ESSENTIAL.has(k)).reduce((a, [, v]) => a + v, 0), disc = cats.filter(([k]) => !ESSENTIAL.has(k)).reduce((a, [, v]) => a + v, 0);
    return `${header(ctx, { title: "Reports & intelligence" })}
    ${section("Worth knowing", obs.length ? `<ul class="wo-list big">${obs.map((o) => `<li class="${esc(o.kind)}"><a href="${esc(o.href)}"><b>${esc(o.title)}</b><small>Based on: ${esc(o.basis)}</small></a></li>`).join("")}</ul>` : `<p class="hint small">Nothing stands out in your records right now.</p>`, { ico: "spark" })}
    ${section("Income and spending, 12 months", known.length ? `<div class="rpt-flow" role="img" aria-label="Income and spending by month">${flow.map((f) => `<a href="#/reports?m=${f.m}" class="rpt-m${f.m === m ? " on" : ""}${f.n ? "" : " none"}" title="${esc(`${f.m}: in ${money(f.income, w.cur)}, out ${money(f.spending, w.cur)}${f.partial ? " (so far)" : ""}`)}"><span class="rpt-b"><i class="in" style="--h:${(f.income / maxF) * 100}%"></i><i class="out" style="--h:${(f.spending / maxF) * 100}%"></i></span><small>${esc(MO[Number(f.m.slice(5)) - 1])}</small></a>`).join("")}</div><div class="tm-leg"><span><i class="a"></i>Income</span><span><i class="oth"></i>Spending</span><span>Months with nothing recorded are blank, not zero. Transfers and card payments are left out.</span></div>` : `<p class="hint small">Import transactions to see months here.</p>`, { ico: "trend", action: `<a class="linkbtn" href="#/cashflow">Cash flow detail</a>` })}
    <div class="tw-cols">
      ${section(`Spending in ${MO[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`, cats.length ? `<ul class="tm-cats">${cats.map(([k, v]) => `<li><a class="tm-cat" href="#/transactions?m=${m}&cat=${encodeURIComponent(k)}"><span>${esc(k)}</span><i style="--w:${(v / cats[0][1]) * 100}%"></i><b>${M(v, w.cur)}</b></a></li>`).join("")}</ul>` : `<p class="hint small">No spending recorded that month.</p>`, { ico: "pie" })}
      ${section("Essential and discretionary", ess + disc ? `<div class="tm-stack" role="img" aria-label="Essential ${M(ess, w.cur)}, discretionary ${M(disc, w.cur)}"><i class="me" style="--w:${(ess / (ess + disc)) * 100}%"></i><i class="a" style="--w:${(disc / (ess + disc)) * 100}%"></i></div><div class="tm-leg"><span><i class="me"></i>Essential ${M(ess, w.cur)}</span><span><i class="a"></i>Discretionary ${M(disc, w.cur)}</span></div><p class="hint small">Essential = ${[...ESSENTIAL].join(", ")}. A rough split by category, yours to read.</p>` : `<p class="hint small">No spending recorded that month.</p>`, { ico: "scale" })}
    </div>`;
  },
};

R.counts.subnav = (ctx) => { const v = subsView(list(ctx.state, "bill"), { today: ctx.today }); return v.trials.filter((r) => r.trialIn != null && r.trialIn >= 0 && r.trialIn <= 7).length || ""; };
export { monthEndK };

/* ══ Investments: what you put in vs what the investments did ═══════════ */
if (R.pages.portfolio) {
  const base = R.pages.portfolio.render;
  R.pages.portfolio.render = (ctx) => {
    const w = wctx(ctx);
    const rows = contribVsGrowth(w.accounts, list(w.st, "trade"), w.today);
    const extra = rows.length ? section("What you put in vs what the investments did", `<ul class="cvg">${rows.map(({ a, r, from, to, flowsN }) => `<li><b>${esc(a.name)}</b>${r.missing ? `<span class="hint small">${esc(r.why)}: needs two recorded balances within the last year.</span>` : !flowsN ? `<span class="cvg-n"><span>Changed by <b class="${r.change < 0 ? "neg" : "pos"}">${money(r.change, w.cur, { sign: true })}</b></span></span><small>${esc(`${shortDate(from)} to ${shortDate(to)}. No deposits or withdrawals are recorded for this account, so the change can't be split into what you put in and what the investments did. Import the activity file to see the split.`)}</small>` : `<span class="cvg-bar" role="img" aria-label="${esc(`Change ${money(r.change, w.cur)}: contributions ${money(r.flows, w.cur)}, growth ${money(r.gain, w.cur)}`)}"><i class="c" style="--w:${Math.max(0, (Math.abs(r.flows) / Math.max(1, Math.abs(r.flows) + Math.abs(r.gain))) * 100)}%"></i><i class="g${r.gain < 0 ? " neg" : ""}" style="--w:${Math.max(0, (Math.abs(r.gain) / Math.max(1, Math.abs(r.flows) + Math.abs(r.gain))) * 100)}%"></i></span><span class="cvg-n"><span>You put in <b>${money(r.flows, w.cur, { sign: true })}</b></span><span>Investments ${r.gain >= 0 ? "gained" : "lost"} <b class="${r.gain < 0 ? "neg" : "pos"}">${money(Math.abs(r.gain), w.cur)}</b></span>${r.returnPct != null ? `<span>${r.returnPct}% <em>(Modified Dietz, calculated)</em></span>` : ""}</span><small>${esc(`${shortDate(from)} to ${shortDate(to)}: from your recorded balances and ${flowsN} recorded ${flowsN === 1 ? "deposit or withdrawal" : "deposits and withdrawals"}. Reinvested dividends count as growth. Prices aren't looked up.`)}</small>`}</li>`).join("")}</ul>`, { ico: "trend" }) : "";
    return base(ctx) + extra;
  };
}
if (R.pages.savings) {
  const base = R.pages.savings.render;
  R.pages.savings.render = (ctx) => {
    const w = wctx(ctx);
    const goals = w.goals.filter((g) => g.status !== "done").map((g) => ({ ...g, accountId: g.accountId || g.accountIds?.[0] }));
    const ov = goalOverlap(goals, w.allAccounts, (a) => (a ? balanceOn(a, w.today)?.amount ?? null : null), w.cur);
    const rows = Object.entries(ov);
    const extra = rows.length ? section("Same money, several goals", `<ul class="hq-list">${rows.map(([id, x]) => `<li><span class="hq-row"><span class="rt"><b>${esc(w.allAccounts.find((a) => a.id === id)?.name || "An account")}</b><span>${esc(x.goals.map((gid) => w.goals.find((g) => g.id === gid)?.name).filter(Boolean).join(", "))} · ${money(x.allocated, w.cur)} claimed${x.balance != null ? ` of ${money(x.balance, w.cur)}` : ""}</span></span>${x.over ? `<span class="hq-chip warn">More than the balance</span>` : `<span class="hq-chip">Shared account</span>`}</span></li>`).join("")}</ul><p class="hint small">These goals count the same account. Set how much each one claims (“allocated”) so the same dollars aren't counted twice.</p>`, { ico: "alert" }) : "";
    return base(ctx) + extra;
  };
}

/* ── Sprint 08: savings goals show their milestones (wealth2.milestoneTrack) ── */
R.milestoneBar = (g, current, today, c) => {
  const t = milestoneTrack(g, current, today);
  if (!t.marks.length) return "";
  const p = current == null ? 0 : Math.max(0, Math.min(1, current / g.target));
  return `<div class="ms-track" role="img" aria-label="${esc(`${Math.round(p * 100)}% of the target${t.next ? `; next: ${t.next.title}` : "; reached"}`)}">
      <div class="ms-bar"><i data-fill style="width:${(p * 100).toFixed(1)}%"></i>${t.marks.map((m) => `<span class="ms-m${m.reached ? " on" : ""}${m.frac >= 1 ? " end" : ""}" style="left:${(m.frac * 100).toFixed(2)}%" title="${esc(`${m.title} · ${money(m.at, c)}`)}"></span>`).join("")}</div>
      <div class="ms-l">${t.marks.filter((m) => m.own || m.frac >= 1).map((m) => `<span class="${m.reached ? "on" : ""}" style="left:${(m.frac * 100).toFixed(2)}%">${esc(m.title)}</span>`).join("")}</div>
    </div>
    <p class="ms-next">${t.next ? `Next: <b>${esc(t.next.title)}</b>${t.next.left != null ? ` · ${money(t.next.left, c)} to go` : ""}` : `<b>Reached</b>`}${t.pace ? ` · about ${money(t.pace, c)} a month lately${t.eta ? `, reaching the target around ${esc(shortDate(t.eta))} ${t.eta.slice(0, 4)}` : ""} (calculated)` : ""}</p>`;
};

/* ── Sprint 08: Planning gets a live what-if for your savings goals ── */
if (R.pages.scenarios) {
  const baseSc = R.pages.scenarios.render;
  R.pages.scenarios.render = (ctx) => {
    const html = baseSc(ctx);
    const goals = list(ctx.state, "fgoal").filter((g) => g.status === "active" && g.kind !== "debt" && g.target > 0);
    if (!goals.length) return html;
    const card = section("What would an extra amount a month do?", `<form class="sc-wi" data-form="sc-wi">
        ${slider({ name: "extra", value: 250, min: 0, max: 2000, step: 25, unit: hqOf(ctx.state).wealth.currency, label: "Put aside an extra, each month", marks: [[0, "0"], [500, "500"], [1000, "1,000"], [2000, "2,000"]] })}
        ${preview("sc-goals")}
      </form><p class="hint small">Hypothetical: each goal on its own, at what you plan a month (or your recent pace) plus the extra. Calculated from your records; not a forecast, and nothing is moved.</p>`, { ico: "piggy" });
    return html.replace(/(<\/header>)/, `$1${card}`);
  };
}
/* Enter in the amount box does nothing: the what-if only previews. */
R.forms["sc-wi"] = () => {};
previews["sc-goals"] = (form) => {
  const st = H.state(), k = H.ctx().today, c = hqOf(st).wealth.currency;
  const extra = Math.max(0, Number(form.elements.extra?.value) || 0);
  const accts = list(st, "account");
  const rows = list(st, "fgoal").filter((g) => g.status === "active" && g.kind !== "debt" && g.target > 0).map((g) => {
    const p = wealthGoalProgress(g, accts, k), cur = p.current ?? 0;
    const t = milestoneTrack(g, p.current, k), base = Number(g.monthly) || t.pace || 0;
    const now = goalEta(cur, g.target, base, k), more = goalEta(cur, g.target, base + extra, k);
    const when = (e) => (e.done ? "reached" : e.date ? new Date(`${e.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "no pace yet");
    const saved = now.months != null && more.months != null ? now.months - more.months : null;
    const same = !extra || when(now) === when(more);
    const tail = now.done ? "" : same ? (extra ? " · same month at this amount" : "") : saved > 0 ? ` · ${plural(saved, "month")} sooner` : "";
    return `<li><b>${esc(g.name)}</b><span>${money(cur, c)} of ${money(g.target, c)}</span><em>${esc(when(now))}${same ? "" : ` → <strong>${esc(when(more))}</strong>`}${tail}</em></li>`;
  });
  return `<ul class="sc-wi-l">${rows.join("")}</ul>`;
};

/* ══ Overview widgets (Sprint 07, milestone 31): each says what it's based on; missing is never shown as zero ══ */
const wEmpty = (ico, text, href = "", label = "") => `<p class="w-empty">${icon(ico)}<span>${esc(text)}${href ? ` <a class="linkbtn" href="${href}">${esc(label)}</a>` : ""}</span></p>`;
const wSrc = (t) => `<p class="w-src">${esc(t)}</p>`;
R.widgets.subscriptions = {
  label: "Subscriptions", dept: "wealth", ico: "repeat", sizes: [1, 2],
  render: (ctx, w) => {
    const x = wctx(ctx);
    const sv = subsView(x.bills, { txns: x.txns, today: x.today, cur: x.cur, rates: x.rates });
    if (!sv.rows.length) return wframe("subscriptions", w, { label: "Subscriptions", ico: "repeat", href: "#/subscriptions", body: wEmpty("repeat", "No subscriptions tracked yet.", "#/subscriptions", "Add one") });
    const trial = sv.trials.find((r) => r.trialIn != null && r.trialIn >= 0 && r.trialIn <= 14);
    const next = sv.upcoming.slice(0, w >= 2 ? 3 : 1);
    const body = `<div class="ws">
      <p class="ws-big"><b>${M(sv.monthly, x.cur)}</b><span>a month · ${M(sv.yearly, x.cur)} a year</span></p>
      ${trial ? `<a class="ws-alert" href="#/subscriptions">${icon("hourglass")}<span><b>${esc(trial.b.name)}</b> trial ends ${esc(relDays(trial.b.trialEnds, x.today))}</span></a>` : ""}
      ${next.length ? `<ul class="ws-list">${next.map((r) => `<li><span>${esc(r.b.name)}</span><em>${esc(relDays(r.next, x.today))}</em><b>${r.b.amount != null ? M(r.b.amount, r.b.currency || x.cur, { cents: true }) : "—"}</b></li>`).join("")}</ul>` : ""}
      ${wSrc(`${plural(sv.live.length, "active subscription")}${sv.missingRate ? ` · ${sv.missingRate} in another currency not counted (no rate)` : ""}${sv.live.some((r) => r.estimated) ? " · monthly equivalents are calculated" : ""}`)}
    </div>`;
    return wframe("subscriptions", w, { label: "Subscriptions", ico: "repeat", href: "#/subscriptions", body });
  },
};
R.widgets.networth = {
  label: "Net worth", dept: "wealth", ico: "trend", sizes: [1, 2],
  render: (ctx, w) => {
    const x = wctx(ctx);
    const nw = netWorth2({ accounts: x.allAccounts, loans: x.loans, balanceOf: balanceOn, today: x.today, cur: x.cur, rates: x.rates, scope: "personal" });
    if (!nw.rows.length) return wframe("networth", w, { label: "Net worth", ico: "trend", href: "#/networth", body: wEmpty("trend", "Record an account balance to see this.", "#/accounts", "Accounts") });
    const before = netWorth2({ accounts: x.allAccounts, loans: x.loans, balanceOf: balanceOn, today: addDays(x.today, -30), cur: x.cur, rates: x.rates, scope: "personal" });
    const change = before.rows.length ? Math.round((nw.total - before.total) * 100) / 100 : null;
    const tot = Math.max(1, nw.assets + nw.liabilities);
    const body = `<div class="ws">
      <p class="ws-big"><b>${M(nw.total, x.cur)}</b><span>${change != null ? `<span class="${change >= 0 ? "pos" : "neg"}">${M(change, x.cur, { sign: true })}</span> in 30 days` : "no balance from 30 days ago to compare"}</span></p>
      <span class="ws-bar" role="img" aria-label="${esc(`Assets ${M(nw.assets, x.cur)}, liabilities ${M(nw.liabilities, x.cur)}`)}"><i class="a" style="--w:${(nw.assets / tot) * 100}%"></i><i class="l" style="--w:${(nw.liabilities / tot) * 100}%"></i></span>
      ${w >= 2 ? `<p class="ws-kv"><span>Assets <b>${M(nw.assets, x.cur)}</b></span><span>Liabilities <b>${M(nw.liabilities, x.cur)}</b></span></p>` : ""}
      ${wSrc(`Calculated from recorded balances${nw.estimated.length ? ", some estimated values" : ""}${nw.stale.length ? ` · ${plural(nw.stale.length, "balance")} over 45 days old` : ""}${nw.missing.length ? ` · ${plural(nw.missing.length, "account")} with no balance left out` : ""}`)}
    </div>`;
    return wframe("networth", w, { label: "Net worth", ico: "trend", href: "#/networth", body });
  },
};
R.widgets.owed = {
  label: "Shared & owed", dept: "wealth", ico: "handshake", sizes: [1, 2],
  render: (ctx, w) => {
    const x = wctx(ctx);
    const pb = peopleBalances({ expenses: x.expenses, peers: x.peers, loans: x.loans, reservations: x.reservations, cur: x.cur, rates: x.rates, today: x.today }).people;
    const rows = Object.entries(pb).map(([id, p]) => ({ id, name: nameOf(x, id), net: (p.owesMe + p.loanOwesMe) - (p.iOwe + p.loanIOwe), p })).filter((r) => Math.abs(r.net) >= 0.01).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
    if (!rows.length) return wframe("owed", w, { label: "Shared & owed", ico: "handshake", href: "#/shared", body: wEmpty("check", "All square with everyone you've shared costs with.") });
    const owed = rows.filter((r) => r.net > 0).reduce((a, r) => a + r.net, 0), owe = rows.filter((r) => r.net < 0).reduce((a, r) => a - r.net, 0);
    const body = `<div class="ws">
      <p class="ws-big"><b>${M(owed, x.cur)}</b><span>owed to you${owe ? ` · you owe ${M(owe, x.cur)}` : ""}</span></p>
      <ul class="ws-list">${rows.slice(0, w >= 2 ? 4 : 2).map((r) => `<li><a href="#/shared?p=${encodeURIComponent(r.id)}">${esc(r.name)}</a><em>${r.net > 0 ? "owes you" : "you owe"}</em><b class="${r.net > 0 ? "pos" : ""}">${M(Math.abs(r.net), x.cur)}</b></li>`).join("")}</ul>
      ${wSrc("From shared trip costs, expenses, repayments and loans you've recorded (calculated)")}
    </div>`;
    return wframe("owed", w, { label: "Shared & owed", ico: "handshake", href: "#/shared", body });
  },
};
R.widgets.loans = {
  label: "Loans", dept: "wealth", ico: "bank", sizes: [1, 2],
  render: (ctx, w) => {
    const x = wctx(ctx);
    const live = x.loans.filter((l) => l.status === "active").map((l) => ({ l, v: loanView(l, x.today) }));
    if (!live.length) return wframe("loans", w, { label: "Loans", ico: "bank", href: "#/loans", body: wEmpty("bank", "No loans tracked.", "#/loans", "Add one") });
    const next = live.filter((r) => r.v.next).sort((a, b) => a.v.next.localeCompare(b.v.next));
    const body = `<div class="ws"><ul class="ws-list">${live.slice(0, w >= 2 ? 4 : 2).map((r) => `<li><a href="#/loans?id=${encodeURIComponent(r.l.id)}">${esc(r.l.name)}</a><em>${r.l.dir === "lent" ? "owed to you" : "you owe"}${r.v.late?.length ? " · late" : ""}</em><b>${r.v.balance != null ? M(r.v.balance, r.l.currency || x.cur) : "—"}</b></li>`).join("")}</ul>
      ${next[0] ? `<p class="w-line">${icon("calendar")} Next: ${esc(next[0].l.name)} ${esc(relDays(next[0].v.next, x.today))}${next[0].l.payment ? ` · ${M(next[0].l.payment, next[0].l.currency || x.cur)}` : ""}</p>` : ""}
      ${wSrc("Balances from the terms and payments you've recorded (calculated)")}</div>`;
    return wframe("loans", w, { label: "Loans", ico: "bank", href: "#/loans", body });
  },
};
R.widgets.moneyalerts = {
  label: "Money: worth knowing", dept: "wealth", ico: "spark", sizes: [2, 4],
  render: (ctx, w) => {
    const all = buildObs(wctx(ctx));
    const obs = all.filter((o) => !R.shownNeeds?.has(String(o.title).toLowerCase())); // "Needs you" above already shows these
    if (!obs.length && all.length) return wframe("moneyalerts", w, { label: "Money: worth knowing", ico: "spark", href: "#/reports", body: wEmpty("check", `${plural(all.length, "thing")} worth knowing ${all.length === 1 ? "is" : "are"} in Needs you above.`) });
    if (!obs.length) return wframe("moneyalerts", w, { label: "Money: worth knowing", ico: "spark", href: "#/reports", body: wEmpty("check", "Nothing stands out in what's recorded.") });
    return wframe("moneyalerts", w, { label: "Money: worth knowing", ico: "spark", href: "#/reports", body: `<ul class="wo-list">${obs.slice(0, w >= 4 ? 6 : 3).map((o) => `<li><a href="${esc(o.href)}"><b>${esc(o.title)}</b><small>${esc(o.basis)}</small></a></li>`).join("")}</ul>` });
  },
};
function wframe(id, w, o) { return frame(id, w, o); }

/* ══ Reconcile (milestone 26): what needs a look; links only when you press Link ══ */
function reconOf(ctx) { return cachedBy("recon", stateDeps(ctx), () => reconOfRaw(ctx)); } // Sprint 10: the nav badge asks on every draw
function reconOfRaw(ctx) {
  const x = wctx(ctx);
  const pb = peopleBalances({ expenses: x.expenses, peers: x.peers, loans: x.loans, reservations: x.reservations, cur: x.cur, rates: x.rates, today: x.today }).people;
  return { x, r: reconcile({ accounts: x.accounts, txns: x.txns, purchases: list(x.st, "purchase"), peers: x.peers, docs: x.docs, people: pb, names: Object.fromEntries(x.people.map((p) => [p.id, p.name])), today: x.today, balanceOf: balanceOn, cur: x.cur, dupIds: duplicateIds(x.txns), bills: x.bills,
    fmt: { money: (n) => M(Number(n), x.cur, { cents: Number(n) % 1 !== 0 }), date: (d) => shortDate(d) } }) };
}
const RC_ICO = { uncat: "tag", dups: "copy", history: "history", balances: "scale", owed: "handshake", refunds: "undo", unmatched: "link", receipts: "receipt" };
R.pages.reconcile = {
  title: "Reconcile",
  render: (ctx) => {
    const { x, r } = reconOf(ctx);
    const fmtSub = (s) => esc(s);
    const body = r.groups.length ? r.groups.map((g) => section(`${g.title} · ${g.items.length}`, `<p class="hint small">${esc(g.why)}</p><ul class="rc-list">${g.items.map((i) => `<li><a href="${esc(i.href)}"><b>${esc(i.text)}</b><small>${fmtSub(i.sub)}</small></a>${i.suggest ? `<button type="button" class="btn sm" data-act="rc-link" data-p="${esc(i.id)}" data-t="${esc(i.suggest.txnId)}" title="${esc(i.suggest.why.join(", "))}">${icon("link")}<span>Link to ${esc(byId(x.st, "txn", i.suggest.txnId)?.merchant || "transaction")}</span></button>` : ""}</li>`).join("")}</ul>`, { ico: RC_ICO[g.id] || "check", id: `rc-${g.id}` })).join("")
      : section("", empty({ ico: "check", title: "Nothing to reconcile", text: "Categories, balances, links and receipts all line up with what's recorded." }));
    return `${header(ctx, { title: "Reconcile", sub: "Loose ends in your money records, each with why it's listed. Nothing here changes on its own: you fix what you want, and links are made only when you press Link." })}
      <div class="rc-sum">${r.groups.map((g) => `<button type="button" class="rc-chip" data-act="rc-go" data-g="${g.id}">${icon(RC_ICO[g.id] || "check")}<b>${g.items.length}</b><span>${esc(g.title)}</span></button>`).join("")}</div>
      ${body}`;
  },
};
R.acts["rc-go"] = (el) => { document.getElementById(`rc-${el.dataset.g}`)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); return false; };
R.counts.recon = (ctx) => { try { return reconOf(ctx).r.total || 0; } catch { return 0; } };
R.acts["rc-link"] = (el) => {
  const st = H.state();
  const p = byId(st, "purchase", el.dataset.p), t = byId(st, "txn", el.dataset.t);
  if (!p || !t) return false;
  const before = { p: { ...p }, t: { ...t } };
  saveRecord("purchase", { ...p, txnId: t.id }, { silent: true });
  saveRecord("txn", { ...t, purchaseId: p.id }, { silent: true });
  H.toast(`Linked ${p.item} to ${t.merchant || "the transaction"}`, { label: "Undo", run: () => { saveRecord("purchase", before.p, { silent: true }); saveRecord("txn", before.t, { silent: true }); } });
  return false;
};
