/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §11: advanced wealth pages.
   - Rewards & benefits (#/rewards): points and miles balances (valued only
     at a rate you set), card benefits and credits with what's left this
     period and when it resets or expires, and each card's annual fee next
     to the benefit use you recorded.
   - Owed to you (#/owed): loans you made, shared expenses, refunds and
     claims from Cases and income you expect, each labelled with its basis.
   - Year in review (#/annual?y=): the annual financial report from your
     records. Not a tax filing.
   - Credit cards gain the statement cycle (statement vs current balance,
     paid since, left to pay by the due date) on Bills & payments.
   Logic in wealth4.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, shortDate, relDays, plural, bar } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { wctx } from "./wealthplus.js";
import { rewardView, loanView, peopleBalances } from "./wealth2.js";
import { cardCycle, benefitsView, receivables, receivableTotals, annualReport, BASIS } from "./wealth4.js";

const M = (v, c) => (v == null ? "—" : money(v, c));
const STATUS = { available: "Available", used: "Used this period", expiring: "Ends soon", expired: "Expired" };
const PERIOD = { once: "One-off", monthly: "Monthly", quarterly: "Quarterly", semiannual: "Twice a year", annual: "Yearly" };

/* ── Rewards & benefits ── */
R.pages.rewards = {
  title: "Rewards & benefits",
  render: (ctx) => {
    const w = wctx(ctx);
    const bv = benefitsView(w.accounts.filter((a) => a.type === "credit"), w.today);
    const cards = w.accounts.filter((a) => a.type === "credit" && !a.archived);
    return `${header(ctx, { title: "Rewards & benefits", sub: "Points, miles and cashback, and the credits your cards come with: what's left, and when it resets. Balances are what you recorded or imported; nothing is invented.", actions: `<button type="button" class="btn" data-act="hq-new" data-kind="loyalty">${icon("plus")}<span>Add a programme</span></button>` })}
    <div class="wb-grid"><div class="wb-main">
      <section class="card"><div class="cardhead"><h2 data-ico="gift">Card benefits and credits</h2>${cards.length ? `<button type="button" class="btn sm" data-act="wb-new" data-a="${esc(cards[0].id)}">${icon("plus")}<span>Add a benefit</span></button>` : ""}</div>
        ${bv.items.length ? `<ul class="wb-list">${bv.items.map((x) => `<li class="s-${x.status}"><div class="wb-b"><b>${esc(x.b.name)}</b><small>${esc([x.a.name, PERIOD[x.b.period] || "", x.ends ? `${x.period ? "resets after" : "expires"} ${shortDate(x.ends)}` : ""].filter(Boolean).join(" · "))}</small>
            ${x.b.value != null ? `<div class="wb-bar">${bar(x.b.value ? Math.min(1, x.used / x.b.value) : 0, "Used", x.status === "expiring" ? "over" : "")}<span>${esc(M(x.used, x.currency))} used of ${esc(M(x.b.value, x.currency))}</span></div>` : `<span class="hint small">${x.used ? `${esc(M(x.used, x.currency))} used` : "Not used yet"}</span>`}</div>
          <div class="wb-s"><em>${esc(STATUS[x.status] || "")}</em>${x.left ? `<b>${esc(M(x.left, x.currency))} left</b>` : ""}${x.status === "expiring" && x.endsIn != null ? `<small>${esc(relDays(x.ends, w.today))}</small>` : ""}</div>
          <div class="wb-a">${x.status !== "expired" ? `<button type="button" class="btn sm" data-act="wb-use" data-a="${esc(x.a.id)}" data-b="${esc(x.b.id)}">Log use</button>` : ""}<button type="button" class="btn sm ghost" data-act="wb-edit" data-a="${esc(x.a.id)}" data-b="${esc(x.b.id)}">Edit</button></div></li>`).join("")}</ul>`
          : cards.length ? `<p class="hint small">Add the credits and perks your cards come with (a travel credit, a monthly streaming credit, lounge passes) and log them as you use them. Ash HQ shows what's left before it resets.</p>` : `<p class="hint small">Add a credit card under Accounts first.</p>`}
      </section>
      ${section("Points, miles and cashback", w.rewards.length ? `<ul class="hq-list">${w.rewards.map((r) => { const v = rewardView(r); const hist = (r.balances || []).slice().sort((a, b) => a.date.localeCompare(b.date)); const prev = hist.at(-2); return `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="loyalty" data-id="${esc(r.id)}"><span class="rt"><b>${esc(r.program)}</b><span>${esc([v.asOf ? `as of ${shortDate(v.asOf)}` : "no balance yet", prev ? `${v.balance - prev.amount >= 0 ? "+" : ""}${(v.balance - prev.amount).toLocaleString("en-US")} since ${shortDate(prev.date)}` : "", r.expires ? `expires ${shortDate(r.expires)}` : ""].filter(Boolean).join(" · "))}</span></span><span class="rv">${v.balance != null ? v.balance.toLocaleString("en-US") : "—"}<small>${v.value != null ? ` ≈ ${esc(money(v.value, w.cur))} at your rate` : " not valued"}</small></span></button></li>`; }).join("")}</ul><p class="hint small">Points are only given a cash value when you set one per point, and it's labelled as yours.</p>` : `<p class="hint small">Track points and miles balances. They're never counted as cash unless you set a value per point.</p>`, { ico: "star" })}
    </div><div class="wb-side" role="complementary" aria-label="Annual fees">
      <section class="card"><div class="cardhead"><h2 data-ico="card">Annual fees</h2></div>
        ${cards.some((a) => a.annualFee != null) ? `<ul class="wb-fees">${cards.filter((a) => a.annualFee != null).map((a) => { const c = bv.cards.find((x) => x.a.id === a.id); const used = c?.usedYear || 0; return `<li><b>${esc(a.name)}</b><span>Fee ${esc(M(a.annualFee, a.currency || w.cur))}${a.feeMonth ? ` in ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][a.feeMonth - 1]}` : ""}</span><span>Benefits you logged in 12 months: <b>${esc(M(used, a.currency || w.cur))}</b></span>${c ? `<small class="${c.covers ? "ok" : ""}">${c.covers ? "Your logged use is more than the fee" : "Your logged use is less than the fee"}</small>` : `<small>No benefits logged on this card</small>`}</li>`; }).join("")}</ul><p class="hint small">Only what you logged is counted. Whether a card is worth it is your call.</p>` : `<p class="hint small">Cards with an annual fee show it here next to the benefits you've used.</p>`}
      </section>
    </div></div>`;
  },
};
const benefitOf = (aId, bId) => { const a = byId(H.state(), "account", aId); const i = (a?.benefits || []).findIndex((b) => b.id === bId); return { a, i, b: i >= 0 ? a.benefits[i] : null }; };
R.acts["wb-new"] = (el) => { H.openPanel({ kind: "wb-edit", a: el.dataset.a, draft: { period: "annual" } }); return false; };
R.acts["wb-edit"] = (el) => { const { a, b } = benefitOf(el.dataset.a, el.dataset.b); if (!b) return false; H.openPanel({ kind: "wb-edit", a: a.id, b: b.id, draft: structuredClone(b) }); return false; };
R.panels["wb-edit"] = (ctx, p) => {
  const d = p.draft, cards = list(ctx.state, "account").filter((a) => a.type === "credit" && !a.archived);
  return `<form class="rse" data-form="wb-edit"><header class="rse-h"><div><div class="eyebrow">Card benefit</div><h2>${d.name ? esc(d.name) : "Add a benefit"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="kxf"><span class="kxf-l">Card</span><span class="kx-sv wide"><select name="a"${p.b ? " disabled" : ""}>${cards.map((a) => `<option value="${esc(a.id)}"${a.id === p.a ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></span></label>
    <label class="kxf"><span class="kxf-l">Benefit</span><span class="kx-sv wide"><input name="name" value="${esc(d.name || "")}" required maxlength="120" placeholder="e.g. Travel credit" data-focus></span></label>
    <div class="rse-g"><label class="kxf"><span class="kxf-l">Value each period</span><span class="kx-sv"><input name="value" inputmode="decimal" value="${esc(d.value ?? "")}" placeholder="Leave empty if it isn't money"></span></label>
    <label class="kxf"><span class="kxf-l">Resets</span><span class="kx-sv"><select name="period">${Object.entries(PERIOD).map(([v, l]) => `<option value="${v}"${(d.period || "annual") === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
    <label class="kxf"><span class="kxf-l">Card year starts (yearly ones)</span><span class="kx-sv"><select name="resetMonth">${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => `<option value="${i + 1}"${(d.resetMonth || 1) === i + 1 ? " selected" : ""}>${m}</option>`).join("")}</select></span></label>
    <label class="kxf"><span class="kxf-l">Expires</span><span class="kx-sv"><input type="date" name="expires" value="${esc(d.expires || "")}"></span></label></div>
    <label class="kxf wide"><span class="kxf-l">Note</span><span class="kx-sv wide"><input name="note" value="${esc(d.note || "")}" maxlength="300"></span></label>
    <footer class="rse-f">${p.b ? `<button type="button" class="btn danger ghost" data-act="wb-del">Remove</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer></form>`;
};
const num = (v) => { const s = String(v ?? "").replace(/[^\d.]/g, ""); return s ? Number(s) : undefined; };
R.forms["wb-edit"] = (f) => {
  const p = H.panel(); if (!p) return;
  const fd = new FormData(f);
  const a = byId(H.state(), "account", p.b ? p.a : String(fd.get("a") || p.a)); if (!a) return;
  const b = { ...(p.draft || {}), name: String(fd.get("name") || "").trim(), value: num(fd.get("value")), period: String(fd.get("period") || "annual"), resetMonth: Number(fd.get("resetMonth")) || 1, expires: String(fd.get("expires") || "") || undefined, note: String(fd.get("note") || "").trim() || undefined };
  if (!b.name) { H.toast("Name the benefit"); return; }
  const benefits = [...(a.benefits || [])]; const i = benefits.findIndex((x) => x.id && x.id === p.b);
  if (i >= 0) benefits[i] = b; else benefits.push(b);
  if (saveRecord("account", { ...a, benefits })) { H.closePanel(); H.toast(i >= 0 ? "Saved" : "Benefit added"); }
};
R.acts["wb-del"] = () => { const p = H.panel(); const { a, i } = benefitOf(p?.a, p?.b); if (!a || i < 0) return false; const before = a; saveRecord("account", { ...a, benefits: a.benefits.filter((_, j) => j !== i) }); H.closePanel(); H.toast("Benefit removed", { label: "Undo", run: () => saveRecord("account", before) }); return false; };
R.acts["wb-use"] = (el) => { const { a, b } = benefitOf(el.dataset.a, el.dataset.b); if (!b) return false; H.openPanel({ kind: "wb-use", a: a.id, b: b.id }); return false; };
R.panels["wb-use"] = (ctx, p) => {
  const { b } = benefitOf(p.a, p.b); if (!b) return "";
  return `<form class="rse" data-form="wb-use"><header class="rse-h"><div><div class="eyebrow">Log use</div><h2>${esc(b.name)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="rse-g"><label class="kxf"><span class="kxf-l">Date</span><span class="kx-sv"><input type="date" name="date" value="${esc(ctx.today)}" max="${esc(ctx.today)}" required></span></label><label class="kxf"><span class="kxf-l">Amount</span><span class="kx-sv"><input name="amount" inputmode="decimal" placeholder="${b.value != null ? "How much of it" : "Optional"}" data-focus></span></label></div>
    <label class="kxf wide"><span class="kxf-l">Note</span><span class="kx-sv wide"><input name="note" maxlength="200" placeholder="What it paid for"></span></label>
    <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Log it</button></footer></form>`;
};
R.forms["wb-use"] = (f) => {
  const p = H.panel(); const { a, i, b } = benefitOf(p?.a, p?.b); if (!b) return;
  const fd = new FormData(f), date = String(fd.get("date") || "");
  if (!date || date > H.ctx().today) { H.toast("Pick today or an earlier day"); return; }
  const benefits = [...a.benefits]; benefits[i] = { ...b, uses: [...(b.uses || []), { date, amount: num(fd.get("amount")), note: String(fd.get("note") || "").trim() || undefined }] };
  if (saveRecord("account", { ...a, benefits })) { H.closePanel(); H.toast("Logged"); }
};

/* ── Owed to you ── */
R.pages.owed = {
  title: "Owed to you",
  render: (ctx) => {
    const w = wctx(ctx);
    const pb = peopleBalances({ expenses: w.expenses, peers: w.peers, loans: [], reservations: w.reservations, cur: w.cur, rates: w.rates, today: w.today }).people;
    const owed = Object.entries(pb).filter(([, p]) => p.owesMe > 0).map(([id, p]) => ({ id, name: w.people.find((x) => x.id === id)?.name || "Someone", amount: p.owesMe, currency: w.cur }));
    const rows = receivables({ loans: w.loans.map((l) => ({ l, v: loanView(l, w.today) })), owed, cases: list(w.st, "admincase"), expected: w.hq.wealth.expected || [], cur: w.cur, today: w.today });
    const tot = receivableTotals(rows);
    const open = rows.filter((r) => r.status !== "received"), got = rows.filter((r) => r.status === "received");
    const row = (r) => `<li class="ow-${r.status}"><a href="${r.href}"><span class="ow-b"><b>${esc(r.what)}</b><small>${esc([r.who, r.due ? `${r.status === "overdue" ? "was due" : "due"} ${shortDate(r.due)} (${relDays(r.due, w.today)})` : r.on ? `received ${shortDate(r.on)}` : "no date"].filter(Boolean).join(" · "))}</small></span>
      <span class="ow-basis b-${r.basis}">${esc(BASIS[r.basis] || r.basis)}</span><span class="ow-amt">${r.amount != null ? esc(money(r.amount, r.currency)) : "amount not set"}</span></a></li>`;
    return `${header(ctx, { title: "Owed to you", sub: "Loans you made, shared costs, refunds and claims, and income you're expecting, in one place. Each says what it rests on: an agreement, your records, a claim, or a dispute." })}
    ${rows.length ? `<div class="ow-tot">${Object.entries(tot).map(([c, t]) => `<div class="card"><small>Outstanding (${esc(c)})</small><b>${esc(money(t.total, c))}</b>${t.overdue ? `<span class="ow-late">${esc(money(t.overdue, c))} overdue</span>` : ""}<ul>${Object.entries(t.byBasis).map(([k, v]) => `<li><span>${esc(BASIS[k] || k)}</span><span>${esc(money(v, c))}</span></li>`).join("")}</ul></div>`).join("")}</div>
      ${open.length ? section("Outstanding", `<ul class="ow-list">${open.map(row).join("")}</ul>`, { ico: "handshake" }) : ""}
      ${got.length ? section("Received lately", `<ul class="ow-list">${got.map(row).join("")}</ul>`, { ico: "check" }) : ""}
      <p class="hint small">Totals are kept per currency. Claimed and disputed amounts aren't settled, and expected income hasn't arrived until a transaction shows it.</p>`
      : section("", empty({ ico: "handshake", title: "Nobody owes you anything", text: "Loans you make, costs you split, refunds you're waiting on in Cases and income you expect all show up here." }))}`;
  },
};

/* ── Year in review ── */
R.pages.annual = {
  title: "Year in review",
  render: (ctx) => {
    const w = wctx(ctx);
    const years = [...new Set(w.txns.map((t) => t.date.slice(0, 4)))].sort().reverse();
    const thisY = w.today.slice(0, 4), lastY = String(Number(thisY) - 1);
    // in January the year just finished is the one worth reading; later, the year so far
    const y = /^\d{4}$/.test(ctx.params?.y || "") ? ctx.params.y : Number(w.today.slice(5, 7)) === 1 && years.includes(lastY) ? lastY : years.includes(thisY) ? thisY : years[0] || thisY;
    const r = annualReport(y, { txns: w.txns, accounts: w.allAccounts, bills: w.bills, loans: w.loans, cur: w.cur, today: w.today, largeAt: w.hq.wealth.largeAt || 500 });
    const c = r.currency, maxCat = Math.max(1, ...r.topSpend.map((x) => x.amount));
    const stat = (label, v, sub = "", cls = "") => `<div class="yr-s ${cls}"><small>${esc(label)}</small><b>${v}</b>${sub ? `<span>${sub}</span>` : ""}</div>`;
    return `${header(ctx, { title: `${y} in review`, sub: `${r.partial ? `So far this year, to ${shortDate(r.to)}. ` : ""}From your own records: what came in, what went out, and how things changed. Not a tax filing.`, actions: years.length > 1 ? `<div class="kx-seg sm" role="group" aria-label="Year">${years.slice(0, 6).map((x) => `<button type="button" class="kx-sgb${x === y ? " on" : ""}" aria-pressed="${x === y}" data-act="yr-y" data-v="${x}">${x}</button>`).join("")}</div>` : "" })}
    ${r.gaps.length ? `<div class="yr-gaps">${icon("info")}<ul>${r.gaps.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></div>` : ""}
    <section class="card yr-hero">
      ${stat("Came in (personal)", esc(money(r.flow.personal.in + r.flow.distributions, c)), r.flow.distributions ? `incl. ${esc(money(r.flow.distributions, c))} from your business` : "")}
      ${stat("Went out (personal)", esc(money(r.flow.personal.out, c)))}
      ${stat("Saved", r.savings ? esc(money(r.savings.amount, c)) : "—", r.savings ? `${r.savings.rate}% of what came in` : "needs income and spending", r.savings && r.savings.amount < 0 ? "neg" : "")}
      ${stat("Net worth change", r.netWorth.change != null ? `${r.netWorth.change >= 0 ? "+" : "−"}${esc(money(Math.abs(r.netWorth.change), c))}` : "—", r.netWorth.change != null ? `${esc(money(r.netWorth.start, c))} → ${esc(money(r.netWorth.end, c))}` : "needs balances at both ends", r.netWorth.change != null && r.netWorth.change < 0 ? "neg" : "")}
    </section>
    <div class="yr-grid">
      ${section("Where it went", r.topSpend.length ? `<ul class="yr-cats">${r.topSpend.map((x) => `<li><span>${esc(x.category)}</span><i style="--w:${((x.amount / maxCat) * 100).toFixed(1)}%"></i><b>${esc(money(x.amount, c))}</b></li>`).join("")}</ul>` : `<p class="hint small">No spending recorded.</p>`, { ico: "pie" })}
      ${section("Where it came from", r.income.length ? `<ul class="yr-list">${r.income.map((x) => `<li><span>${esc(x.name)}<small>${esc(x.scope)} · ${plural(x.count, "payment")}</small></span><b>${esc(money(x.amount, c))}</b></li>`).join("")}</ul>` : `<p class="hint small">No income recorded.</p>`, { ico: "trend" })}
      ${section("Investments", r.invest ? `<dl class="yr-dl"><div><dt>You put in</dt><dd>${esc(money(r.invest.contributions, c))}</dd></div><div><dt>Balances</dt><dd>${r.invest.startBal != null ? `${esc(money(r.invest.startBal, c))} → ${esc(money(r.invest.endBal, c))}` : "—"}</dd></div><div><dt>Reported change beyond what you put in</dt><dd>${r.invest.reported != null ? `${r.invest.reported >= 0 ? "+" : "−"}${esc(money(Math.abs(r.invest.reported), c))}` : "needs balances at both ends"}</dd></div></dl><p class="hint small">From balances you recorded or imported. Past changes don't predict future ones.</p>` : `<p class="hint small">No investment or retirement accounts.</p>`, { ico: "trend" })}
      ${section("Debt and loans", `<dl class="yr-dl"><div><dt>Card and loan balances</dt><dd>${r.debt.start != null ? `${esc(money(r.debt.start, c))} → ${esc(money(r.debt.end, c))}` : r.debt.accounts ? "needs balances at both ends" : "none recorded"}</dd></div><div><dt>Repaid to you</dt><dd>${esc(money(r.loans.paidIn, c))}${r.loans.interestIn ? ` <small>incl. ${esc(money(r.loans.interestIn, c))} interest</small>` : ""}</dd></div><div><dt>You repaid</dt><dd>${esc(money(r.loans.paidOut, c))}${r.loans.interestOut ? ` <small>incl. ${esc(money(r.loans.interestOut, c))} interest</small>` : ""}</dd></div></dl>`, { ico: "bank" })}
      ${section("Subscriptions and travel", `<dl class="yr-dl"><div><dt>Subscriptions paid</dt><dd>${esc(money(r.subscriptions.paid, c))} <small>${plural(r.subscriptions.count, "service")}</small></dd></div><div><dt>Travel</dt><dd>${esc(money(r.travel.spent, c))} <small>${r.travel.trips ? plural(r.travel.trips, "trip") : "no trips linked"}</small></dd></div></dl>`, { ico: "plane" })}
      ${section("Large purchases", r.large.length ? `<ul class="yr-list">${r.large.map((t) => `<li><span>${esc(t.merchant || t.category || "Purchase")}<small>${esc(shortDate(t.date))}${t.category ? ` · ${esc(t.category)}` : ""}</small></span><b>${esc(money(Math.abs(t.amount), c))}</b></li>`).join("")}</ul>` : `<p class="hint small">None at or above ${esc(money(w.hq.wealth.largeAt || 500, c))}.</p>`, { ico: "bag" })}
      ${r.flow.business.in || r.flow.business.out ? section("Business, kept apart", `<dl class="yr-dl"><div><dt>Business in</dt><dd>${esc(money(r.flow.business.in, c))}</dd></div><div><dt>Business out</dt><dd>${esc(money(r.flow.business.out, c))}</dd></div><div><dt>Paid to you from it</dt><dd>${esc(money(r.flow.distributions, c))}</dd></div></dl><p class="hint small">Specular HQ's own books stay there; these are the business transactions in Ash HQ.</p>`, { ico: "briefcase" }) : ""}
    </div>`;
  },
};
R.acts["yr-y"] = (el) => { H.setRouteParams({ y: el.dataset.v }); return false; };

/* ── credit cards: the statement cycle on Bills & payments ── */
export function cycleHtml(a, txns, today, cur) {
  const x = cardCycle(a, txns, today), c = a.currency || cur;
  if (!x.statement) return "";
  return `<span class="crd-cy"><span><small>Statement ${esc(shortDate(x.statement.close))}</small><b>${esc(money(x.statement.balance, c))}</b></span><span><small>Paid since</small><b>${esc(money(x.paidSince, c))}</b></span><span><small>${x.statement.due ? `Left to pay by ${esc(shortDate(x.statement.due))}` : "Left on the statement"}</small><b class="${x.toPayStatement ? "" : "ok"}">${x.toPayStatement ? esc(money(x.toPayStatement, c)) : "Paid"}</b></span>${x.current ? `<span><small>Current (${esc(shortDate(x.current.asOf))})</small><b>${esc(money(x.current.amount, c))}</b></span>` : ""}</span>`;
}
R.cardCycleHtml = cycleHtml;

R.quick.push({ id: "owed", label: "Who owes me", icon: "handshake", dept: "wealth", act: "nav-owed", words: "owed receivable loan refund reimbursement" }, { id: "annual", label: "Year in review", icon: "spark", dept: "wealth", act: "nav-annual", words: "annual report year review finances" });
R.acts["nav-owed"] = () => { location.hash = "#/owed"; return false; };
R.acts["nav-annual"] = () => { location.hash = "#/annual"; return false; };
