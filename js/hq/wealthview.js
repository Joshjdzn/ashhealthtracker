/* ──────────────────────────────────────────────────────────────────────────
   Wealth → Dashboard, Accounts, Transactions (with CSV import), Budget &
   bills, Savings goals, Scenarios.

   Only recorded facts count: balances you entered or imported on a date,
   transactions you recorded. Net worth and cash flow are calculated from
   them and labelled as such; a missing balance stays missing. Transfers and
   card payments never count as spending. No bank passwords are asked for,
   no connection is pretended, and nothing here moves money.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, chip, bar, money, plural, relDays, shortDate, dateText, WD, MO, MO_LONG } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord, deleteRecord, isDemo } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { balanceOn, netWorth, netWorthSeries, cashFlow, flowOf, monthStart, monthEnd, prevMonth, budgetFor, budgetView, billsSoon, monthlyCommitments, goalProgress, projectPlan, LIABILITY, LIQUID_TYPES, txnHash, STALE_DAYS } from "./wealth.js";
import { parseCSV, guessMapping, guessDateOrder, toTxns, markDuplicates } from "./csv.js";
import { recognise, readInvestmentFile, cashMapping, fileShape } from "./institutions.js";
import { openInvestmentImport } from "./portfolioview.js";
import { categorize, matchTransfers, likelyRefund, merchantKey, merchantName, reconcile, detectRecurring, monthlyFlow, freshness, coverage } from "./wealthintel.js";
import { connectionsCache, loadConnections } from "./connectionsview.js";
import { addDays, daysBetween, isKey, nextAfter, ruleText } from "./recur.js";
import { saveHQ } from "./overview.js";
import { seriesChart, rangeTabs } from "./chart.js";
import { tip } from "../charts.js";

const cur = (ctx) => hqOf(ctx.state).wealth.currency;
const M = (v, c, o) => money(v, c, { cents: false, ...o });
const monthLabel = (k) => `${MO_LONG[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
const isMonth = (m) => /^\d{4}-\d{2}$/.test(m || "");
const GROUPS = [["Cash", ["checking", "savings", "cash"]], ["Investments", ["investment", "retirement"]], ["Credit & loans", ["credit", "loan"]], ["Other", ["asset", "liability"]]];

/** Net worth by month on the shared chart: assets and liabilities can be
 *  compared against it; months before any balance was recorded are gaps. */
function nwChart(points, c, span, params) {
  const show = (params.nwv || "").split(",");
  const keys = points.map((p) => p.k.slice(0, 7));
  const series = [{ name: "Net worth", values: points.map((p) => p.v), color: "var(--a-wealth)", note: "calculated" }];
  if (show.includes("al")) {
    series.push({ name: "Assets", values: points.map((p) => p.assets), color: "var(--ok)", dashed: true });
    series.push({ name: "Liabilities", values: points.map((p) => (p.liabilities == null ? null : -Math.abs(p.liabilities))), color: "var(--bad)", dashed: true });
  }
  const known = points.filter((p) => p.v != null);
  const label = known.length
    ? `Net worth by month-end over ${span} months: from ${M(known[0].v, c)} in ${monthLabel(known[0].k.slice(0, 7))} to ${M(known.at(-1).v, c)} now${known.length < points.length ? `; ${points.length - known.length} months have no balances` : ""}.`
    : "No balances recorded in this period.";
  return `<div class="nw-tools">${rangeTabs("nw-range", [[6, "6M"], [12, "12M"], [24, "24M"]], span)}<button type="button" class="srcchip${show.includes("al") ? " on" : ""}" data-act="nw-compare" aria-pressed="${show.includes("al")}">Assets &amp; liabilities</button></div>
    ${seriesChart({ keys, series, fmt: (v) => M(v, c), fmtAxis: (v) => M(v, c, { compact: true }), short: (m) => `${MO[Number(m.slice(5, 7)) - 1]}${span > 12 || m.endsWith("-01") ? ` ’${m.slice(2, 4)}` : ""}`, long: (m) => monthLabel(m), label, href: (m) => `#/transactions?m=${m}`, h: 130, empty: "The trend appears once balances are recorded." })}`;
}
R.acts["nw-range"] = (el) => { H.setRouteParams({ ...H.ctx().params, nw: el.dataset.v === "12" ? null : el.dataset.v }); return false; };
R.acts["nw-compare"] = () => { const p = H.ctx().params || {}; H.setRouteParams({ ...p, nwv: p.nwv ? null : "al" }); return false; };

/* ── Dashboard ─────────────────────────────────────────────────────────── */

R.pages.wealth = {
  title: "Wealth",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, c = cur(ctx);
    const accts = scopedAccounts(st), txs = scopedTxns(st);
    const nw = netWorth(accts, k, c, hq.wealth.fx);
    const span = [6, 24].includes(Number(ctx.params?.nw)) ? Number(ctx.params.nw) : 12;
    const series = netWorthSeries(accts, k, span, c, hq.wealth.fx);
    const mo = moneyOpts(st);
    const flow = cashFlow(txs, monthStart(k), k, mo);
    const last = cashFlow(txs, prevMonth(k), monthEnd(prevMonth(k)), mo);
    const bv = budgetView(hq.wealth.budgets, txs, k, mo);
    const bills = billsSoon(list(st, "bill"), k, 14);
    const goals = list(st, "fgoal").filter((g) => g.status === "active");
    const stale = accts.filter((a) => !a.exclude && (!balanceOn(a, k) || daysBetween(balanceOn(a, k).date, k) > 45));
    const biz = list(st, "bizmetric").sort((a, b) => b.period.localeCompare(a.period));
    return `${header(ctx, { title: "Wealth", sub: `${icon("lock")} From balances and transactions you record or import. Left out of the off-site backup link unless you allow it.`, actions: `<button type="button" class="btn" data-act="csv-open">${icon("upload")}<span>Import CSV</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="txn" data-preset='${esc(JSON.stringify({ kind: "expense", date: k }))}'>${icon("plus")}<span>Transaction</span></button>` })}
    ${R.wealthTiles ? R.wealthTiles(ctx) : ""}
    ${accts.length ? `<section class="card nw">
      <div class="nw-l">
        <span class="hs-l">Net worth <em class="calc">calculated</em></span>
        <b class="nw-v">${nw.asOf ? M(nw.total, c) : "—"}</b>
        <span class="hs-s">${nw.asOf ? `from balances recorded ${nw.oldest && nw.oldest !== nw.asOf ? `${shortDate(nw.oldest)} to ${shortDate(nw.asOf)}` : `up to ${shortDate(nw.asOf)}`}` : "no balances recorded yet"}${nw.missing.length ? ` · incomplete: ${plural(nw.missing.length, "account")} left out (${[nw.missing.length - nw.noRate.length ? "no balance" : "", nw.noRate.length ? `no ${[...new Set(nw.noRate.map((x) => x.currency))].join("/")} exchange rate` : ""].filter(Boolean).join(", ")})` : ""}${nw.stale.length ? ` · ${plural(nw.stale.length, "balance")} older than ${STALE_DAYS} days` : ""}${nw.converted.length ? ` · ${plural(nw.converted.length, "account")} converted at rates you entered` : ""}</span>
        <div class="nw-split"><div><span>Assets</span><b>${M(nw.assets, c)}</b></div><div><span>Liabilities</span><b>${M(nw.liabilities, c)}</b></div><div><span>Liquid</span><b>${M(nw.liquid, c)}</b></div></div>
      </div>
      <div class="nw-r">${nwChart(series, c, span, ctx.params || {})}</div>
    </section>
    ${bizLine(ctx)}
    ${trendsCard(ctx, txs, accts, nw)}` : `<section class="card">${empty({ ico: "wallet", title: "Start with your accounts", text: "Add your accounts and today's balances by hand: checking, savings, cards, investments, loans. Ash HQ never asks for bank passwords. Transactions can come from a CSV your bank exports.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="account">${icon("plus")}<span>Add an account</span></button>` })}</section>`}
    <div class="hq-cols">
      <div class="col">
        ${section(`This month`, flow.n ? `<div class="hq-stats">
            <div class="hq-stat"><span class="hs-l">Income</span><b class="hs-v">${M(flow.income, c)}</b><span class="hs-s">${last.n ? `${M(last.income, c)} last month` : ""}</span></div>
            <div class="hq-stat"><span class="hs-l">Spending</span><b class="hs-v">${M(flow.spending, c)}</b><span class="hs-s">${flow.exceptional ? `${M(flow.exceptional, c)} of it one-off` : last.n ? `${M(last.spending, c)} last month` : ""}</span></div>
            <div class="hq-stat"><span class="hs-l">Net</span><b class="hs-v ${flow.net < 0 ? "neg" : ""}">${M(flow.net, c, { sign: true })}</b><span class="hs-s">calculated, to ${shortDate(k)}</span></div>
          </div>
          ${bv.rows.length ? `<ul class="bud mini">${bv.rows.slice(0, 5).map((r) => budRow(r, c)).join("")}</ul>` : ""}
          <p class="hint small">${plural(flow.transfers, "transfer or card payment", "transfers and card payments")} left out of spending, so nothing counts twice.${fxNote(flow, c)}</p>`
          : empty({ ico: "receipt", title: "No transactions this month", text: "Import a CSV from your bank or card, or add transactions by hand." }), { ico: "receipt", action: `<a class="linkbtn" href="#/transactions">Transactions</a>` })}
        ${section("Bills in the next two weeks", bills.length ? `<ul class="hq-list">${bills.map((x) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="bill" data-id="${esc(x.b.id)}"><span class="rt"><b>${esc(x.b.name)}</b><span>${x.inDays === 0 ? "Today" : relDays(x.due, k)}${x.b.autopay ? " · autopay" : ""}</span></span><span class="rv">${x.b.amount ? M(x.b.amount, c) : "—"}</span></button></li>`).join("")}</ul><p class="hint small">About ${M(monthlyCommitments(list(st, "bill")), c)} a month in recurring bills (calculated).</p>` : `<p class="hint">Nothing due in the next 14 days.</p>`, { ico: "calendar", action: `<a class="linkbtn" href="#/budget">Budget & bills</a>` })}
      </div>
      <div class="col">
        ${R.wealthObs ? R.wealthObs(ctx) : ""}
        ${goals.length ? section("Savings goals", `<ul class="gp-list">${goals.map((g) => { const p = goalProgress(g, accts, k); return `<li class="gp"><a href="#/savings"><b>${esc(g.name)}</b><span>${goalLine(p, g, c)}</span></a>${bar(p.frac, g.name)}</li>`; }).join("")}</ul>`, { ico: "piggy", action: `<a class="linkbtn" href="#/savings">Savings</a>` }) : ""}
        ${stale.length && accts.length ? section("Balances to update", `<ul class="hq-list">${stale.slice(0, 6).map((a) => { const b = balanceOn(a, k); return `<li><a class="hq-row" href="#/accounts"><span class="rt"><b>${esc(a.name)}</b><span>${b ? `last recorded ${relDays(b.date, k)}` : "no balance recorded"}</span></span></a></li>`; }).join("")}</ul><p class="hint small">Net worth only uses the balances you've recorded. Older ones are still used, as of their date.</p>`, { ico: "history" }) : ""}
        ${section("Business (Specular)", biz.length ? `<ul class="hq-list">${biz.slice(0, 5).map((b) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="bizmetric" data-id="${esc(b.id)}"><span class="rt"><b>${esc(b.label || b.metric)}</b><span>${monthLabel(b.period)}${b.source ? ` · ${esc(b.source)}` : ""} · recorded</span></span><span class="rv">${b.metric === "hours" || b.metric === "reclaimed" ? `${b.value}h` : b.value != null ? M(b.value, c) : ""}</span></button></li>`).join("")}</ul>` : `<p class="hint">A few headline numbers from the business, entered by hand. The business platform stays separate.</p>`, { ico: "trend", action: `<button type="button" class="linkbtn" data-act="hq-new" data-kind="bizmetric" data-preset='${esc(JSON.stringify({ period: monthStart(k), metric: "revenue" }))}'>Add</button>` })}
      </div>
    </div>`;
  },
};

/** Money settings every flow calculation needs: account currencies, your base currency and the rates you entered. */
const moneyOpts = (st) => ({ accounts: list(st, "account"), base: hqOf(st).wealth.currency, fx: hqOf(st).wealth.fx });
/** What happened to other currencies in a total: converted (with your rates) or left out (no rate). Never silent. */
function fxNote(flow, c) {
  const left = [...new Set(flow.unconverted.map((x) => x.currency))];
  return `${flow.converted ? ` ${plural(flow.converted, "transaction")} in other currencies converted to ${esc(c)} at rates you entered.` : ""}${left.length ? ` ${plural(flow.unconverted.length, "transaction")} in ${esc(left.join(", "))} left out: add an exchange rate under Accounts to include them.` : ""}`;
}
/** A goal's progress in words: debt goals count down (paid of the amount to pay off), savings goals count up. */
function goalLine(p, g, c) {
  if (p.debt) return p.owed == null ? "no balance or payments recorded" : `${M(p.paid, c)} paid of ${M(g.target, c)} · ${M(p.owed, c)} left`;
  return p.current == null ? "no progress recorded" : `${M(p.current, c)} of ${M(g.target, c)}`;
}

function budRow(r, c) {
  const over = r.spent > r.budget;
  return `<li class="${over ? "over" : ""}"><span class="bud-n">${esc(r.cat)}</span>${bar(r.budget ? r.spent / r.budget : null, `${r.cat}: ${Math.round((r.spent / (r.budget || 1)) * 100)}% of budget`)}<span class="bud-v">${M(r.spent, c)}<em>of ${M(r.budget, c)}</em></span></li>`;
}

/* ── Accounts ──────────────────────────────────────────────────────────── */

R.pages.accounts = {
  title: "Accounts",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, c = cur(ctx), hq = hqOf(st);
    const accts = list(st, "account");
    const nw = netWorth(accts, k, c, hq.wealth.fx);
    const txAll = list(st, "txn");
    const rec = (a) => reconcile(a, txAll).at(-1) || null;
    const row = (a) => {
      const b = balanceOn(a, k);
      const v = b ? (LIABILITY.has(a.type) ? -Math.abs(b.amount) : b.amount) : null;
      const age = b ? daysBetween(b.date, k) : null;
      const hist = [...(a.balances || [])].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 4);
      return `<li class="acct">
        <button type="button" class="acct-h linkish" data-act="hq-edit" data-kind="account" data-id="${esc(a.id)}"><b>${esc(a.name)}</b><span>${[a.scope === "business" ? "Business" : "", a.institution, a.last4 ? `…${a.last4}` : "", a.currency && a.currency !== c ? a.currency : "", String(a.extId || "").startsWith("sf:") ? "synced" : "", a.exclude ? "left out of net worth" : ""].filter(Boolean).map(esc).join(" · ")}</span></button>
        <span class="acct-v"><b class="${v != null && v < 0 ? "neg" : ""}">${v == null ? "—" : money(v, a.currency || c)}</b><em class="${age > 45 ? "late" : ""}">${b ? `recorded ${age === 0 ? "today" : relDays(b.date, k)}` : "no balance yet"}</em></span>
        <form class="acct-upd" data-form="bal-add" data-id="${esc(a.id)}"><span class="inp"><input type="date" name="date" value="${k}" max="${k}" aria-label="Balance date"></span><span class="inp"><input type="text" inputmode="decimal" name="amount" placeholder="Balance" aria-label="Balance on that date"></span><button type="submit" class="btn sm">Record</button></form>
        ${hist.length > 1 ? `<span class="acct-hist">${hist.map((h) => `${shortDate(h.date)} ${money(h.amount, a.currency || c, { cents: false })}`).join(" · ")}</span>` : ""}
        ${recLine(a, rec(a), a.currency || c)}
      </li>`;
    };
    const gaps = coverage(accts, txAll, list(st, "holding"), k);
    const sf = (connectionsCache.data?.connections || []).filter((x) => x.provider === "simplefin" || x.provider === "synthfin");
    if (!connectionsCache.data) loadConnections();
    return `${header(ctx, { title: "Accounts", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="account">${icon("plus")}<span>Add an account</span></button>` })}
    ${gaps.length ? `<section class="card acct-gaps"><div class="cardhead"><h2 data-ico="list">What's missing</h2><span class="hs-s">${plural(gaps.length, "account")}</span></div>
      <p class="hint small">Gaps to fill, not amounts: totals and trends leave out what isn't recorded rather than counting it as zero.</p>
      <ul class="gap-list">${gaps.slice(0, 8).map((g) => `<li><button type="button" class="linkish" data-act="hq-edit" data-kind="account" data-id="${esc(g.a.id)}"><b>${esc(g.a.name)}</b></button><span>${g.issues.map((i) => esc(i.text)).join(" · ")}</span></li>`).join("")}</ul>
      <div class="acct-gap-acts"><button type="button" class="btn sm" data-act="csv-open">${icon("upload")}<span>Import a file</span></button><a class="btn sm ghost" href="#/portfolio">Holdings</a></div></section>` : ""}
    ${accts.length ? GROUPS.map(([g, types]) => { const as = accts.filter((a) => types.includes(a.type)); if (!as.length) return ""; const gt = netWorth(as, k, c, hq.wealth.fx); return `<section class="card acct-g"><div class="cardhead"><h2 data-ico="wallet">${g}</h2><span class="hs-s">${gt.counted ? M(gt.total, c) : "—"}${gt.missing.length ? ` <em class="calc" title="${esc(`${plural(gt.missing.length, "account")} without a balance or an exchange rate aren't in this total`)}">incomplete</em>` : ""}</span></div><ul class="accts">${as.map(row).join("")}</ul></section>`; }).join("")
      : `<section class="card">${empty({ ico: "wallet", title: "No accounts yet", text: "Add each account with today's balance. Update balances whenever you check them; Ash HQ keeps the history and uses the latest one on or before any date." })}</section>`}
    <section class="card conn">
      <div class="cardhead"><h2 data-ico="link">Bank connections</h2>${sf.length ? chip(sf.some((x) => !x.synthetic) ? "Connected" : "Invented test data only", sf.some((x) => !x.synthetic) ? "ok" : "calm") : chip("Not connected", "calm")}</div>
      ${sf.length ? `<ul class="conn-list">${sf.map((x) => `<li><div><b>${esc(x.name)}</b><span>${x.synthetic ? "Invented accounts, for trying it out" : "SimpleFIN Bridge: read-only balances and transactions"}${x.services.finance?.lastOk ? ` · last synced ${esc(relDays(x.services.finance.lastOk.slice(0, 10), k))}` : ""}</span></div><a class="btn sm ghost" href="#/connections">Manage</a></li>`).join("")}</ul>`
        : `<p>Balances you record and files you import work without any connection. For automatic balances and transactions, SimpleFIN Bridge (read-only, paid by you) can be connected: see <a href="#/activate">Get connected</a>. Ash HQ never asks for your bank login.</p>`}
      ${fxPanel(nw, hq, c, k)}
    </section>`;
  },
};
/** Exchange rates: each with its source and date, how each foreign account was converted, and a form to add or update one. */
function fxPanel(nw, hq, c, k) {
  const foreign = [...new Set(list(H.state(), "account").map((a) => a.currency).filter((x) => x && x !== c))];
  if (!foreign.length && !Object.keys(hq.wealth.fx).length) return "";
  const rates = Object.entries(hq.wealth.fx).map(([cc, v]) => `<li><b>1 ${esc(cc)} = ${v.rate} ${esc(c)}</b><span>${esc(v.source || "manual")}${v.date ? `, as of ${shortDate(v.date)}` : ", no date"}${!v.date || daysBetween(v.date, k) > STALE_DAYS ? " · may be out of date" : ""}</span></li>`).join("");
  const conv = nw.converted.map((x) => `<li><b>${esc(x.a.name)}</b><span>${money(x.original, x.currency)} → ${money(x.value, c)} (calculated)</span></li>`).join("");
  const left = nw.noRate.map((x) => `<li><b>${esc(x.a.name)}</b><span>${money(x.amount, x.currency)} · left out of net worth: no ${esc(x.currency)} rate</span></li>`).join("");
  return `<h3 class="sub-h">Exchange rates</h3>
    <p class="hint small">Other currencies are never added at face value: they're converted with a rate you enter here, or left out and listed.</p>
    ${rates || conv || left ? `<ul class="fx-list">${rates}${conv}${left}</ul>` : ""}
    <form class="acct-upd" data-form="fx-set"><span class="inp"><input name="cur" maxlength="3" placeholder="EUR" value="${esc(foreign.find((x) => !hq.wealth.fx[x]) || "")}" aria-label="Currency code"></span><span class="inp"><input type="text" inputmode="decimal" name="rate" placeholder="Rate to ${esc(c)}" aria-label="Exchange rate"></span><span class="inp"><input type="date" name="date" value="${k}" max="${k}" aria-label="Rate date"></span><button type="submit" class="btn sm">Save rate</button></form>`;
}
R.forms["fx-set"] = (f) => {
  const hq = hqOf(H.state());
  const cc = String(f.elements.cur.value || "").trim().toUpperCase();
  const rate = Number(String(f.elements.rate.value).replace(/[^\d.]/g, ""));
  if (!/^[A-Z]{3}$/.test(cc)) { H.toast("Use a three-letter currency code, like EUR"); return; }
  if (cc === hq.wealth.currency) { H.toast(`${cc} is your main currency already`); return; }
  if (!(rate > 0)) { H.toast(`How many ${hq.wealth.currency} is 1 ${cc}? Type it as a number`); return; }
  saveHQ({ ...hq, wealth: { ...hq.wealth, fx: { ...hq.wealth.fx, [cc]: { rate, date: isKey(f.elements.date.value) ? f.elements.date.value : null, source: "entered by you" } } } });
  H.toast(`Rate saved: 1 ${cc} = ${rate} ${hq.wealth.currency}`);
};

/* ── trends: month by month, what you hold, how fresh it is ────────────── */

function trendsCard(ctx, txs, accts, nw) {
  const st = ctx.state, k = ctx.today, c = cur(ctx), hq = hqOf(st);
  const months = monthlyFlow(txs, k, 12, moneyOpts(st));
  const known = months.filter((m) => m.n && !m.partial);
  const max = Math.max(1, ...months.map((m) => Math.max(m.income, m.spending)));
  const avg = (f) => (known.length ? known.reduce((n, m) => n + f(m), 0) / known.length : null);
  const fr = freshness(accts, k);
  const types = Object.entries(nw.byType).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const TYPE = { checking: "Checking", savings: "Savings", cash: "Cash", investment: "Investments", retirement: "Retirement", asset: "Other assets" };
  const TCOL = { checking: "#72BBFF", savings: "#62D4AE", cash: "#9FB5CB", investment: "#B09EFF", retirement: "#E7C56A", asset: "#FFA466" };
  const MON = (m) => MO[Number(m.slice(5, 7)) - 1];
  const uncategorised = txs.filter((t) => (t.kind === "expense") && !t.category && t.date >= monthStart(k)).length;
  const lastImport = hq.wealth.imports.at(-1);
  return `<div class="hq-cols">
    <div class="col">${section("Income and spending by month", `<div class="mf" role="img" aria-label="${esc(`Last 12 months: ${known.length} months with transactions${avg((m) => m.spending) != null ? `, average spending ${M(avg((m) => m.spending), c)}` : ""}`)}">${months.map((m) => `<a class="mf-m${m.n ? "" : " none"}${m.partial ? " part" : ""}" href="#/transactions?m=${m.m}" ${tip(`${MO_LONG[Number(m.m.slice(5, 7)) - 1]} ${m.m.slice(0, 4)}${m.partial ? " (so far)" : ""}`, ...(m.n ? [`Income: ${M(m.income, c)}`, `Spending: ${M(m.spending, c)}`] : ["No transactions recorded"]))}>
        <span class="mf-bars">${m.n ? `<i class="in" style="height:${(m.income / max) * 100}%"></i><i class="out" style="height:${(m.spending / max) * 100}%"></i>` : `<i class="gap"></i>`}</span><em>${MON(m.m)[0]}</em></a>`).join("")}</div>
      <div class="mf-leg"><span class="in">Income</span><span class="out">Spending</span><span class="gap">No transactions</span></div>
      ${known.length ? `<p class="hint small">Average over ${plural(known.length, "complete month")} with transactions: in ${M(avg((m) => m.income), c)}, out ${M(avg((m) => m.spending), c)} (calculated). Months with nothing recorded are left out, not counted as zero. Click a month to see it.</p>` : `<p class="hint small">Once a full month has transactions, averages appear here.</p>`}`, { ico: "trend", action: `<a class="linkbtn" href="#/cashflow">Explore cash flow</a>` })}</div>
    <div class="col">${section("What you hold", `${types.length ? `<div class="gbars">${types.map(([t, v]) => `<span style="flex:${v};--ec:${TCOL[t] || "#8A91A1"}" title="${esc(TYPE[t] || t)}: ${M(v, c)}"></span>`).join("")}</div>
      <ul class="glegend">${types.map(([t, v]) => `<li style="--ec:${TCOL[t] || "#8A91A1"}">${esc(TYPE[t] || t)}<b>${M(v, c)}</b></li>`).join("")}</ul>` : `<p class="hint">Record balances to see what you hold.</p>`}
      <h3 class="sub-h">How complete this is</h3>
      <ul class="fresh">
        <li class="${fr.stale.length || fr.missing.length ? "warn" : "ok"}">${fr.fresh.length} of ${plural(fr.total, "account")} updated in the last 45 days${fr.stale.length ? ` · ${fr.stale.length} older` : ""}${fr.missing.length ? ` · ${fr.missing.length} never` : ""}</li>
        <li>${lastImport ? `Last import ${relDays(lastImport.at.slice(0, 10), k)} (${esc(lastImport.file || "CSV")})` : "No imports yet: everything here was entered by hand"}</li>
        <li class="${uncategorised ? "warn" : "ok"}">${uncategorised ? `${plural(uncategorised, "expense")} this month without a category` : "Every expense this month has a category"}</li>
      </ul>
      <p class="hint small">Balances and transactions are what you recorded or imported; nothing is connected to a bank.</p>`, { ico: "pie" })}</div>
  </div>`;
}
function bizLine(ctx) {
  const st = ctx.state, hq = hqOf(st), c = cur(ctx);
  const biz = list(st, "account").filter(isBusiness);
  if (!biz.length) return "";
  const nw = netWorth(biz, ctx.today, c, hq.wealth.fx);
  return `<p class="hint biz-line">${hq.wealth.includeBusiness ? `Business accounts are included in these totals (${plural(biz.length, "account")}).` : `${plural(biz.length, "business account")} kept apart: ${nw.asOf ? M(nw.total, c) : "no balances yet"}.`} <button type="button" class="linkbtn" data-act="w-biz">${hq.wealth.includeBusiness ? "Keep them apart" : "Include them"}</button></p>`;
}
R.acts["w-biz"] = () => { const hq = hqOf(H.state()); saveHQ({ ...hq, wealth: { ...hq.wealth, includeBusiness: !hq.wealth.includeBusiness } }); return false; };

/** A reconciliation line: do the transactions between the last two balances add up to the change? */
function recLine(a, r, cc) {
  if (!r) return "";
  if (Math.abs(r.gap) < 0.01) return `<span class="acct-rec ok">${icon("check")}Reconciled ${shortDate(r.from)}–${shortDate(r.to)}: ${plural(r.n, "transaction")} ${r.n === 1 ? "matches" : "match"} the balance change</span>`;
  return `<span class="acct-rec warn">${shortDate(r.from)}–${shortDate(r.to)}: the balance moved ${money(r.change, cc, { sign: true })}, transactions add up to ${money(r.txns, cc, { sign: true })} (off by ${money(Math.abs(r.gap), cc)}). A transaction may be missing or doubled, or a balance mistyped.</span>`;
}

/**
 * Bank connections: the read-only aggregators Ash HQ could use. None is set up
 * (each needs an account with the service and the owner's go-ahead), so each
 * shows what it needs; nothing here connects or pretends to.
 * A connector would: keep its access token on the server only (like calendar
 * subscriptions), import balances and transactions through the same pipeline
 * as CSV (rules, history, transfer matching, duplicates), show its status and
 * last sync, and be revocable from here.
 */

/* ── recurring charges: detected from transactions, confirmed by you ──── */

const FREQ_RULE = { weekly: { freq: "weekly", interval: 1 }, fortnightly: { freq: "weekly", interval: 2 }, monthly: { freq: "monthly", interval: 1 }, quarterly: { freq: "monthly", interval: 3 }, yearly: { freq: "yearly", interval: 1 } };
function recurringCard(ctx) {
  const st = ctx.state, hq = hqOf(st), k = ctx.today, c = cur(ctx);
  const found = detectRecurring(scopedTxns(st), k);
  const bills = list(st, "bill");
  const confirmed = bills.filter((b) => b.merchantKey).map((b) => ({ b, d: found.find((x) => x.key === b.merchantKey) }));
  const detected = found.filter((x) => x.active && !bills.some((b) => b.merchantKey === x.key) && !hq.wealth.dismissed[x.key]);
  const row = (x, b) => {
    const amt = b?.amount ?? x?.amount;
    const notes = [x?.increased ? `<em class="up">went up from ${money(x.increased.from, c)} to ${money(x.increased.to, c)} on ${shortDate(x.increased.on)}</em>` : "",
      x && !x.increased && x.unusual ? `<em class="up">last charge ${money(x.last, c)}, usually ${money(x.amount, c)}</em>` : "",
      b && x && b.amount && Math.abs(x.last - b.amount) > Math.max(0.5, b.amount * 0.02) && !x.increased ? `<em class="up">charged ${money(x.last, c)}, you have ${money(b.amount, c)} saved</em>` : ""].filter(Boolean).join("");
    return `<li class="rc"><div class="rc-h"><b>${esc(b?.name || x.name)}</b><span>${esc(x ? `${x.freq} · ${plural(x.count, "charge")} seen · last ${shortDate(x.lastDate)}${x.active ? ` · next about ${shortDate(x.next)}` : " · no recent charge"}` : "no matching charges seen yet")}</span>${notes}</div>
      <span class="rc-v"><b>${amt ? money(amt, c) : "—"}</b><em>${x ? `${money(x.annual, c, { cents: false })} a year` : ""}</em></span>
      <div class="rc-a">${b ? `<button type="button" class="btn sm ghost" data-act="hq-edit" data-kind="bill" data-id="${esc(b.id)}">Edit</button>${b.status === "active" ? `<button type="button" class="btn sm ghost" data-act="rc-stop" data-id="${esc(b.id)}">I've stopped it</button>` : `<span class="hq-chip">${esc(b.status)}</span>`}`
        : `<button type="button" class="btn sm" data-act="rc-confirm" data-key="${esc(x.key)}">Confirm</button><button type="button" class="btn sm ghost" data-act="rc-dismiss" data-key="${esc(x.key)}">Not a subscription</button>`}</div></li>`;
  };
  const annual = confirmed.filter(({ b }) => b.status === "active").reduce((n, { b, d }) => n + (d?.annual || 0), 0);
  return section("Recurring charges", `${confirmed.length ? `<h3 class="sub-h">Confirmed</h3><ul class="rclist">${confirmed.map(({ b, d }) => row(d, b)).join("")}</ul>${annual ? `<p class="hint small">About ${money(annual, c, { cents: false })} a year across the confirmed ones that are still charging (calculated from your transactions).</p>` : ""}` : ""}
    ${detected.length ? `<h3 class="sub-h">Detected in your transactions</h3><ul class="rclist">${detected.slice(0, 12).map((x) => row(x, null)).join("")}</ul><p class="hint small">Same merchant, a steady rhythm and a similar amount, three times or more. Detected only: confirm the ones that are real.</p>` : ""}
    ${!confirmed.length && !detected.length ? `<p class="hint">Nothing repeating found yet. Import a few months of transactions and repeating charges (subscriptions, memberships, utilities) show here.</p>` : ""}
    <p class="hint small">${icon("lock")} Ash HQ never cancels, pauses or pays anything. “I've stopped it” only updates your records; cancel with the provider.</p>`, { ico: "repeat" });
}
R.acts["rc-confirm"] = (el) => {
  const st = H.state();
  const x = detectRecurring(scopedTxns(st), H.ctx().today).find((r) => r.key === el.dataset.key);
  if (!x) return false;
  saveRecord("bill", { name: x.name, amount: x.amount, kind: x.freq === "yearly" ? "subscription" : "subscription", recur: FREQ_RULE[x.freq], due: x.next, status: "active", merchantKey: x.key, source: "import" });
  return false;
};
R.acts["rc-dismiss"] = (el) => {
  const hq = hqOf(H.state());
  saveHQ({ ...hq, wealth: { ...hq.wealth, dismissed: { ...hq.wealth.dismissed, [el.dataset.key]: H.ctx().today } } });
  H.toast("Won't be suggested again");
  return false;
};
R.acts["rc-stop"] = (el) => {
  const b = byId(H.state(), "bill", el.dataset.id);
  if (!b) return false;
  patchRecord("bill", b.id, { status: "cancelled" });
  H.toast(`${b.name} marked as stopped. If a charge appears again, it shows here`);
  return false;
};

/* ── business and personal: business accounts stay apart unless you include them ── */

const isBusiness = (a) => a?.scope === "business";
/** Accounts that count in your personal totals. */
function scopedAccounts(st) { const inc = hqOf(st).wealth.includeBusiness; return list(st, "account").filter((a) => inc || !isBusiness(a)); }
/** Transactions that count: those on personal accounts (or with no account). */
function scopedTxns(st) {
  const inc = hqOf(st).wealth.includeBusiness;
  if (inc) return list(st, "txn");
  const biz = new Set(list(st, "account").filter(isBusiness).map((a) => a.id));
  return list(st, "txn").filter((t) => !biz.has(t.accountId));
}

R.forms["bal-add"] = (f) => {
  const a = byId(H.state(), "account", f.dataset.id);
  const amount = Number(String(f.elements.amount.value).replace(/[^\d.-]/g, ""));
  const date = f.elements.date.value;
  if (!a) return;
  if (!isKey(date)) { H.toast("Pick the date of that balance"); return; }
  if (!f.elements.amount.value.trim() || !Number.isFinite(amount)) { H.toast("Type the balance as a number"); f.elements.amount.focus(); return; }
  const others = (a.balances || []).filter((b) => b.date !== date);
  saveRecord("account", { ...a, balances: [...others, { date, amount, source: "manual" }].sort((x, y) => x.date.localeCompare(y.date)) }, { silent: true });
  H.toast(`${a.name}: balance recorded for ${shortDate(date)}`);
};

/* ── Transactions ──────────────────────────────────────────────────────── */

R.pages.transactions = {
  title: "Transactions",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, c = cur(ctx);
    const m = isMonth(ctx.params?.m) ? ctx.params.m : k.slice(0, 7);
    const a = `${m}-01`, z = monthEnd(a);
    const acctF = ctx.params?.a || "", catF = ctx.params?.c || "", q = (ctx.params?.q || "").toLowerCase(), dupF = ctx.params?.dup === "1", tagF = ctx.params?.t || "";
    const accts = list(st, "account");
    const hq = hqOf(st);
    const dupIds = duplicateIds(list(st, "txn"));
    const monthTx = list(st, "txn").filter((t) => t.date >= a && t.date <= z);
    // a search or a tag looks through every month; the month's totals stay the month's
    let tx = dupF ? list(st, "txn").filter((t) => dupIds.has(t.id)) : q || tagF ? list(st, "txn") : monthTx;
    const flow = cashFlow(monthTx, a, z, moneyOpts(st));
    const nameOf = (kind, id) => (id ? list(st, kind).find((x) => x.id === id)?.name || "" : "");
    const linkChips = (t) => [t.tripId && nameOf("trip", t.tripId) ? `<span class="txk">${icon("travel")}${esc(nameOf("trip", t.tripId))}</span>` : "", t.billId && nameOf("bill", t.billId) ? `<span class="txk">${icon("repeat")}${esc(nameOf("bill", t.billId))}</span>` : "", t.loanId && nameOf("loan", t.loanId) ? `<span class="txk">${icon("handshake")}${esc(nameOf("loan", t.loanId))}</span>` : "", t.purchaseId && nameOf("purchase", t.purchaseId) ? `<span class="txk">${icon("bag")}${esc(nameOf("purchase", t.purchaseId))}</span>` : "", ...(t.tags || []).map((g) => `<span class="txk tag">#${esc(g)}</span>`)].filter(Boolean).join("");
    if (acctF) tx = tx.filter((t) => t.accountId === acctF || t.toAccountId === acctF);
    if (catF) tx = tx.filter((t) => (t.category || "Uncategorised") === catF);
    if (tagF) tx = tx.filter((t) => (t.tags || []).includes(tagF));
    if (q) tx = tx.filter((t) => `${t.merchant || ""} ${t.note || ""} ${t.category || ""} ${(t.tags || []).join(" ")} ${nameOf("trip", t.tripId)}`.toLowerCase().includes(q));
    tx.sort((x, y) => y.date.localeCompare(x.date) || (y.createdAt || "").localeCompare(x.createdAt || ""));
    const days = [...new Set(tx.map((t) => t.date))];
    const cats = Object.entries(flow.byCat).sort((x, y) => y[1] - x[1]);
    const imports = [...new Set(list(st, "txn").filter((t) => t.importId).map((t) => t.importId))].map((id) => { const ts = list(st, "txn").filter((t) => t.importId === id); const meta = hq.wealth.imports.find((x) => x.id === id) || {}; return { ...meta, id, n: ts.length, at: meta.at || ts[0]?.createdAt }; }).sort((x, y) => (y.at || "").localeCompare(x.at || "")).slice(0, 6);
    const prev = prevMonth(a).slice(0, 7), next = addDays(z, 1).slice(0, 7);
    const KL = { transfer: "transfer", payment: "card payment", refund: "refund", reimbursement: "reimbursement" };
    return `${header(ctx, { title: "Transactions", actions: `<button type="button" class="btn" data-act="csv-open">${icon("upload")}<span>Import CSV</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="txn" data-preset='${esc(JSON.stringify({ kind: "expense", date: k }))}'>${icon("plus")}<span>Add</span></button>` })}
    <div class="plan-bar"><div class="cal-nav"><button type="button" class="nav" data-act="tx-go" data-m="${prev}" aria-label="Previous month">‹</button><button type="button" class="nav" data-act="tx-go" data-m="${next}" aria-label="Next month"${next > k.slice(0, 7) ? " disabled" : ""}>›</button><h2 class="cal-title">${monthLabel(a)}</h2></div>
      <form class="hq-search" data-form="tx-search">${icon("search")}<input name="q" value="${esc(ctx.params?.q || "")}" placeholder="Search merchants and notes" aria-label="Search transactions"></form></div>
    <div class="hq-cols">
      <div class="col">
        <section class="card txcard">
          <div class="hq-filter">
            <span class="inp"><select data-tx-filter="a" aria-label="Account"><option value="">All accounts</option>${accts.map((x) => `<option value="${esc(x.id)}"${x.id === acctF ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></span>
            ${catF ? `<button type="button" class="hq-chip acc" data-act="tx-cat" data-c="">${esc(catF)} ×</button>` : ""}
            ${tagF ? `<button type="button" class="hq-chip acc" data-act="tx-tag" data-t="">#${esc(tagF)} ×</button>` : ""}
            ${q || tagF ? `<span class="hs-s">All months</span>` : ""}
            ${dupIds.size ? `<button type="button" class="hq-chip${dupF ? " acc" : " warn"}" data-act="tx-dup" data-on="${dupF ? "" : "1"}">${dupF ? "Possible duplicates ×" : `${plural(dupIds.size, "possible duplicate")}`}</button>` : ""}
            <span class="hs-s">${plural(tx.length, "transaction")}</span>
          </div>
          <form class="tx-bulk" data-form="tx-bulk" hidden>
            <b data-bulk-n>0 selected</b>
            <span class="inp"><select name="cat" aria-label="Category"><option value="">Category…</option>${[...hq.wealth.spend, ...hq.wealth.income].map((x) => `<option>${esc(x)}</option>`).join("")}</select></span>
            <span class="inp"><select name="kind" aria-label="Kind"><option value="">Kind…</option>${Object.entries({ expense: "Expense", income: "Income", transfer: "Transfer", payment: "Card payment", refund: "Refund", reimbursement: "Reimbursement" }).map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></span>
            <label class="chk sm"><input type="checkbox" name="oneoff"><i></i>One-off</label>
            <button type="submit" class="btn sm primary">Apply</button>
            <button type="button" class="btn sm ghost" data-act="tx-rule-from-sel">Make a rule</button>
            <button type="button" class="btn sm ghost danger" data-act="tx-del-sel">Delete</button>
          </form>
          ${tx.length ? days.map((d) => `<h3 class="txd">${dateText(d, k)}</h3><ul class="txl">${tx.filter((t) => t.date === d).map((t) => {
            const f = flowOf(t);
            const counted = f.in || f.out;
            const why = { rule: "by your rule", history: "suggested from your history", bank: "bank's category" }[t.catBy];
            return `<li class="txrow"><label class="tx-sel"><input type="checkbox" data-tx-sel value="${esc(t.id)}" aria-label="Select ${esc(t.merchant || "transaction")}"></label><button type="button" class="tx${counted ? "" : " nc"}${dupIds.has(t.id) ? " dup" : ""}" data-act="hq-edit" data-kind="txn" data-id="${esc(t.id)}">
              <span class="tx-b"><b>${esc(t.merchant || t.category || "Transaction")}</b><span>${[t.category || (counted ? "Uncategorised" : ""), KL[t.kind], accts.find((x) => x.id === t.accountId)?.name, t.exceptional ? "one-off" : "", t.importId ? "imported" : "", dupF || q || tagF ? shortDate(t.date) : ""].filter(Boolean).map(esc).join(" · ")}${why ? ` <em class="cat-why">${why}</em>` : ""}</span>${linkChips(t) ? `<span class="txks">${linkChips(t)}</span>` : ""}</span>
              <span class="tx-a ${t.amount > 0 ? "pos" : ""}">${money(t.amount, (accts.find((x) => x.id === t.accountId)?.currency) || c, { sign: true })}</span>
            </button></li>`;
          }).join("")}</ul>`).join("")
            : empty({ ico: "receipt", title: q || acctF || catF || tagF ? "Nothing matches" : "No transactions this month", text: q || acctF || catF || tagF ? "Try another filter." : "Import a CSV export from your bank or card, or add one by hand." })}
        </section>
      </div>
      <div class="col">
        ${section("The month", flow.n ? `<div class="hq-stats"><div class="hq-stat"><span class="hs-l">In</span><b class="hs-v">${M(flow.income, c)}</b></div><div class="hq-stat"><span class="hs-l">Out</span><b class="hs-v">${M(flow.spending, c)}</b><span class="hs-s">${flow.exceptional ? `${M(flow.usual, c)} usual · ${M(flow.exceptional, c)} one-off` : ""}</span></div></div>
          <ul class="catlist">${cats.map(([cat, v]) => `<li><button type="button" class="linkish" data-act="tx-cat" data-c="${esc(cat)}">${esc(cat)}</button>${bar(flow.spending ? Math.max(0, v) / flow.spending : null, "")}<b>${M(v, c)}</b></li>`).join("")}</ul>
          <p class="hint small">Spending by category, calculated. Transfers and card payments are left out; refunds reduce it.</p>` : `<p class="hint">Nothing recorded this month.</p>`, { ico: "pie" })}
        ${(() => { const tags = {}; for (const t of list(st, "txn")) for (const g of t.tags || []) tags[g] = (tags[g] || 0) + 1; const e = Object.entries(tags).sort((x, y) => y[1] - x[1]).slice(0, 24); return e.length ? section("Tags", `<div class="txtg">${e.map(([g, n]) => `<button type="button" class="hq-chip${g === tagF ? " acc" : ""}" data-act="tx-tag" data-t="${g === tagF ? "" : esc(g)}">#${esc(g)} <em>${n}</em></button>`).join("")}</div>`, { ico: "tag" }) : ""; })()}
        ${rulesCard(ctx)}
        ${imports.length ? section("Import history", `<ul class="hq-list">${imports.map((im) => `<li class="hq-row"><span class="rt"><b>${esc(im.file || plural(im.n, "transaction"))}</b><span>${[im.file ? plural(im.n, "transaction") : "", accts.find((x) => x.id === im.accountId)?.name, im.from && im.to ? `${shortDate(im.from)} – ${shortDate(im.to)}` : "", im.at ? `imported ${relDays(im.at.slice(0, 10), k)}` : "", im.skipped ? `${im.skipped} duplicates skipped` : "", im.rules ? `${im.rules} by rules` : "", im.history ? `${im.history} from history` : "", im.transfers ? `${im.transfers} transfers matched` : "", im.refunds ? `${im.refunds} refunds` : ""].filter(Boolean).map(esc).join(" · ")}</span></span><button type="button" class="btn sm ghost" data-act="csv-undo" data-id="${esc(im.id)}">Undo</button></li>`).join("")}</ul><p class="hint small">Undo removes that import's transactions and puts back anything it matched as a transfer.</p>`, { ico: "upload" }) : ""}
      </div>
    </div>`;
  },
  mount: (view) => {
    view.querySelector("[data-tx-filter]")?.addEventListener("change", (e) => {
      H.setRouteParams({ ...(H.ctx().params || {}), a: e.target.value });
    });
    // selecting rows shows the bulk bar
    const bulk = view.querySelector("[data-form=tx-bulk]");
    view.addEventListener("change", (e) => {
      if (!e.target.matches?.("[data-tx-sel]") || !bulk) return;
      const n = view.querySelectorAll("[data-tx-sel]:checked").length;
      bulk.hidden = !n;
      bulk.querySelector("[data-bulk-n]").textContent = `${n} selected`;
    });
  },
};
/** Ids of transactions that look like the same one twice (same account, date, amount and merchant). */
export function duplicateIds(txns) {
  const seen = new Map();
  for (const t of txns) { const key = `${t.accountId || ""}|${t.hash || txnHash(t)}`; if (!seen.has(key)) seen.set(key, []); seen.get(key).push(t.id); }
  return new Set([...seen.values()].filter((ids) => ids.length > 1).flat());
}
const selectedTx = () => [...document.querySelectorAll("[data-tx-sel]:checked")].map((x) => byId(H.state(), "txn", x.value)).filter(Boolean);
R.acts["tx-dup"] = (el) => { const p = { ...(H.ctx().params || {}) }; if (el.dataset.on) p.dup = "1"; else delete p.dup; H.setRouteParams(p); return false; };
R.forms["tx-bulk"] = (f) => {
  const ts = selectedTx();
  if (!ts.length) return;
  const cat = f.elements.cat.value, kind = f.elements.kind.value, oneoff = f.elements.oneoff.checked;
  if (!cat && !kind && !oneoff) { H.toast("Choose a category, a kind or one-off first"); return; }
  for (const t of ts) {
    const next = { ...t, ...(cat ? { category: cat, catBy: "you" } : {}), ...(kind ? { kind } : {}), ...(oneoff ? { exceptional: true } : {}) };
    saveRecord("txn", R.hooks.txn(next), { silent: true });
  }
  H.toast(`${plural(ts.length, "transaction")} updated`);
};
R.acts["tx-del-sel"] = () => {
  const ts = selectedTx();
  if (!ts.length || !confirm(`Delete ${plural(ts.length, "transaction")}? A backup has them until it rolls off.`)) return false;
  for (const t of ts) deleteRecord("txn", t.id);
  H.toast(`${plural(ts.length, "transaction")} deleted`);
  return false;
};
R.acts["tx-rule-from-sel"] = () => {
  const t = selectedTx()[0];
  if (!t) return false;
  H.openPanel({ kind: "txrule", draft: { text: merchantKey(t.merchant), match: "contains", category: t.category || "", kind: "" } });
  return false;
};

/* ── your import rules: categories (and kinds, names, one-offs) by merchant ── */

function rulesCard(ctx) {
  const hq = hqOf(ctx.state);
  const rules = hq.wealth.rules;
  return section("Your rules", `${rules.length ? `<ul class="rules">${rules.map((r) => `<li class="${r.on ? "" : "off"}"><span><b>${esc({ contains: "contains", starts: "starts with", exact: "is" }[r.match])} “${esc(r.text)}”</b><em>${[r.category ? `→ ${r.category}` : "", r.kind ? `as ${r.kind}` : "", r.rename ? `named “${r.rename}”` : "", r.exceptional ? "one-off" : ""].filter(Boolean).map(esc).join(" · ")}</em></span><button type="button" class="btn sm ghost" data-act="rule-edit" data-id="${esc(r.id)}">Edit</button></li>`).join("")}</ul>` : `<p class="hint">Rules sort imports for you: “contains UBER → Transport”. A category you set yourself is never changed by a rule.</p>`}
    <div class="actions"><button type="button" class="btn sm" data-act="rule-new">${icon("plus")}<span>Add a rule</span></button>${rules.length ? `<button type="button" class="btn sm ghost" data-act="rules-apply">Apply to existing</button>` : ""}</div>`, { ico: "sliders" });
}
R.panels.txrule = (ctx, p) => {
  const hq = hqOf(ctx.state), d = p.draft || {};
  return `<div class="qk"><header><div><div class="eyebrow">Transactions</div><h2>${d.id ? "Edit rule" : "New rule"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <form data-form="rule-save" class="hq-fields rule-f">
      <label class="field"><span>When the merchant</span><span class="inp"><select name="match">${[["contains", "contains"], ["starts", "starts with"], ["exact", "is exactly"]].map(([v, l]) => `<option value="${v}"${d.match === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      <label class="field"><span>Text</span><span class="inp"><input name="text" value="${esc(d.text || "")}" maxlength="100" required></span></label>
      <label class="field"><span>Category</span><span class="inp"><select name="category"><option value="">Leave as is</option>${[...hq.wealth.spend, ...hq.wealth.income].map((x) => `<option${x === d.category ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Kind</span><span class="inp"><select name="kind"><option value="">Leave as is</option>${Object.entries({ expense: "Expense", income: "Income", transfer: "Transfer", payment: "Card payment", refund: "Refund", reimbursement: "Reimbursement" }).map(([v, l]) => `<option value="${v}"${d.kind === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      <label class="field"><span>Rename to (optional)</span><span class="inp"><input name="rename" value="${esc(d.rename || "")}" maxlength="120"></span></label>
      <label class="chk"><input type="checkbox" name="exceptional"${d.exceptional ? " checked" : ""}><i></i>Mark as one-off spending</label>
      ${d.id ? `<label class="chk"><input type="checkbox" name="on"${d.on !== false ? " checked" : ""}><i></i>Rule is on</label>` : ""}
      <input type="hidden" name="id" value="${esc(d.id || "")}">
      <div class="formfoot">${d.id ? `<button type="button" class="btn ghost danger" data-act="rule-del" data-id="${esc(d.id)}">Delete rule</button>` : ""}<button type="submit" class="btn primary">Save rule</button></div>
    </form></div>`;
};
R.acts["rule-new"] = () => { H.openPanel({ kind: "txrule", draft: { match: "contains" } }); return false; };
R.acts["rule-edit"] = (el) => { const r = hqOf(H.state()).wealth.rules.find((x) => x.id === el.dataset.id); if (r) H.openPanel({ kind: "txrule", draft: r }); return false; };
R.forms["rule-save"] = (f) => {
  const hq = hqOf(H.state());
  const e = f.elements;
  const r = { id: e.id.value || newId("ru"), match: e.match.value, text: e.text.value.trim(), category: e.category.value || undefined, kind: e.kind.value || undefined, rename: e.rename.value.trim() || undefined, exceptional: e.exceptional.checked || undefined, on: e.on ? e.on.checked : true };
  if (!r.text) return;
  if (!r.category && !r.kind && !r.rename && !r.exceptional) { H.toast("A rule needs something to do: a category, a kind, a name or one-off"); return; }
  const rules = hq.wealth.rules.some((x) => x.id === r.id) ? hq.wealth.rules.map((x) => (x.id === r.id ? r : x)) : [...hq.wealth.rules, r];
  saveHQ({ ...hq, wealth: { ...hq.wealth, rules } });
  H.closePanel();
  H.toast("Rule saved. It sorts future imports; “Apply to existing” sorts what's already here");
};
R.acts["rule-del"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, wealth: { ...hq.wealth, rules: hq.wealth.rules.filter((x) => x.id !== el.dataset.id) } }); H.closePanel(); return false; };
R.acts["rules-apply"] = () => {
  const st = H.state(), hq = hqOf(st);
  const all = list(st, "txn");
  const changed = [];
  for (const t of all) {
    if (t.catBy === "you") continue; // yours is never changed
    const n = categorize(t, hq.wealth.rules, []);
    if (n.category !== t.category || n.kind !== t.kind || n.merchant !== t.merchant || !!n.exceptional !== !!t.exceptional) changed.push(R.hooks.txn(n));
  }
  if (!changed.length) { H.toast("Nothing to change: your transactions already follow your rules"); return false; }
  if (!confirm(`Apply your rules to ${plural(changed.length, "transaction")}? Categories you set yourself are left alone.`)) return false;
  for (const t of changed) saveRecord("txn", t, { silent: true, quiet: true });
  H.render();
  H.toast(`${plural(changed.length, "transaction")} sorted by your rules`);
  return false;
};
R.acts["tx-go"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), m: el.dataset.m }); return false; };
R.acts["tx-cat"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), c: el.dataset.c }); return false; };
R.acts["tx-tag"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), t: el.dataset.t }); return false; };
R.forms["tx-search"] = (f) => { H.setRouteParams({ ...(H.ctx().params || {}), q: f.elements.q.value.trim() }); };

/* the kind decides the sign: an expense is money out, income money in */
R.hooks.txn = (rec, base) => {
  const out = { ...rec };
  // a category you choose in the form is yours: rules and imports never change it after this
  if (out.category && (!base || base.category !== out.category) && base !== undefined) out.catBy = "you";
  const a = Math.abs(Number(out.amount) || 0);
  if (out.kind === "expense") out.amount = -a;
  else if (out.kind === "income" || out.kind === "refund" || out.kind === "reimbursement") out.amount = a;
  out.hash = txnHash(out);
  return out;
};

/* ── CSV import ────────────────────────────────────────────────────────── */

R.acts["csv-open"] = () => { H.openPanel({ kind: "csv", wide: true, step: "file" }); return false; };
R.panels.csv = (ctx, p) => {
  const accts = list(ctx.state, "account");
  const c = cur(ctx);
  const head = `<header><div><div class="eyebrow">Transactions</div><h2>Import a CSV</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>`;
  if (p.step === "done") return `<div class="qk csv">${head}<p>${plural(p.added, "transaction")} imported${p.skipped ? `, ${plural(p.skipped, "duplicate")} skipped` : ""}${p.matched ? `, ${plural(p.matched, "transfer pair")} matched` : ""}. The columns are remembered for this bank's next file.</p><div class="med-acts"><button type="button" class="btn ghost" data-act="csv-undo" data-id="${esc(p.importId)}">Undo this import</button><button type="button" class="btn primary" data-close>Done</button></div></div>`;
  if (p.step === "file" || !p.rows) {
    return `<div class="qk csv">${head}
      <p class="hint">Export transactions from your bank or card's website as CSV, then choose the file. Files from Chase, Fidelity, Vanguard, Robinhood and Coinbase are recognised (brokers' files go to Portfolio). Nothing is uploaded anywhere except your own Ash HQ, and only after you confirm.</p>
      <label class="field wide"><span>Account they belong to</span><span class="inp"><select data-csv-acct><option value="">—</option>${accts.map((a) => `<option value="${esc(a.id)}"${a.id === p.accountId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></span></label>
      <label class="btn primary csv-pick">${icon("upload")}<span>Choose a CSV file</span><input type="file" accept=".csv,text/csv" data-csv-file hidden></label>
      ${accts.length ? "" : `<p class="hint small">Tip: add the account first so duplicates can be spotted per account.</p>`}
    </div>`;
  }
  const map = p.map;
  const header = map.header ? p.rows[0] : p.rows[0].map((_, i) => `Column ${i + 1}`);
  const { marked, errors, stats, pairs } = prepareImport(ctx.state, p, "preview");
  const dups = marked.filter((t) => t.duplicate).length;
  const sel = (key, label, optional) => `<label class="field"><span>${label}</span><span class="inp"><select data-csv-map="${key}">${optional ? `<option value="">—</option>` : ""}${header.map((h, i) => `<option value="${i}"${map[key] === i ? " selected" : ""}>${esc(h || `Column ${i + 1}`)}</option>`).join("")}</select></span></label>`;
  const out = marked.filter((t) => !t.duplicate || !p.skipDup);
  return `<div class="qk csv">${head}
    <p class="hint small">${esc(p.fileName)} · ${plural(p.rows.length - (map.header ? 1 : 0), "row")}. ${p.recognised ? `Recognised: <b>${esc(p.recognised)}</b>, so the columns are set. Check the preview.` : p.saved ? `Using the columns you saved for <b>${esc(p.saved)}</b>.` : "Check the columns, then the preview. They're remembered for next time."}</p>
    <div class="hq-fields csv-map">
      ${sel("date", "Date")}
      <label class="field"><span>Date order</span><span class="inp"><select data-csv-map="order">${[["ymd", "Year-month-day"], ["mdy", "Month/day/year"], ["dmy", "Day/month/year"]].map(([v, l]) => `<option value="${v}"${map.order === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      ${map.amount != null || (map.debit == null && map.credit == null) ? sel("amount", "Amount") : `${sel("debit", "Money out", true)}${sel("credit", "Money in", true)}`}
      ${sel("merchant", "Description", true)}
      ${sel("category", "Category (optional)", true)}
      <label class="field"><span>Amounts</span><span class="inp"><select data-csv-map="layout"><option value="signed"${map.amount != null && !map.outIsPositive ? " selected" : ""}>One column, money out negative</option><option value="positive"${map.amount != null && map.outIsPositive ? " selected" : ""}>One column, spending shown positive</option><option value="split"${map.amount == null ? " selected" : ""}>Separate in and out columns</option></select></span></label>
    </div>
    <div class="csv-opts"><label class="chk"><input type="checkbox" data-csv-opt="header"${map.header ? " checked" : ""}><i></i>First row is headings</label><label class="chk"><input type="checkbox" data-csv-opt="decimalComma"${map.decimalComma ? " checked" : ""}><i></i>Decimal comma (12,50)</label>${dups ? `<label class="chk"><input type="checkbox" data-csv-opt="skipDup"${p.skipDup ? " checked" : ""}><i></i>Skip ${plural(dups, "likely duplicate")}</label>` : ""}
      ${pairs.length ? `<label class="chk"><input type="checkbox" data-csv-opt="pairs"${p.pairs !== false ? " checked" : ""}><i></i>Treat ${plural(pairs.length, "matched pair")} as transfers or card payments</label>` : ""}
      ${stats.refunds ? `<label class="chk"><input type="checkbox" data-csv-opt="refunds"${p.refunds !== false ? " checked" : ""}><i></i>Treat ${plural(stats.refunds, "likely refund")} as refunds</label>` : ""}</div>
    ${stats.rules || stats.history || stats.bank ? `<p class="hint small">${[stats.rules ? `${stats.rules} sorted by your rules` : "", stats.history ? `${stats.history} by how you sorted the same merchant before` : "", stats.bank ? `${stats.bank} keep the bank's category` : ""].filter(Boolean).join(" · ")}. Change any of them after importing; categories you set yourself are never touched.</p>` : ""}
    <div class="csv-prev"><table><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Kind</th><th class="r">Amount</th></tr></thead><tbody>
      ${marked.slice(0, 40).map((t) => `<tr class="${t.duplicate ? "dup" : ""}${t.kind === "transfer" || t.kind === "payment" ? " nc" : ""}"><td>${shortDate(t.date)} ${t.date.slice(0, 4)}</td><td>${esc(t.merchant)}${t.duplicate ? ` <em>already recorded</em>` : ""}</td><td>${t.category ? `${esc(t.category)}${t.catBy && t.catBy !== "bank" ? ` <em>${t.catBy === "rule" ? "rule" : "history"}</em>` : ""}` : "—"}</td><td>${t.kind === "payment" ? "card payment" : t.kind}${t._refundOf ? ` <em>matches ${shortDate(t._refundOf)}</em>` : ""}</td><td class="r">${money(t.amount, c, { sign: true })}</td></tr>`).join("")}
    </tbody></table>${marked.length > 40 ? `<p class="hint small">…and ${marked.length - 40} more.</p>` : ""}</div>
    ${p.shape ? shapeHelp(p.shape) : ""}
    ${errors.length ? `<p class="hint small warnline">${plural(errors.length, "row")} can't be read and will be left out: ${errors.slice(0, 3).map((e) => `row ${e.row} (${e.why})`).join(", ")}${errors.length > 3 ? "…" : ""}</p>` : ""}
    <p class="hint small">Transfers and card payments are suggested from the description and are never counted as spending. You can change any transaction after importing.</p>
    <div class="formfoot"><button type="button" class="btn ghost" data-act="csv-back">Choose another file</button><button type="button" class="btn primary" data-act="csv-import"${out.length ? "" : " disabled"}>Import ${plural(out.length, "transaction")}</button></div>
  </div>`;
};

/**
 * A file Ash HQ doesn't recognise: set the columns above (they're remembered), or copy the file's
 * shape (column names and masked values, never the contents) to ask for the format to be supported.
 */
function shapeHelp(text) {
  return `<details class="csv-shape"><summary>${icon("help")}<span>Not recognised? Get this format supported without sharing the file</span></summary>
    <p class="hint small">Pick the columns above and import as usual: Ash HQ remembers them for this bank's next file. To have the format recognised automatically, share its <b>shape</b> instead of the file: the column names and the pattern of each value, with every digit shown as 9 and every letter as x. No amounts, names or account numbers are in it. Read it before you share it.</p>
    <pre class="csv-shape-txt">${esc(text)}</pre>
    <button type="button" class="btn sm" data-act="csv-shape-copy">${icon("clip")}<span>Copy the shape</span></button>
  </details>`;
}
R.acts["csv-shape-copy"] = () => {
  const p = H.panel(); if (!p?.shape) return false;
  navigator.clipboard?.writeText(p.shape).then(() => H.toast("Copied. It holds column names and masked values only."), () => H.toast("Couldn't copy: select the text and copy it instead."));
  return false;
};

document.addEventListener("change", async (e) => {
  const p = H?.panel?.();
  if (!p || p.kind !== "csv") return;
  const t = e.target;
  if (t.matches("[data-csv-acct]")) { p.accountId = t.value; return; }
  if (t.matches("[data-csv-file]") && t.files?.[0]) {
    const file = t.files[0];
    if (file.size > 10e6) { H.toast("That file is over 10 MB: export a shorter date range."); return; }
    let rows = parseCSV(await file.text());
    if (rows.length < 2) { H.toast("That file doesn't look like a CSV with transactions."); return; }
    // a file from an institution Ash HQ knows: a broker's goes to the investment import; a bank's gets its columns set
    const known = recognise(rows);
    if (known && !known.kinds.includes("cash")) { openInvestmentImport(readInvestmentFile(rows), file.name); return; }
    if (known) {
      const { rows: body, map } = cashMapping(rows, known.sections[0]);
      const saved = hqOf(H.state()).wealth.mappings[csvSignature(body[0])];
      Object.assign(p, { step: "map", rows: body.slice(0, 5001), map, fileName: file.name, skipDup: true, sig: csvSignature(body[0]), saved: null, recognised: known.label, accountId: p.accountId || saved?.accountId || "" });
      H.refreshPanel();
      return;
    }
    p.recognised = null;
    // lines above the column names ("Account: …", a title) are left out before anything is guessed
    const shapeOf = fileShape(rows.slice(0, 60));
    if (shapeOf.headerAt > 0) rows = rows.slice(shapeOf.headerAt);
    // the same bank exports the same columns: a mapping you used before is used again (and its account)
    const sig = csvSignature(rows[0]);
    const saved = hqOf(H.state()).wealth.mappings[sig];
    if (saved) {
      Object.assign(p, { step: "map", rows: rows.slice(0, 5001), map: { ...saved.map }, fileName: file.name, skipDup: true, sig, saved: saved.name, accountId: p.accountId || saved.accountId || "" });
      H.refreshPanel();
      return;
    }
    const g = guessMapping(rows[0]);
    const headerRow = g.date != null && (g.amount != null || g.debit != null || g.credit != null);
    const map = headerRow ? g : { date: 0, amount: 1, merchant: 2, category: null, debit: null, credit: null };
    map.header = headerRow;
    map.order = guessDateOrder(rows.slice(headerRow ? 1 : 0, 60).map((r) => r[map.date]));
    map.outIsPositive = false;
    map.decimalComma = false;
    Object.assign(p, { step: "map", rows: rows.slice(0, 5001), map, fileName: file.name, skipDup: true, sig, saved: null, shape: shapeOf.text });
    H.refreshPanel();
    return;
  }
  if (t.matches("[data-csv-map]")) {
    const key = t.dataset.csvMap;
    if (key === "order") p.map.order = t.value;
    else if (key === "layout") {
      if (t.value === "split") { p.map.debit = p.map.debit ?? p.map.amount ?? 0; p.map.credit = p.map.credit ?? null; p.map.amount = null; }
      else { p.map.amount = p.map.amount ?? p.map.debit ?? p.map.credit ?? 0; p.map.debit = p.map.credit = null; p.map.outIsPositive = t.value === "positive"; }
    } else p.map[key] = t.value === "" ? null : Number(t.value);
    H.refreshPanel();
    return;
  }
  if (t.matches("[data-csv-opt]")) {
    const key = t.dataset.csvOpt;
    if (key === "skipDup" || key === "pairs" || key === "refunds") p[key] = t.checked; else p.map[key] = t.checked;
    H.refreshPanel();
  }
});
R.acts["csv-back"] = () => { const p = H.panel(); if (p) { Object.assign(p, { step: "file", rows: null }); H.refreshPanel(); } return false; };
/** The header row as a signature: the same bank exports the same columns. */
const csvSignature = (row) => (row || []).map((x) => String(x || "").trim().toLowerCase()).join("|").slice(0, 400);

/**
 * The file's rows as transactions, sorted: duplicates marked, then your rules,
 * then your history; money back from a merchant you paid suggested as a refund;
 * transfers and card payments matched against your accounts. Nothing is saved here.
 */
function prepareImport(st, p, importId) {
  const hq = hqOf(st);
  const existing = list(st, "txn");
  const accounts = list(st, "account");
  const { txns, errors } = toTxns(p.rows, p.map, { accountId: p.accountId || undefined, importId });
  const marked = markDuplicates(txns, existing).map((t) => {
    if (t.category) t.catBy = "bank";
    let x = categorize(t, hq.wealth.rules, existing);
    if (x.kind === "income" && p.refunds !== false) {
      const of = likelyRefund(x, [...existing, ...txns]);
      if (of) x = { ...x, kind: "refund", _refundOf: of.date, category: x.category || of.category };
    }
    return x;
  });
  const stats = { rules: marked.filter((t) => t.catBy === "rule").length, history: marked.filter((t) => t.catBy === "history").length, bank: marked.filter((t) => t.catBy === "bank").length, refunds: marked.filter((t) => t._refundOf).length };
  // pairs: within the file (other accounts' rows already here), and with what you already have
  const live = marked.filter((t) => !t.duplicate || !p.skipDup);
  const pairs = p.accountId ? matchTransfers([...live, ...existing.filter((e) => e.accountId !== p.accountId && !e.pairId)], accounts).filter((x) => live.includes(x.out) || live.includes(x.into)) : [];
  return { marked, errors, stats, pairs };
}

R.acts["csv-import"] = () => {
  const p = H.panel();
  if (!p?.rows) return false;
  const st = H.state();
  const hq = hqOf(st);
  const importId = `imp${Date.now().toString(36)}`;
  const { marked, stats, pairs } = prepareImport(st, p, importId);
  const keep = marked.filter((t) => !t.duplicate || !p.skipDup);
  if (keep.length > 0) H.leaveDemo?.(); // a first real import ends sample mode; while exploring, saveRecord keeps them as samples
  // matched pairs become transfers (or card payments), each pointing at the other; existing ones are updated too
  const ids = new Map(keep.map((t) => [t, newId("tx")]));
  const touched = [];
  if (p.pairs !== false) for (const pr of pairs) {
    const a = ids.get(pr.out) || pr.out.id, b = ids.get(pr.into) || pr.into.id;
    for (const [t, other] of [[pr.out, b], [pr.into, a]]) {
      if (ids.has(t)) Object.assign(t, { kind: pr.kind, pairId: other });
      else touched.push({ ...t, kind: pr.kind, pairId: other, _prevKind: t.kind });
    }
  }
  const saved = keep.map((t) => {
    const { duplicate, _refundOf, ...rec } = t;
    return saveRecord("txn", { ...rec, id: ids.get(t) }, { silent: true, quiet: true });
  });
  for (const t of touched) { const { _prevKind, ...rec } = t; saveRecord("txn", { ...rec, note: rec.note || `Matched by import ${importId}` }, { silent: true, quiet: true }); }
  // remember the columns for this bank's files, and what this import did (for the history and undo)
  const dates = keep.map((t) => t.date).sort();
  const acct = list(st, "account").find((a) => a.id === p.accountId);
  const mappings = p.sig ? { ...hq.wealth.mappings, [p.sig]: { name: acct?.name || p.fileName.replace(/\.csv$/i, ""), accountId: p.accountId || undefined, at: dates.at(-1), map: p.map } } : hq.wealth.mappings;
  const rec = { id: importId, file: p.fileName, at: new Date().toISOString(), accountId: p.accountId || undefined, n: saved.filter(Boolean).length, skipped: marked.length - keep.length, from: dates[0], to: dates.at(-1), rules: stats.rules, history: stats.history, transfers: p.pairs !== false ? pairs.length : 0, refunds: p.refunds !== false ? stats.refunds : 0 };
  if (!H.state().explore) saveHQ({ ...hq, wealth: { ...hq.wealth, mappings, imports: [...hq.wealth.imports, rec].slice(-30) } });
  Object.assign(p, { step: "done", added: keep.length, skipped: marked.length - keep.length, importId, matched: rec.transfers });
  H.render();
  return false;
};
R.acts["csv-undo"] = (el) => {
  const id = el.dataset.id;
  const ts = list(H.state(), "txn").filter((t) => t.importId === id);
  if (!ts.length) return false;
  if (!confirm(`Remove the ${plural(ts.length, "transaction")} from this import? Anything you edited since will go too.`)) return false;
  // one redraw, then the deletes go to the server one after another
  const st = H.state();
  const gone = new Set(ts.map((t) => t.id));
  // transactions this import matched as transfers go back to what they were
  for (const o of list(st, "txn").filter((t) => !gone.has(t.id) && t.pairId && gone.has(t.pairId))) {
    const { pairId, ...rest } = o;
    saveRecord("txn", R.hooks.txn({ ...rest, kind: o.amount < 0 ? "expense" : "income", note: o.note === `Matched by import ${id}` ? undefined : o.note }), { silent: true, quiet: true });
  }
  const hq = hqOf(st);
  if (hq.wealth.imports.some((x) => x.id === id) && !st.explore) saveHQ({ ...hq, wealth: { ...hq.wealth, imports: hq.wealth.imports.filter((x) => x.id !== id) } });
  st.library = { ...st.library, txns: (st.library.txns || []).filter((t) => !gone.has(t.id)) };
  const real = ts.filter((t) => !isDemo(t));
  if (real.length) H.commit(() => real.reduce((p, t) => p.then(() => H.api.deleteItem("txn", t.id)), Promise.resolve()));
  else H.render();
  H.closePanel?.();
  H.toast(`${plural(ts.length, "transaction")} removed`);
  return false;
};

/* ── Budget & bills ────────────────────────────────────────────────────── */

R.pages.budget = {
  title: "Budget & bills",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, c = cur(ctx);
    const m = isMonth(ctx.params?.m) ? ctx.params.m : k.slice(0, 7);
    const ref = m === k.slice(0, 7) ? k : monthEnd(`${m}-01`);
    const bv = budgetView(hq.wealth.budgets, scopedTxns(st), ref, moneyOpts(st));
    const editing = ctx.params?.edit === "1";
    const unbudgeted = Object.entries(bv.flow.byCat).filter(([cat, v]) => v > 0 && !bv.rows.some((r) => r.cat === cat)).sort((x, y) => y[1] - x[1]);
    const bills = list(st, "bill").filter((b) => b.status !== "cancelled").sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    const prev = prevMonth(`${m}-01`).slice(0, 7), next = addDays(monthEnd(`${m}-01`), 1).slice(0, 7);
    const cats = [...new Set([...hq.wealth.spend, ...Object.keys(bv.budget?.amounts || {})])];
    return `${header(ctx, { title: "Budget & bills", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="bill" data-preset='${esc(JSON.stringify({ status: "active", kind: "bill" }))}'>${icon("plus")}<span>Bill</span></button>` })}
    <div class="plan-bar"><div class="cal-nav"><button type="button" class="nav" data-act="bud-go" data-m="${prev}" aria-label="Previous month">‹</button><button type="button" class="nav" data-act="bud-go" data-m="${next}" aria-label="Next month">›</button><h2 class="cal-title">${monthLabel(`${m}-01`)}</h2></div></div>
    <div class="hq-cols">
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="pie">Budget</h2>${editing ? "" : `<button type="button" class="linkbtn" data-act="bud-edit">${bv.budget ? "Change" : "Set a budget"}</button>`}</div>
          ${editing ? `<form data-form="bud-save" data-m="${m}" class="bud-f"><p class="hint small">Monthly amounts by category. A change applies from ${monthLabel(`${m}-01`)} on; earlier months keep the budget they had.</p><ul>${cats.map((cat) => `<li><span>${esc(cat)}</span><span class="inp"><em class="pre">${esc(c)}</em><input type="text" inputmode="decimal" name="b:${esc(cat)}" value="${bv.budget?.amounts?.[cat] ?? ""}" placeholder="—" aria-label="${esc(cat)} budget"></span></li>`).join("")}</ul><div class="formfoot"><button type="button" class="btn ghost" data-act="bud-cancel">Cancel</button><button type="submit" class="btn primary">Save budget</button></div></form>`
            : bv.rows.length ? `<div class="hq-stats"><div class="hq-stat"><span class="hs-l">Spent in budgeted categories</span><b class="hs-v">${M(bv.spentInBudget, c)}</b><span class="hs-s">of ${M(bv.total, c)} planned</span></div><div class="hq-stat"><span class="hs-l">All spending</span><b class="hs-v">${M(bv.flow.spending, c)}</b><span class="hs-s">${bv.flow.exceptional ? `incl. ${M(bv.flow.exceptional, c)} one-off` : "calculated"}</span></div></div><ul class="bud">${bv.rows.map((r) => budRow(r, c)).join("")}</ul>${unbudgeted.length ? `<p class="hint small">Not budgeted: ${unbudgeted.map(([cat, v]) => `${esc(cat)} ${M(v, c)}`).join(" · ")}</p>` : ""}`
            : empty({ ico: "pie", title: "No budget for this month", text: "Set monthly amounts for the categories you care about. It's a plan to compare against, nothing more." })}
        </section>
      </div>
      <div class="col">
        ${section("Bills & subscriptions", bills.length ? `<ul class="rnlist">${bills.map((b) => {
          const due = b.due && b.recur && b.due < k ? nextAfter(b.recur, b.due, addDays(k, -1)) : b.due;
          return `<li class="rn"><button type="button" class="tbody" data-act="hq-edit" data-kind="bill" data-id="${esc(b.id)}"><b>${esc(b.name)}</b><span class="tmeta">${[b.kind, b.recur ? ruleText(b.recur, b.due) : "", b.autopay ? "autopay" : "", b.status === "paused" ? "paused" : ""].filter(Boolean).map(esc).join("<i>·</i>")}</span></button><span class="rn-d"><b>${b.amount ? M(b.amount, c) : "—"}</b><em>${due ? `due ${relDays(due, k)}` : "no date"}</em></span></li>`;
        }).join("")}</ul><p class="hint small">About ${M(monthlyCommitments(bills), c)} a month in recurring commitments (calculated from the amounts and schedules above).</p>`
          : empty({ ico: "receipt", title: "No bills tracked", text: "Rent, utilities, subscriptions, insurance and loan payments, with when each is due." }), { ico: "receipt" })}
        ${recurringCard(ctx)}
      </div>
    </div>`;
  },
};
R.acts["bud-go"] = (el) => { H.setRouteParams({ m: el.dataset.m }); return false; };
R.acts["bud-edit"] = () => { H.setRouteParams({ ...(H.ctx().params || {}), edit: "1" }); return false; };
R.acts["bud-cancel"] = () => { const p = { ...(H.ctx().params || {}) }; delete p.edit; H.setRouteParams(p); return false; };
R.forms["bud-save"] = (f) => {
  const hq = hqOf(H.state());
  const amounts = {};
  for (const el of f.elements) if (el.name?.startsWith("b:") && el.value.trim() !== "") { const n = Number(el.value.replace(/[^\d.]/g, "")); if (Number.isFinite(n) && n >= 0) amounts[el.name.slice(2)] = n; }
  const from = `${f.dataset.m}-01`;
  const budgets = [...hq.wealth.budgets.filter((b) => b.from !== from), { from, amounts }];
  saveHQ({ ...hq, wealth: { ...hq.wealth, budgets } });
  const p = { ...(H.ctx().params || {}) }; delete p.edit;
  H.setRouteParams(p);
  H.toast("Budget saved");
};

/* ── Savings goals ─────────────────────────────────────────────────────── */

R.pages.savings = {
  title: "Savings goals",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, c = cur(ctx);
    const accts = list(st, "account");
    const goals = list(st, "fgoal").sort((a, b) => ({ active: 0, paused: 1, done: 2 }[a.status] - { active: 0, paused: 1, done: 2 }[b.status]));
    return `${header(ctx, { title: "Savings goals", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="fgoal" data-preset='${esc(JSON.stringify({ status: "active", kind: "savings" }))}'>${icon("plus")}<span>Add a goal</span></button>` })}
    ${goals.length ? `<ul class="dlist">${goals.map((g) => {
      const p = goalProgress(g, accts, k);
      return `<li class="card sg">
        <div class="dc-h"><button type="button" class="linkish" data-act="hq-edit" data-kind="fgoal" data-id="${esc(g.id)}"><b>${esc(g.name)}</b></button>${g.status !== "active" ? chip(g.status, g.status === "done" ? "ok" : "") : g.deadline ? chip(`by ${shortDate(g.deadline)}`, "calm") : ""}</div>
        ${p.debt ? `<div class="sg-n"><b>${p.owed == null ? "—" : M(p.owed, c)}</b><span>left to pay${p.paid != null ? ` · ${M(p.paid, c)} of ${M(g.target, c)} paid off` : ` of ${M(g.target, c)}`}</span></div>`
          : `<div class="sg-n"><b>${p.current == null ? "—" : M(p.current, c)}</b><span>of ${M(g.target, c)}</span></div>`}
        ${p.debt ? bar(p.frac, g.name) : R.milestoneBar ? R.milestoneBar(g, p.current, k, c) : bar(p.frac, g.name)}
        <span class="dc-m">${p.basis ? `From ${esc(p.basis)}` : "Nothing recorded yet"}${p.needMonthly != null ? ` · ${M(p.needMonthly, c)} a month would ${p.debt ? "clear it" : "reach it"} by ${shortDate(g.deadline)} (calculated)` : ""}${g.monthly ? ` · planned ${M(g.monthly, c)} a month` : ""}</span>
        ${g.accountId ? "" : `<form class="mt-add" data-form="contrib-add" data-id="${esc(g.id)}"><span class="inp"><input type="date" name="date" value="${k}" max="${k}" aria-label="Date"></span><input name="amount" inputmode="decimal" placeholder="${p.debt ? "Amount paid off" : "Amount put aside"}" aria-label="${p.debt ? "Payment" : "Contribution"}"><button type="submit" class="btn sm">Record</button></form>`}
      </li>`;
    }).join("")}</ul>` : `<section class="card">${empty({ ico: "piggy", title: "No savings goals", text: "An emergency reserve, a trip, a purchase, a debt to clear. Link one to an account and it follows that balance; otherwise record what you put aside." })}</section>`}`;
  },
};
R.forms["contrib-add"] = (f) => {
  const g = byId(H.state(), "fgoal", f.dataset.id);
  const amount = Number(String(f.elements.amount.value).replace(/[^\d.-]/g, ""));
  if (!g || !f.elements.amount.value.trim() || !Number.isFinite(amount) || !amount) { H.toast("Type an amount"); return; }
  saveRecord("fgoal", { ...g, contributions: [...(g.contributions || []), { date: f.elements.date.value, amount }] }, { silent: true });
  H.toast("Recorded");
};

/* ── Scenarios ─────────────────────────────────────────────────────────── */

const SC_IDS = [["baseline", "Baseline", "#E7C56A"], ["conservative", "Conservative", "#9FB5CB"], ["alternative", "Alternative", "#72BBFF"]];
const SC_FIELDS = [
  ["start", "Savings and investments now", "money"], ["income", "Take-home income a month", "money"], ["business", "Business income to you a month", "money"],
  ["spending", "Spending a month", "money"], ["returnPct", "Yearly return", "%"], ["inflationPct", "Inflation", "%"], ["years", "Years", "n"],
  ["purchase", "A major purchase", "money"], ["purchaseYear", "In year", "n"], ["debt", "Debt now", "money"], ["debtRatePct", "Debt interest", "%"], ["debtPayment", "Debt payment a month", "money"],
];
/** Starting numbers: from what you recorded (labelled so), then your saved changes on top. */
function scenarioDefaults(st, k) {
  const accts = scopedAccounts(st), c = hqOf(st).wealth.currency, fx = hqOf(st).wealth.fx;
  const invested = netWorth(accts.filter((a) => !a.exclude && ["investment", "retirement", "savings", "checking", "cash"].includes(a.type)), k, c, fx);
  const owed = netWorth(accts.filter((a) => LIABILITY.has(a.type)), k, c, fx);
  const known = monthlyFlow(scopedTxns(st), k, 4, moneyOpts(st)).filter((m) => m.n && !m.partial).slice(-3);
  const avg = (f) => (known.length ? Math.round(known.reduce((n, m) => n + f(m), 0) / known.length / 10) * 10 : 0);
  const biz = list(st, "bizmetric").filter((b) => b.metric === "owner-pay" && b.value).sort((a, b) => b.period.localeCompare(a.period))[0];
  const base = { start: Math.round(invested.total || 0), income: avg((m) => m.income), business: biz ? biz.value : 0, spending: avg((m) => m.spending), returnPct: 5, inflationPct: 2.5, years: 20, purchase: 0, purchaseYear: 0, debt: Math.round(Math.abs(owed.liabilities || 0)), debtRatePct: 0, debtPayment: 0 };
  return { base, from: { months: known.length, invested: invested.counted, owed: owed.counted, biz: !!biz } };
}
function scenariosOf(st, k) {
  const { base, from } = scenarioDefaults(st, k);
  const saved = hqOf(st).wealth.scenarios || {};
  const cons = { ...base, returnPct: 3, inflationPct: 3.5, spending: Math.round(base.spending * 1.05) };
  return { list: { baseline: { ...base, ...saved.baseline }, conservative: { ...cons, ...saved.conservative }, alternative: { ...base, ...saved.alternative } }, from, saved: !!hqOf(st).wealth.scenarios };
}
function compareOut(sc, c) {
  const res = SC_IDS.map(([id, name, col]) => ({ id, name, col, r: projectPlan(sc[id]), s: sc[id] }));
  const years = Math.max(...res.map((x) => x.r.points.length - 1));
  const W = 640, H2 = 190, pad = 10;
  const vals = res.flatMap((x) => x.r.points.map((p) => p.real));
  const hi = Math.max(1, ...vals), lo = Math.min(0, ...vals);
  const X = (y) => pad + (y / years) * (W - pad * 2), Y = (v) => pad + (1 - (v - lo) / (hi - lo || 1)) * (H2 - pad * 2);
  const marks = [1, 5, 10, 20, 30].filter((y) => y <= years);
  return `<svg class="wchart sc" viewBox="0 0 ${W} ${H2}" preserveAspectRatio="none" role="img" aria-label="Net position in today's money over ${years} years for three scenarios">
      ${lo < 0 ? `<line x1="${pad}" x2="${W - pad}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line3)" stroke-dasharray="3 4"/>` : ""}
      ${res.map((x) => `<path d="${x.r.points.map((p, i) => `${i ? "L" : "M"}${X(p.y).toFixed(1)} ${Y(p.real).toFixed(1)}`).join(" ")}" fill="none" stroke="${x.col}" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join("")}
    </svg>
    <ul class="glegend">${res.map((x) => `<li style="--ec:${x.col}">${x.name}</li>`).join("")}</ul>
    <div class="sc-cmp"><table><thead><tr><th></th>${res.map((x) => `<th style="--ec:${x.col}">${x.name}</th>`).join("")}</tr></thead><tbody>
      ${marks.map((y) => `<tr><th>${plural(y, "year")}</th>${res.map((x) => { const p = x.r.points[Math.min(y, x.r.points.length - 1)]; return `<td><b>${M(p.real, c)}</b><em>${M(p.net, c)} before inflation</em></td>`; }).join("")}</tr>`).join("")}
      <tr><th>Debt-free</th>${res.map((x) => `<td>${x.s.debt > 0 ? (x.r.debtFreeYear != null ? `in about ${plural(x.r.debtFreeYear, "year")}` : "not within the years shown") : "no debt entered"}</td>`).join("")}</tr>
      <tr><th>Lowest savings</th>${res.map((x) => `<td class="${x.r.lowest < 0 ? "neg" : ""}">${M(x.r.lowest, c)}${x.r.lowest < 0 ? "<em>runs out at some point</em>" : ""}</td>`).join("")}</tr>
    </tbody></table></div>`;
}

R.pages.scenarios = {
  title: "Scenarios",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, c = cur(ctx);
    const { list: sc, from, saved } = scenariosOf(st, k);
    const field = (id, [key, label, kind]) => `<label class="field"><span>${label}</span><span class="inp">${kind === "money" ? `<em class="pre">${esc(c)}</em>` : ""}<input type="number" name="${id}.${key}" value="${sc[id][key] ?? ""}" step="${kind === "%" ? "0.1" : kind === "n" ? "1" : "10"}"${kind === "n" ? ' min="0" max="60"' : ""}>${kind === "%" ? "<em>%</em>" : ""}</span></label>`;
    return `${header(ctx, { title: "Scenarios", sub: "Compare a few what-ifs side by side. Hypothetical, from numbers you choose: not a forecast, not advice, and nothing is acted on." })}
    <section class="card"><div class="cardhead"><h2 data-ico="trend">Net position, in today's money</h2></div><div data-scenario-out>${compareOut(sc, c)}</div>
      <p class="hint small">Savings earn the return monthly; debt accrues its interest and gets its payment; whatever income is left after spending and the payment is saved (or drawn from savings). Real life is lumpier than this.</p></section>
    <form class="sc-grid" data-scenario>${SC_IDS.map(([id, name, col]) => `<section class="card sc-col" style="--ec:${col}"><div class="cardhead"><h2>${name}</h2></div><div class="hq-fields">${SC_FIELDS.map((f) => field(id, f)).join("")}</div></section>`).join("")}</form>
    <p class="hint small">${saved ? "Your numbers are saved with your settings, and you can change any of them." : "Starting numbers:"} ${[from.months ? `income and spending averaged over your last ${plural(from.months, "complete month")} of transactions` : "no complete month of transactions yet, so income and spending start empty", from.invested ? "savings from balances you recorded" : "", from.owed ? "debt from your card and loan balances" : "", from.biz ? "business income from your latest owner-pay figure" : ""].filter(Boolean).join("; ")}. Conservative starts with a lower return, higher inflation and 5% more spending. <button type="button" class="linkbtn" data-act="sc-reset">Start again from your records</button></p>`;
  },
  mount: (view) => {
    const f = view.querySelector("[data-scenario]"), out = view.querySelector("[data-scenario-out]");
    if (!f || !out) return;
    let t = null;
    f.addEventListener("input", () => {
      const st = H.state(), c = hqOf(st).wealth.currency;
      const sc = {};
      for (const [id] of SC_IDS) { sc[id] = {}; for (const [key] of SC_FIELDS) { const v = f.elements[`${id}.${key}`]?.value; if (v !== "" && v != null) sc[id][key] = Number(v); } }
      out.innerHTML = compareOut({ ...scenariosOf(st, H.ctx().today).list, ...Object.fromEntries(Object.entries(sc).map(([id, v]) => [id, { ...scenariosOf(st, H.ctx().today).list[id], ...v }])) }, c);
      // saved quietly a moment after you stop typing (your assumptions, kept with your settings)
      clearTimeout(t);
      t = setTimeout(() => { const hq = hqOf(H.state()); hq.wealth = { ...hq.wealth, scenarios: sc }; H.state().hq = hq; H.deliver(() => H.api.putHQ(H.state().hq)); }, 900);
    });
  },
};
R.acts["sc-reset"] = () => { const hq = hqOf(H.state()); saveHQ({ ...hq, wealth: { ...hq.wealth, scenarios: null } }); return false; };

export { isDemo, patchRecord, LIQUID_TYPES, scopedAccounts, scopedTxns };
