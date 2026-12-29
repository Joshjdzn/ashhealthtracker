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
import { R, H, list, byId, saveRecord, patchRecord, isDemo } from "./registry.js";
import { hqOf } from "./records.js";
import { balanceOn, netWorth, netWorthSeries, cashFlow, flowOf, monthStart, monthEnd, prevMonth, budgetFor, budgetView, billsSoon, monthlyCommitments, goalProgress, project, yearsToIndependence, LIABILITY, LIQUID_TYPES, txnHash, STALE_DAYS } from "./wealth.js";
import { parseCSV, guessMapping, guessDateOrder, toTxns, markDuplicates } from "./csv.js";
import { addDays, daysBetween, isKey, nextAfter, ruleText } from "./recur.js";
import { saveHQ } from "./overview.js";

const cur = (ctx) => hqOf(ctx.state).wealth.currency;
const M = (v, c, o) => money(v, c, { cents: false, ...o });
const monthLabel = (k) => `${MO_LONG[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
const isMonth = (m) => /^\d{4}-\d{2}$/.test(m || "");
const GROUPS = [["Cash", ["checking", "savings", "cash"]], ["Investments", ["investment", "retirement"]], ["Credit & loans", ["credit", "loan"]], ["Other", ["asset", "liability"]]];

/** A small line chart of month-end values; gaps where nothing was recorded. */
function lineChart(points, { h = 120, fmt = (v) => v } = {}) {
  const vals = points.filter((p) => p.v != null).map((p) => p.v);
  if (vals.length < 2) return `<p class="hint small">The trend appears once there are balances from at least two months.</p>`;
  const W = 600, pad = 6;
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || Math.abs(hi) || 1;
  const x = (i) => pad + (i / (points.length - 1)) * (W - pad * 2);
  const y = (v) => pad + (1 - (v - lo) / span) * (h - pad * 2);
  let d = "", open = false;
  points.forEach((p, i) => { if (p.v == null) { open = false; return; } d += `${open ? "L" : "M"}${x(i).toFixed(1)} ${y(p.v).toFixed(1)} `; open = true; });
  const last = [...points].reverse().find((p) => p.v != null);
  const li = points.lastIndexOf(last);
  return `<svg class="wchart" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" role="img" aria-label="Trend from ${esc(fmt(vals[0]))} to ${esc(fmt(last.v))}">
    <path d="${d}" fill="none" stroke="var(--acc)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${x(li)}" cy="${y(last.v)}" r="3.5" fill="var(--acc)"/>
  </svg><div class="wchart-x">${points.filter((_, i) => i === 0 || i === points.length - 1 || i === Math.floor(points.length / 2)).map((p) => `<span>${MO[Number(p.k.slice(5, 7)) - 1]}</span>`).join("")}</div>`;
}

/* ── Dashboard ─────────────────────────────────────────────────────────── */

R.pages.wealth = {
  title: "Wealth",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, c = cur(ctx);
    const accts = list(st, "account");
    const nw = netWorth(accts, k, c, hq.wealth.fx);
    const series = netWorthSeries(accts, k, 12, c, hq.wealth.fx);
    const mo = moneyOpts(st);
    const flow = cashFlow(list(st, "txn"), monthStart(k), k, mo);
    const last = cashFlow(list(st, "txn"), prevMonth(k), monthEnd(prevMonth(k)), mo);
    const bv = budgetView(hq.wealth.budgets, list(st, "txn"), k, mo);
    const bills = billsSoon(list(st, "bill"), k, 14);
    const goals = list(st, "fgoal").filter((g) => g.status === "active");
    const stale = accts.filter((a) => !a.exclude && (!balanceOn(a, k) || daysBetween(balanceOn(a, k).date, k) > 45));
    const biz = list(st, "bizmetric").sort((a, b) => b.period.localeCompare(a.period));
    return `${header(ctx, { title: "Wealth", sub: `${icon("lock")} From balances and transactions you record or import. Left out of the off-site backup link unless you allow it.`, actions: `<button type="button" class="btn" data-act="csv-open">${icon("upload")}<span>Import CSV</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="txn" data-preset='${esc(JSON.stringify({ kind: "expense", date: k }))}'>${icon("plus")}<span>Transaction</span></button>` })}
    ${accts.length ? `<section class="card nw">
      <div class="nw-l">
        <span class="hs-l">Net worth <em class="calc">calculated</em></span>
        <b class="nw-v">${nw.asOf ? M(nw.total, c) : "—"}</b>
        <span class="hs-s">${nw.asOf ? `from balances recorded ${nw.oldest && nw.oldest !== nw.asOf ? `${shortDate(nw.oldest)} to ${shortDate(nw.asOf)}` : `up to ${shortDate(nw.asOf)}`}` : "no balances recorded yet"}${nw.missing.length ? ` · incomplete: ${plural(nw.missing.length, "account")} left out (${[nw.missing.length - nw.noRate.length ? "no balance" : "", nw.noRate.length ? `no ${[...new Set(nw.noRate.map((x) => x.currency))].join("/")} exchange rate` : ""].filter(Boolean).join(", ")})` : ""}${nw.stale.length ? ` · ${plural(nw.stale.length, "balance")} older than ${STALE_DAYS} days` : ""}${nw.converted.length ? ` · ${plural(nw.converted.length, "account")} converted at rates you entered` : ""}</span>
        <div class="nw-split"><div><span>Assets</span><b>${M(nw.assets, c)}</b></div><div><span>Liabilities</span><b>${M(nw.liabilities, c)}</b></div><div><span>Liquid</span><b>${M(nw.liquid, c)}</b></div></div>
      </div>
      <div class="nw-r">${lineChart(series, { fmt: (v) => M(v, c) })}</div>
    </section>` : `<section class="card">${empty({ ico: "wallet", title: "Start with your accounts", text: "Add your accounts and today's balances by hand: checking, savings, cards, investments, loans. Ash HQ never asks for bank passwords. Transactions can come from a CSV your bank exports.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="account">${icon("plus")}<span>Add an account</span></button>` })}</section>`}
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
    const row = (a) => {
      const b = balanceOn(a, k);
      const v = b ? (LIABILITY.has(a.type) ? -Math.abs(b.amount) : b.amount) : null;
      const age = b ? daysBetween(b.date, k) : null;
      const hist = [...(a.balances || [])].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 4);
      return `<li class="acct">
        <button type="button" class="acct-h linkish" data-act="hq-edit" data-kind="account" data-id="${esc(a.id)}"><b>${esc(a.name)}</b><span>${[a.institution, a.last4 ? `…${a.last4}` : "", a.currency && a.currency !== c ? a.currency : "", a.exclude ? "left out of net worth" : ""].filter(Boolean).map(esc).join(" · ")}</span></button>
        <span class="acct-v"><b class="${v != null && v < 0 ? "neg" : ""}">${v == null ? "—" : money(v, a.currency || c)}</b><em class="${age > 45 ? "late" : ""}">${b ? `recorded ${age === 0 ? "today" : relDays(b.date, k)}` : "no balance yet"}</em></span>
        <form class="acct-upd" data-form="bal-add" data-id="${esc(a.id)}"><span class="inp"><input type="date" name="date" value="${k}" max="${k}" aria-label="Balance date"></span><span class="inp"><input type="text" inputmode="decimal" name="amount" placeholder="Balance" aria-label="Balance on that date"></span><button type="submit" class="btn sm">Record</button></form>
        ${hist.length > 1 ? `<span class="acct-hist">${hist.map((h) => `${shortDate(h.date)} ${money(h.amount, a.currency || c, { cents: false })}`).join(" · ")}</span>` : ""}
      </li>`;
    };
    return `${header(ctx, { title: "Accounts", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="account">${icon("plus")}<span>Add an account</span></button>` })}
    ${accts.length ? GROUPS.map(([g, types]) => { const as = accts.filter((a) => types.includes(a.type)); if (!as.length) return ""; const gt = netWorth(as, k, c, hq.wealth.fx); return `<section class="card acct-g"><div class="cardhead"><h2 data-ico="wallet">${g}</h2><span class="hs-s">${gt.counted ? M(gt.total, c) : "—"}${gt.missing.length ? ` <em class="calc" title="${esc(`${plural(gt.missing.length, "account")} without a balance or an exchange rate aren't in this total`)}">incomplete</em>` : ""}</span></div><ul class="accts">${as.map(row).join("")}</ul></section>`; }).join("")
      : `<section class="card">${empty({ ico: "wallet", title: "No accounts yet", text: "Add each account with today's balance. Update balances whenever you check them; Ash HQ keeps the history and uses the latest one on or before any date." })}</section>`}
    <section class="card conn">
      <div class="cardhead"><h2 data-ico="link">Bank connections</h2>${chip("Not connected", "calm")}</div>
      <p>Accounts here are <b>manual</b>: balances you record and CSV files you import. Nothing is connected to a bank, and Ash HQ never asks for your bank login.</p>
      <p class="hint small">A read-only connection would need an aggregation service (most are paid) and your go-ahead. It isn't set up, so nothing on this page pretends to sync.</p>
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
    const acctF = ctx.params?.a || "", catF = ctx.params?.c || "", q = (ctx.params?.q || "").toLowerCase();
    const accts = list(st, "account");
    let tx = list(st, "txn").filter((t) => t.date >= a && t.date <= z);
    const flow = cashFlow(tx, a, z, moneyOpts(st));
    if (acctF) tx = tx.filter((t) => t.accountId === acctF || t.toAccountId === acctF);
    if (catF) tx = tx.filter((t) => (t.category || "Uncategorised") === catF);
    if (q) tx = tx.filter((t) => `${t.merchant || ""} ${t.note || ""} ${t.category || ""}`.toLowerCase().includes(q));
    tx.sort((x, y) => y.date.localeCompare(x.date) || (y.createdAt || "").localeCompare(x.createdAt || ""));
    const days = [...new Set(tx.map((t) => t.date))];
    const cats = Object.entries(flow.byCat).sort((x, y) => y[1] - x[1]);
    const imports = [...new Set(list(st, "txn").filter((t) => t.importId).map((t) => t.importId))].map((id) => { const ts = list(st, "txn").filter((t) => t.importId === id); return { id, n: ts.length, at: ts[0]?.createdAt }; }).sort((x, y) => (y.at || "").localeCompare(x.at || "")).slice(0, 4);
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
            <span class="hs-s">${plural(tx.length, "transaction")}</span>
          </div>
          ${tx.length ? days.map((d) => `<h3 class="txd">${dateText(d, k)}</h3><ul class="txl">${tx.filter((t) => t.date === d).map((t) => {
            const f = flowOf(t);
            const counted = f.in || f.out;
            return `<li><button type="button" class="tx${counted ? "" : " nc"}" data-act="hq-edit" data-kind="txn" data-id="${esc(t.id)}">
              <span class="tx-b"><b>${esc(t.merchant || t.category || "Transaction")}</b><span>${[t.category || (counted ? "Uncategorised" : ""), KL[t.kind], accts.find((x) => x.id === t.accountId)?.name, t.exceptional ? "one-off" : "", t.importId ? "imported" : ""].filter(Boolean).map(esc).join(" · ")}</span></span>
              <span class="tx-a ${t.amount > 0 ? "pos" : ""}">${money(t.amount, c, { sign: true })}</span>
            </button></li>`;
          }).join("")}</ul>`).join("")
            : empty({ ico: "receipt", title: q || acctF || catF ? "Nothing matches" : "No transactions this month", text: q || acctF || catF ? "Try another filter." : "Import a CSV export from your bank or card, or add one by hand." })}
        </section>
      </div>
      <div class="col">
        ${section("The month", flow.n ? `<div class="hq-stats"><div class="hq-stat"><span class="hs-l">In</span><b class="hs-v">${M(flow.income, c)}</b></div><div class="hq-stat"><span class="hs-l">Out</span><b class="hs-v">${M(flow.spending, c)}</b><span class="hs-s">${flow.exceptional ? `${M(flow.usual, c)} usual · ${M(flow.exceptional, c)} one-off` : ""}</span></div></div>
          <ul class="catlist">${cats.map(([cat, v]) => `<li><button type="button" class="linkish" data-act="tx-cat" data-c="${esc(cat)}">${esc(cat)}</button>${bar(flow.spending ? Math.max(0, v) / flow.spending : null, "")}<b>${M(v, c)}</b></li>`).join("")}</ul>
          <p class="hint small">Spending by category, calculated. Transfers and card payments are left out; refunds reduce it.</p>` : `<p class="hint">Nothing recorded this month.</p>`, { ico: "pie" })}
        ${imports.length ? section("Recent imports", `<ul class="hq-list">${imports.map((im) => `<li class="hq-row"><span class="rt"><b>${plural(im.n, "transaction")}</b><span>${im.at ? `imported ${relDays(im.at.slice(0, 10), k)}` : ""}</span></span><button type="button" class="btn sm ghost" data-act="csv-undo" data-id="${esc(im.id)}">Undo import</button></li>`).join("")}</ul>`, { ico: "upload" }) : ""}
      </div>
    </div>`;
  },
  mount: (view) => {
    view.querySelector("[data-tx-filter]")?.addEventListener("change", (e) => {
      H.setRouteParams({ ...(H.ctx().params || {}), a: e.target.value });
    });
  },
};
R.acts["tx-go"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), m: el.dataset.m }); return false; };
R.acts["tx-cat"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), c: el.dataset.c }); return false; };
R.forms["tx-search"] = (f) => { H.setRouteParams({ ...(H.ctx().params || {}), q: f.elements.q.value.trim() }); };

/* the kind decides the sign: an expense is money out, income money in */
R.hooks.txn = (rec) => {
  const out = { ...rec };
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
  if (p.step === "done") return `<div class="qk csv">${head}<p>${plural(p.added, "transaction")} imported${p.skipped ? `, ${plural(p.skipped, "duplicate")} skipped` : ""}.</p><div class="med-acts"><button type="button" class="btn ghost" data-act="csv-undo" data-id="${esc(p.importId)}">Undo this import</button><button type="button" class="btn primary" data-close>Done</button></div></div>`;
  if (p.step === "file" || !p.rows) {
    return `<div class="qk csv">${head}
      <p class="hint">Export transactions from your bank or card's website as CSV, then choose the file. Nothing is uploaded anywhere except your own Ash HQ, and only after you confirm.</p>
      <label class="field wide"><span>Account they belong to</span><span class="inp"><select data-csv-acct><option value="">—</option>${accts.map((a) => `<option value="${esc(a.id)}"${a.id === p.accountId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></span></label>
      <label class="btn primary csv-pick">${icon("upload")}<span>Choose a CSV file</span><input type="file" accept=".csv,text/csv" data-csv-file hidden></label>
      ${accts.length ? "" : `<p class="hint small">Tip: add the account first so duplicates can be spotted per account.</p>`}
    </div>`;
  }
  const map = p.map;
  const header = map.header ? p.rows[0] : p.rows[0].map((_, i) => `Column ${i + 1}`);
  const { txns, errors } = toTxns(p.rows, map, { accountId: p.accountId || undefined, importId: "preview" });
  const marked = markDuplicates(txns, list(ctx.state, "txn"));
  const dups = marked.filter((t) => t.duplicate).length;
  const sel = (key, label, optional) => `<label class="field"><span>${label}</span><span class="inp"><select data-csv-map="${key}">${optional ? `<option value="">—</option>` : ""}${header.map((h, i) => `<option value="${i}"${map[key] === i ? " selected" : ""}>${esc(h || `Column ${i + 1}`)}</option>`).join("")}</select></span></label>`;
  const out = marked.filter((t) => !t.duplicate || !p.skipDup);
  return `<div class="qk csv">${head}
    <p class="hint small">${esc(p.fileName)} · ${plural(p.rows.length - (map.header ? 1 : 0), "row")}. Check the columns, then the preview.</p>
    <div class="hq-fields csv-map">
      ${sel("date", "Date")}
      <label class="field"><span>Date order</span><span class="inp"><select data-csv-map="order">${[["ymd", "Year-month-day"], ["mdy", "Month/day/year"], ["dmy", "Day/month/year"]].map(([v, l]) => `<option value="${v}"${map.order === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      ${map.amount != null || (map.debit == null && map.credit == null) ? sel("amount", "Amount") : `${sel("debit", "Money out", true)}${sel("credit", "Money in", true)}`}
      ${sel("merchant", "Description", true)}
      ${sel("category", "Category (optional)", true)}
      <label class="field"><span>Amounts</span><span class="inp"><select data-csv-map="layout"><option value="signed"${map.amount != null && !map.outIsPositive ? " selected" : ""}>One column, money out negative</option><option value="positive"${map.amount != null && map.outIsPositive ? " selected" : ""}>One column, spending shown positive</option><option value="split"${map.amount == null ? " selected" : ""}>Separate in and out columns</option></select></span></label>
    </div>
    <div class="csv-opts"><label class="chk"><input type="checkbox" data-csv-opt="header"${map.header ? " checked" : ""}><i></i>First row is headings</label><label class="chk"><input type="checkbox" data-csv-opt="decimalComma"${map.decimalComma ? " checked" : ""}><i></i>Decimal comma (12,50)</label>${dups ? `<label class="chk"><input type="checkbox" data-csv-opt="skipDup"${p.skipDup ? " checked" : ""}><i></i>Skip ${plural(dups, "likely duplicate")}</label>` : ""}</div>
    <div class="csv-prev"><table><thead><tr><th>Date</th><th>Description</th><th>Kind</th><th class="r">Amount</th></tr></thead><tbody>
      ${marked.slice(0, 40).map((t) => `<tr class="${t.duplicate ? "dup" : ""}${t.kind === "transfer" || t.kind === "payment" ? " nc" : ""}"><td>${shortDate(t.date)} ${t.date.slice(0, 4)}</td><td>${esc(t.merchant)}${t.duplicate ? ` <em>already recorded</em>` : ""}</td><td>${t.kind === "payment" ? "card payment" : t.kind}</td><td class="r">${money(t.amount, c, { sign: true })}</td></tr>`).join("")}
    </tbody></table>${marked.length > 40 ? `<p class="hint small">…and ${marked.length - 40} more.</p>` : ""}</div>
    ${errors.length ? `<p class="hint small warnline">${plural(errors.length, "row")} can't be read and will be left out: ${errors.slice(0, 3).map((e) => `row ${e.row} (${e.why})`).join(", ")}${errors.length > 3 ? "…" : ""}</p>` : ""}
    <p class="hint small">Transfers and card payments are suggested from the description and are never counted as spending. You can change any transaction after importing.</p>
    <div class="formfoot"><button type="button" class="btn ghost" data-act="csv-back">Choose another file</button><button type="button" class="btn primary" data-act="csv-import"${out.length ? "" : " disabled"}>Import ${plural(out.length, "transaction")}</button></div>
  </div>`;
};

document.addEventListener("change", async (e) => {
  const p = H?.panel?.();
  if (!p || p.kind !== "csv") return;
  const t = e.target;
  if (t.matches("[data-csv-acct]")) { p.accountId = t.value; return; }
  if (t.matches("[data-csv-file]") && t.files?.[0]) {
    const file = t.files[0];
    if (file.size > 10e6) { H.toast("That file is over 10 MB: export a shorter date range."); return; }
    const rows = parseCSV(await file.text());
    if (rows.length < 2) { H.toast("That file doesn't look like a CSV with transactions."); return; }
    const g = guessMapping(rows[0]);
    const headerRow = g.date != null && (g.amount != null || g.debit != null || g.credit != null);
    const map = headerRow ? g : { date: 0, amount: 1, merchant: 2, category: null, debit: null, credit: null };
    map.header = headerRow;
    map.order = guessDateOrder(rows.slice(headerRow ? 1 : 0, 60).map((r) => r[map.date]));
    map.outIsPositive = false;
    map.decimalComma = false;
    Object.assign(p, { step: "map", rows: rows.slice(0, 5001), map, fileName: file.name, skipDup: true });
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
    if (key === "skipDup") p.skipDup = t.checked; else p.map[key] = t.checked;
    H.refreshPanel();
  }
});
R.acts["csv-back"] = () => { const p = H.panel(); if (p) { Object.assign(p, { step: "file", rows: null }); H.refreshPanel(); } return false; };
R.acts["csv-import"] = () => {
  const p = H.panel();
  if (!p?.rows) return false;
  const st = H.state();
  const importId = `imp${Date.now().toString(36)}`;
  const { txns } = toTxns(p.rows, p.map, { accountId: p.accountId || undefined, importId });
  const marked = markDuplicates(txns, list(st, "txn"));
  const keep = marked.filter((t) => !t.duplicate || !p.skipDup);
  if (keep.length > 0) H.leaveDemo?.(); // a first real import ends sample mode; while exploring, saveRecord keeps them as samples
  keep.forEach((t) => {
    const { duplicate, ...rec } = t;
    saveRecord("txn", rec, { silent: true, quiet: true });
  });
  Object.assign(p, { step: "done", added: keep.length, skipped: marked.length - keep.length, importId });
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
    const bv = budgetView(hq.wealth.budgets, list(st, "txn"), ref, moneyOpts(st));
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
        ${bar(p.frac, g.name)}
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

function scenarioResults(v, c) {
  const pts = project(v);
  const at = (y) => pts.find((p) => p.y === y);
  const ind = v.expenses > 0 ? yearsToIndependence({ start: v.start, monthly: v.monthly, rate: v.rate, inflation: v.inflation, annualExpenses: v.expenses, withdrawal: v.withdrawal }) : null;
  const W = 600, H2 = 160, pad = 8;
  const hi = Math.max(1, ...pts.map((p) => p.nominal));
  const x = (y) => pad + (y / v.years) * (W - pad * 2);
  const y = (val) => pad + (1 - val / hi) * (H2 - pad * 2);
  const path = (key) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.y).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(" ");
  return `<svg class="wchart sc" viewBox="0 0 ${W} ${H2}" preserveAspectRatio="none" role="img" aria-label="Projection over ${v.years} years">
      <path d="${path("nominal")}" fill="none" stroke="var(--t3)" stroke-width="1.5" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>
      <path d="${path("real")}" fill="none" stroke="var(--acc)" stroke-width="2" vector-effect="non-scaling-stroke"/>
    </svg>
    <ul class="glegend"><li style="--ec:var(--acc)">In today's money</li><li style="--ec:var(--t3)">Before inflation</li></ul>
    <div class="sc-t">${[5, 10, 20, 30].filter((yy) => yy <= v.years).map((yy) => `<div><span>${yy} years</span><b>${M(at(yy).real, c)}</b><em>${M(at(yy).nominal, c)} before inflation</em></div>`).join("")}</div>
    ${ind ? `<p class="sc-ind">${ind.years == null ? `At these numbers, savings don't reach ${M(ind.need, c)} (expenses ÷ ${v.withdrawal}%) within 80 years.` : `At these numbers, savings reach ${M(ind.need, c)} (expenses ÷ ${v.withdrawal}%) in about <b>${plural(ind.years, "year")}</b>.`}</p>` : ""}`;
}
const readScenario = (f) => {
  const n = (k, d) => { const x = Number(f.elements[k]?.value); return Number.isFinite(x) ? x : d; };
  return { start: Math.max(0, n("start", 0)), monthly: n("monthly", 0), rate: Math.max(-20, Math.min(30, n("rate", 5))), inflation: Math.max(0, Math.min(20, n("inflation", 2.5))), years: Math.max(1, Math.min(60, Math.round(n("years", 20)))), expenses: Math.max(0, n("expenses", 0)), withdrawal: Math.max(0.5, Math.min(10, n("withdrawal", 4))) };
};

R.pages.scenarios = {
  title: "Scenarios",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, c = cur(ctx);
    const nw = netWorth(list(st, "account"), k, c, hq.wealth.fx);
    const invested = list(st, "account").filter((a) => !a.exclude && ["investment", "retirement", "savings"].includes(a.type)).reduce((s, a) => { const b = balanceOn(a, k); return s + (b ? b.amount : 0); }, 0);
    const flow3 = cashFlow(list(st, "txn"), monthStart(prevMonth(prevMonth(k))), monthEnd(prevMonth(k)), moneyOpts(st));
    const avgNet = flow3.n ? Math.max(0, Math.round(flow3.net / 2 / 50) * 50) : 0;
    const v = { start: Math.round(invested || 0), monthly: avgNet, rate: 5, inflation: 2.5, years: 20, expenses: 0, withdrawal: 4 };
    return `${header(ctx, { title: "Scenarios", sub: "What-if projections from numbers you choose. Hypothetical, not a forecast and not advice; nothing here is saved or acted on." })}
    <div class="hq-cols">
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="sliders">Your assumptions</h2></div>
          <form class="sc-f" data-scenario>
            <div class="hq-fields">
              <label class="field"><span>Starting amount</span><span class="inp"><em class="pre">${esc(c)}</em><input type="number" name="start" value="${v.start}" step="100"></span><em class="fh">Prefilled: savings and investment balances you recorded (${M(invested, c)})</em></label>
              <label class="field"><span>Added each month</span><span class="inp"><em class="pre">${esc(c)}</em><input type="number" name="monthly" value="${v.monthly}" step="50"></span><em class="fh">${flow3.n ? `Prefilled: half your average net cash flow over the last two months` : "Your choice"}</em></label>
              <label class="field"><span>Yearly return</span><span class="inp"><input type="number" name="rate" value="${v.rate}" step="0.5"><em>%</em></span></label>
              <label class="field"><span>Inflation</span><span class="inp"><input type="number" name="inflation" value="${v.inflation}" step="0.1"><em>%</em></span></label>
              <label class="field"><span>Years</span><span class="inp"><input type="number" name="years" value="${v.years}" min="1" max="60"></span></label>
              <label class="field"><span>Yearly expenses (optional)</span><span class="inp"><em class="pre">${esc(c)}</em><input type="number" name="expenses" value="" step="1000" placeholder="for an independence estimate"></span></label>
              <label class="field"><span>Withdrawal rate</span><span class="inp"><input type="number" name="withdrawal" value="${v.withdrawal}" step="0.25"><em>%</em></span></label>
            </div>
          </form>
          <p class="hint small">Change any number and the projection updates. Returns are never steady in real life; treat this as a way to compare choices.</p>
        </section>
      </div>
      <div class="col"><section class="card"><div class="cardhead"><h2 data-ico="trend">Projection</h2></div><div data-scenario-out>${scenarioResults(v, c)}</div></section></div>
    </div>
    ${nw.asOf ? `<p class="hint small">For reference: net worth ${M(nw.total, c)} from recorded balances (calculated).</p>` : ""}`;
  },
  mount: (view) => {
    const f = view.querySelector("[data-scenario]"), out = view.querySelector("[data-scenario-out]");
    if (!f || !out) return;
    const c = hqOf(H.state()).wealth.currency;
    f.addEventListener("input", () => { out.innerHTML = scenarioResults(readScenario(f), c); });
  },
};

export { isDemo, patchRecord, LIQUID_TYPES };
