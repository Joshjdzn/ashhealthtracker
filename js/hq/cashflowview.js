/* ──────────────────────────────────────────────────────────────────────────
   Cash flow (#/cashflow): money in and out by month, as a chart you can
   question. Pick the range and the accounts; pick a month to see where it
   went, by category, against your usual month; open a category to see its
   transactions. Recurring charges sit beside it.

   Only what's recorded or imported is shown. Transfers and card payments
   aren't spending (wealth.js flowOf), months with nothing recorded are gaps
   (never zero), the current month is marked as partial, and other
   currencies without a rate are left out and said so.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, empty, money, plural, shortDate, MO } from "./kit.js";
import { R, H, list } from "./registry.js";
import { hqOf } from "./records.js";
import { cashFlow, monthStart, monthEnd } from "./wealth.js";
import { monthlyFlow, detectRecurring } from "./wealthintel.js";
import { tip } from "../charts.js";
import { flowSplit, emergencyFund, incomeSources, largePurchases } from "./wealth3.js";
import { txnCurrency } from "./wealth.js";

const M = (v, c, o) => money(v, c, { cents: false, ...o });
const isMonth = (v) => /^\d{4}-\d{2}$/.test(v || "");
const monthName = (m) => `${MO[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

R.pages.cashflow = {
  title: "Cash flow",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, c = hq.wealth.currency;
    const accounts = list(st, "account").filter((a) => hq.wealth.includeBusiness || !(a.business || a.owner === "business"));
    const span = [6, 12, 24].includes(Number(ctx.params?.r)) ? Number(ctx.params.r) : 12;
    const pick = (ctx.params?.a || "").split(",").filter((id) => accounts.some((a) => a.id === id));
    const txAll = list(st, "txn");
    const txns = pick.length ? txAll.filter((t) => pick.includes(t.accountId)) : txAll;
    if (!txAll.length) return `${header(ctx, { title: "Cash flow" })}<section class="card">${empty({ ico: "receipt", title: "No transactions yet", text: "Import a bank or card file (Transactions), or connect SimpleFIN on the Connections page. Nothing is shown until something is recorded.", action: `<a class="btn" href="#/transactions">Import transactions</a>` })}</section>`;
    const money = { accounts: list(st, "account"), base: c, fx: hq.wealth.fx };
    const months = monthlyFlow(txns, k, span, money);
    const known = months.filter((m) => m.n);
    const full = known.filter((m) => !m.partial);
    const sel = isMonth(ctx.params?.m) && months.some((m) => m.m === ctx.params.m) ? ctx.params.m : (known.at(-1)?.m || months.at(-1).m);
    const max = Math.max(1, ...months.map((m) => Math.max(m.income, m.spending)));
    const avgOf = (f) => (full.length ? full.reduce((s, m) => s + f(m), 0) / full.length : null);
    // the chart: income rises above the line, spending falls below it, net is the dot
    const bars = months.map((m) => {
      const on = m.m === sel;
      const label = m.n ? `${M(m.income, c)} in · ${M(m.spending, c)} out · net ${M(m.net, c, { sign: true })}${m.partial ? " (so far)" : ""}` : "Nothing recorded";
      return `<button type="button" class="cfl-m${on ? " on" : ""}${m.n ? "" : " gap"}${m.partial ? " partial" : ""}" data-act="cfl-month" data-v="${m.m}" aria-pressed="${on}" ${tip(monthName(m.m), label)} aria-label="${esc(`${monthName(m.m)}: ${label}`)}">
        <span class="cfl-up"><i data-fill="up" style="height:${m.n ? ((m.income / max) * 100).toFixed(1) : 0}%"></i></span>
        <span class="cfl-dn"><i data-fill="down" style="height:${m.n ? ((m.spending / max) * 100).toFixed(1) : 0}%"></i></span>
        ${m.n ? `<b class="cfl-net${m.net < 0 ? " neg" : ""}" style="bottom:calc(50% + ${((m.net / max) * 50).toFixed(1)}%)"></b>` : ""}
        <em>${MO[Number(m.m.slice(5, 7)) - 1].slice(0, span > 12 ? 1 : 3)}</em></button>`;
    }).join("");
    // the month picked: categories against the usual month
    const a = `${sel}-01`, b = monthEnd(a) > k ? k : monthEnd(a);
    const flow = cashFlow(txns, a, b, money);
    const others = full.filter((m) => m.m !== sel).map((m) => cashFlow(txns, `${m.m}-01`, monthEnd(`${m.m}-01`), money));
    const usual = (cat) => (others.length >= 2 ? others.reduce((s, f) => s + (f.byCat[cat] || 0), 0) / others.length : null);
    const cats = Object.entries(flow.byCat).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
    const top = cats[0]?.[1] || 1;
    const catRows = cats.map(([cat, v]) => {
      const u = usual(cat), diff = u != null ? v - u : null;
      return `<li><a href="#/transactions?m=${sel}&c=${encodeURIComponent(cat)}" class="cfl-cat"><span class="cfl-cn">${esc(cat)}</span><b>${esc(M(v, c))}</b>
        <span class="cfl-cb"><i data-fill style="width:${((v / top) * 100).toFixed(1)}%"></i>${u != null ? `<i class="cfl-usual" style="left:${Math.min(100, (u / top) * 100).toFixed(1)}%" title="${esc(`Usual month: ${M(u, c)}`)}"></i>` : ""}</span>
        <em class="${diff != null && Math.abs(diff) >= Math.max(20, (u || 0) * 0.15) ? (diff > 0 ? "up" : "down") : ""}">${diff == null ? "" : Math.abs(diff) < 1 ? "as usual" : `${M(Math.abs(diff), c)} ${diff > 0 ? "more" : "less"} than usual`}</em></a></li>`;
    }).join("");
    const rec = detectRecurring(txAll, k).filter((r) => r.active).slice(0, 8);
    const chips = `<div class="cfl-accts" role="group" aria-label="Accounts"><button type="button" class="srcchip${pick.length ? "" : " on"}" data-act="cfl-acct" data-v="" aria-pressed="${!pick.length}">All accounts</button>${accounts.map((x) => `<button type="button" class="srcchip${pick.includes(x.id) ? " on" : ""}" data-act="cfl-acct" data-v="${esc(x.id)}" aria-pressed="${pick.includes(x.id)}">${esc(x.name)}</button>`).join("")}</div>`;
    return `${header(ctx, { title: "Cash flow", sub: `${icon("lock")} Money in and out, from transactions you recorded or imported. Transfers and card payments aren't spending.` })}
      <section class="card cfl">
        <div class="cfl-top">
          <span class="seg" role="group" aria-label="Range">${[6, 12, 24].map((n) => `<button type="button" data-act="cfl-range" data-v="${n}" aria-pressed="${n === span}">${n}M</button>`).join("")}</span>
          ${chips}
        </div>
        <div class="cfl-sum">
          <div><span>Average in</span><b data-count>${avgOf((m) => m.income) == null ? "—" : esc(M(avgOf((m) => m.income), c))}</b></div>
          <div><span>Average out</span><b data-count>${avgOf((m) => m.spending) == null ? "—" : esc(M(avgOf((m) => m.spending), c))}</b></div>
          <div><span>Average net</span><b data-count class="${(avgOf((m) => m.net) || 0) < 0 ? "neg" : ""}">${avgOf((m) => m.net) == null ? "—" : esc(M(avgOf((m) => m.net), c, { sign: true }))}</b></div>
          <p class="hint small">${full.length ? `Calculated over ${plural(full.length, "complete month")} with transactions; months with nothing recorded are left out.` : "No complete month with transactions yet."}</p>
        </div>
        <div class="cfl-chart" role="group" aria-label="Income and spending by month; choose a month to see its categories">${bars}<span class="cfl-zero" aria-hidden="true"></span></div>
        <div class="mf-leg"><span class="in">Income</span><span class="out">Spending</span><span class="netl">Net</span><span class="gap">Nothing recorded</span></div>
      </section>
      <div class="hq-cols">
        <div class="col"><section class="card cfl-month">
          <div class="cardhead"><h2 data-ico="pie">${esc(monthName(sel))}${sel === k.slice(0, 7) ? ` <span class="sub">so far</span>` : ""}</h2><a class="linkbtn" href="#/transactions?m=${sel}">Transactions</a></div>
          ${flow.n ? `<div class="hq-stats"><div class="hq-stat"><span class="hs-l">In</span><b class="hs-v">${esc(M(flow.income, c))}</b></div><div class="hq-stat"><span class="hs-l">Out</span><b class="hs-v">${esc(M(flow.spending, c))}</b></div><div class="hq-stat"><span class="hs-l">Net</span><b class="hs-v ${flow.net < 0 ? "neg" : ""}">${esc(M(flow.net, c, { sign: true }))}</b></div></div>
            ${cats.length ? `<ul class="cfl-cats">${catRows}</ul>` : `<p class="hint">No spending recorded this month.</p>`}
            <p class="hint small">${others.length >= 2 ? `The mark on each bar is your usual month: the average of ${plural(others.length, "other complete month")}.` : "A usual month shows once two other complete months have transactions."}${flow.unconverted.length ? ` ${plural(flow.unconverted.length, "transaction")} in another currency without a rate ${flow.unconverted.length === 1 ? "isn't" : "aren't"} counted.` : ""} ${flow.transfers ? `${plural(flow.transfers, "transfer")} left out.` : ""}</p>`
            : `<p class="hint">Nothing recorded in ${esc(monthName(sel))}.</p>`}
        </section></div>
        <div class="col"><section class="card">
          <div class="cardhead"><h2 data-ico="repeat">Recurring charges</h2><a class="linkbtn" href="#/budget">Budget & bills</a></div>
          ${rec.length ? `<ul class="cfl-rec">${rec.map((r) => `<li><span><b>${esc(r.name)}</b><em>${esc(r.freq)}${r.next ? ` · next about ${esc(shortDate(r.next))}` : ""}${r.increased ? ` · went up from ${esc(M(r.increased.from, c, { cents: true }))}` : ""}</em></span><b>${esc(M(r.amount, c, { cents: true }))}</b></li>`).join("")}</ul>
            <p class="hint small">Spotted from repeated charges to the same merchant; about ${esc(M(rec.reduce((s, r) => s + r.annual, 0), c))} a year together (estimated).</p>` : `<p class="hint">No repeating charges spotted yet; it takes at least three.</p>`}
        </section></div>
      </div>
      ${analysis(st, k, c, a, b, sel, txAll)}`;
  },
};

/* Sprint 10: the month picked, kept apart (personal, business, transfers, owner distributions), where income came
   from, large purchases, and emergency-fund months (an estimate). Only amounts in your currency are totalled. */
function analysis(st, k, c, a, b, sel, txAll) {
  const accts = list(st, "account"), curOf = (t) => txnCurrency(t, accts, c);
  const sp = flowSplit(txAll, a, b, c, curOf);
  const inc = incomeSources(txAll, a, b, c, curOf).slice(0, 6);
  const big = largePurchases(txAll, `${k.slice(0, 4)}-01-01`, k, hqOf(st).wealth.largeAt || 500, c, curOf, list(st, "bill", { archived: true })).slice(0, 6);
  const ef = emergencyFund({ accounts: accts, txns: txAll, today: k, cur: c, curOf });
  const row = (label, v, cls = "") => `<li class="${cls}"><span>${label}</span><b>${esc(M(v, c))}</b></li>`;
  return `<div class="hq-cols cfl-an">
    <div class="col"><section class="card">
      <div class="cardhead"><h2 data-ico="layers">${esc(monthName(sel))}, kept apart</h2></div>
      <ul class="cfl-split">${row("Personal in", sp.personal.in)}${row("Personal out", sp.personal.out)}${sp.business.in || sp.business.out ? row("Business in", sp.business.in) + row("Business out", sp.business.out) : ""}${sp.distributions ? row("Owner distributions to you", sp.distributions, "dist") : ""}${row(`Transfers and card payments (${sp.transferCount})`, sp.transfers, "xfer")}</ul>
      <p class="hint small">Transfers, card payments and repayments move money between places: never spending or income. Distributions from your business are income to you, not business spending.${sp.other ? ` ${plural(sp.other, "transaction")} in other currencies aren't totalled here.` : ""}</p>
      ${inc.length ? `<h3 class="cfl-sh">Where income came from</h3><ul class="cfl-split">${inc.map((x) => row(`${esc(x.name)}${x.scope !== "personal" ? ` <small>${esc(x.scope)}</small>` : ""}`, x.amount)).join("")}</ul>` : ""}
    </section></div>
    <div class="col"><section class="card">
      <div class="cardhead"><h2 data-ico="umbrella">Emergency fund</h2></div>
      ${ef.status === "ok" ? `<div class="hq-stats"><div class="hq-stat"><span class="hs-l">Covers about</span><b class="hs-v">${ef.months} months</b><span class="cfl-est">estimate</span></div><div class="hq-stat"><span class="hs-l">Cash you can reach</span><b class="hs-v">${esc(M(ef.liquid, c))}</b></div><div class="hq-stat"><span class="hs-l">Usual month's spending</span><b class="hs-v">${esc(M(ef.monthly, c))}</b></div></div>
        <p class="hint small">Checking, savings and cash at their latest balances, over average personal spending in ${esc(ef.basis.map((m) => monthName(m)).join(", "))}.${ef.stale.length ? ` Older balances: ${esc(ef.stale.join(", "))}.` : ""}${ef.excluded.length ? ` Not counted (other currency): ${esc(ef.excluded.join(", "))}.` : ""}</p>`
        : `<p class="hint">Unavailable: ${esc(ef.why)}</p>`}
      <h3 class="cfl-sh">Large purchases this year</h3>${big.length ? `<ul class="cfl-split">${big.map((t) => row(`${esc(t.merchant || t.category || "Purchase")} <small>${esc(shortDate(t.date))}</small>`, Math.abs(t.amount))).join("")}</ul>` : `<p class="hint small">None recorded this year (regular bills aren't counted).</p>`}
      <form class="cfl-lf" data-form="cfl-large"><label>Large means <input name="v" type="number" min="1" max="999999999" step="1" inputmode="numeric" value="${esc(hqOf(st).wealth.largeAt || 500)}" aria-label="Large purchase threshold"> ${esc(c)} or more</label><button class="btn xs">Save</button></form>
    </section></div>
  </div>`;
}
R.forms["cfl-large"] = async (f) => { const v = Math.round(Number(f.elements.v.value)); if (!(v >= 1)) return false; const { saveHQ } = await import("./registry.js"); const hq = hqOf(H.state()); saveHQ({ ...hq, wealth: { ...hq.wealth, largeAt: v } }); H.toast("Saved"); return false; };
R.acts["cfl-range"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), r: el.dataset.v === "12" ? undefined : el.dataset.v }); return false; };
R.acts["cfl-month"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), m: el.dataset.v }); return false; };
R.acts["cfl-acct"] = (el) => {
  const p = H.ctx().params || {};
  const cur = (p.a || "").split(",").filter(Boolean);
  const v = el.dataset.v;
  const next = !v ? [] : cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
  H.setRouteParams({ ...p, a: next.length ? next.join(",") : undefined });
  return false;
};
