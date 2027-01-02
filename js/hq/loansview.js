/* ──────────────────────────────────────────────────────────────────────────
   Loans & debt (Sprint 07, milestone 20): money you lent and money you
   borrowed. A loan records its terms and what actually happened — payments,
   fees, rate changes, write-offs, corrections with their reasons — and the
   balance, interest and payoff are worked out from that by the loan's own
   method (money.js). The calculator is a what-if, labelled so, and never
   changes a loan. Nothing here moves money.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, shortDate, plural, relDays, bar, MO } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { loanView } from "./wealth2.js";
import { lateFeeNote, obligations } from "./wealth3.js";
import { schedule, payment as levelPayment, toMinor, fromMinor } from "./money.js";
import { segmented, tiles, slider, stepper, more, toggle, preview, previews, avatar } from "./ix.js";
import { matchTxns } from "./links.js";
import { addDays, daysBetween } from "./recur.js";

const M = (v, c, o) => money(v, c, o);
const TYPES = { personal: ["Personal", "handshake"], informal: ["Informal", "people"], family: ["Family", "home"], vehicle: ["Vehicle", "car"], student: ["Student", "book"], mortgage: ["Mortgage", "home"], business: ["Business-related", "briefcase"], other: ["Other", "dots"] };
const METHOD = { zero: "Interest-free", "simple-daily": "Simple interest, daily", monthly: "Monthly interest on the balance", amortizing: "Amortizing (level payments)" };
const who = (st, l) => (l.person ? byId(st, "person", l.person)?.name : null) || l.counterparty || (l.dir === "lent" ? "Someone" : "Lender");

/* ── the list ── */
R.pages.loans = {
  title: "Loans & debt",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, cur = hqOf(st).wealth.currency;
    const id = ctx.params?.id;
    if (id) return loanPage(ctx, byId(st, "loan", id));
    if (ctx.params?.calc) return calcPage(ctx);
    const loans = list(st, "loan", { archived: ctx.params?.arch === "1" });
    const rows = loans.map((l) => ({ l, v: loanView(l, k) }));
    const lent = rows.filter((x) => x.l.dir === "lent"), borrowed = rows.filter((x) => x.l.dir === "borrowed");
    const sumOf = (rs) => rs.filter((x) => x.l.status === "active" && (x.l.currency || cur) === cur).reduce((a, x) => a + (x.v.balance || 0), 0);
    const card = ({ l, v }) => `<a class="ln" href="#/loans?id=${encodeURIComponent(l.id)}">
      <span class="ln-top">${icon(TYPES[l.type]?.[1] || "bank")}<span><b>${esc(l.name)}</b><small>${esc([l.dir === "lent" ? `to ${who(st, l)}` : `from ${who(st, l)}`, TYPES[l.type]?.[0], l.method === "zero" ? "interest-free" : l.ratePct != null ? `${l.ratePct}%` : ""].filter(Boolean).join(" · "))}</small></span><span class="ln-st ${esc(l.status)}">${esc({ active: "Active", paid: "Paid off", "written-off": "Written off", restructured: "Restructured", paused: "Paused" }[l.status] || l.status)}</span></span>
      <span class="ln-bal"><small>${l.dir === "lent" ? "Still owed to you" : "You still owe"}</small><b>${M(v.balance, v.currency)}</b></span>
      ${bar(v.paidFrac, "Repaid", "")}<span class="ln-m"><span>${M(v.principalPaid, v.currency)} of ${M(l.principal, v.currency, { cents: false })} repaid</span>${v.late.length ? `<span class="hq-chip warn">${icon("alert")}Behind by ${M(v.late[0].short, v.currency)}</span>` : v.next && l.status === "active" ? `<span>Next ${esc(shortDate(v.next))}</span>` : ""}${v.payoff ? `<span>Paid off ${esc(MO[Number(v.payoff.slice(5, 7)) - 1])} ${v.payoff.slice(0, 4)} (projected)</span>` : ""}</span>
    </a>`;
    return `${header(ctx, { title: "Loans & debt", actions: `<a class="btn" href="#/loans?calc=1">${icon("percent")}<span>Calculator</span></a><button type="button" class="btn primary" data-act="loan-new">${icon("plus")}<span>Add a loan</span></button>` })}
    <div class="tw-kpis k4 tmo-k">${[["Owed to you", M(sumOf(lent), cur), `${plural(lent.filter((x) => x.l.status === "active").length, "active loan")}`], ["You owe", M(sumOf(borrowed), cur), `${plural(borrowed.filter((x) => x.l.status === "active").length, "active loan")}`], ["Interest paid (recorded)", M(borrowed.reduce((a, x) => a + (x.v.interestPaid || 0), 0), cur), "on loans you borrowed"], ["Interest earned (recorded)", M(lent.reduce((a, x) => a + (x.v.interestPaid || 0), 0), cur), "on loans you made"]].map(([l, v, s]) => `<div class="tw-kpi"><span>${esc(l)}</span><b>${v}</b><em>${esc(s)}</em></div>`).join("")}</div>
    ${rows.length ? `${lent.length ? `<h3 class="sub-h">Money you lent</h3><div class="ln-grid">${lent.map(card).join("")}</div>` : ""}${borrowed.length ? `<h3 class="sub-h">Money you borrowed</h3><div class="ln-grid">${borrowed.map(card).join("")}</div>` : ""}`
      : section("", empty({ ico: "bank", title: "No loans yet", text: "Track money you've lent to friends or family, and loans you're paying off. Payments split into interest and principal by each loan's own terms.", action: `<button type="button" class="btn primary" data-act="loan-new">Add a loan</button>` }))}
    <p class="hint small">${icon("lock")} A record for you: Ash HQ never sends, collects or schedules a payment.</p>`;
  },
};

/* ── one loan ── */
function loanPage(ctx, l) {
  const st = ctx.state, k = ctx.today;
  if (!l) return `${header(ctx, { title: "Loan" })}${section("", empty({ ico: "bank", title: "That loan isn't here", action: `<a class="btn" href="#/loans">All loans</a>` }))}`;
  const v = loanView(l, k), c = v.currency;
  const evs = v.rows.slice().reverse();
  const rem = v.remaining?.rows || [];
  const pts = [{ d: l.start, b: l.principal }, ...v.rows.map((r) => ({ d: r.date, b: r.principal + r.accrued })), ...rem.map((r) => ({ d: r.date, b: r.balance, proj: true }))].filter((p) => p.d);
  const maxB = Math.max(1, ...pts.map((p) => p.b));
  const person = l.person ? byId(st, "person", l.person) : null;
  return `${header(ctx, { title: l.name, eyebrow: "Loans & debt", actions: `<button type="button" class="btn" data-act="loan-edit" data-id="${esc(l.id)}">${icon("edit")}<span>Edit terms</span></button><button type="button" class="btn primary" data-act="loan-pay" data-id="${esc(l.id)}">${icon("plus")}<span>${l.dir === "lent" ? "Record a repayment" : "Record a payment"}</span></button>` })}
  <section class="card lnp">
    <div class="lnp-l">${person ? avatar(person, "") : `<span class="lnp-i">${icon(TYPES[l.type]?.[1] || "bank")}</span>`}<div><small>${l.dir === "lent" ? `Lent to ${esc(who(st, l))}` : `Borrowed from ${esc(who(st, l))}`}${l.start ? ` · ${esc(shortDate(l.start))} ${l.start.slice(0, 4)}` : ""}</small><b class="lnp-b" data-count="${v.balance}">${M(v.balance, c)}</b><small>${l.dir === "lent" ? "still owed to you" : "still to pay"}${v.accrued ? ` · includes ${M(v.accrued, c)} interest accrued` : ""}${v.feesDue ? ` · ${M(v.feesDue, c)} fees` : ""}</small></div></div>
    <div class="lnp-r">${bar(v.paidFrac, "Principal repaid")}<div class="lnp-k">${[["Principal repaid", M(v.principalPaid, c)], [(l.premium ? "Interest and premium " : "Interest ") + (l.dir === "lent" ? "earned" : "paid"), M(v.interestPaid, c)], ["Fees paid", M(v.feesPaid, c)], ["Written off", M(v.writtenOff, c)]].map(([a, b]) => `<span><small>${a}</small><b>${b}</b></span>`).join("")}</div></div>
    <p class="lnp-terms">${esc([METHOD[l.method] || l.method, l.method !== "zero" && l.ratePct != null ? `${l.ratePct}% ${l.rateType === "variable" ? "variable" : "fixed"}` : "", l.payment ? `${M(l.payment, c)} ${({ 12: "a month", 26: "every two weeks", 52: "a week", 4: "a quarter", 1: "a year" })[l.perYear || 12]}` : "no set payment", l.firstDue ? `from ${shortDate(l.firstDue)}` : "", l.maturity ? `due in full ${shortDate(l.maturity)}` : "", l.graceDays ? `${l.graceDays}-day grace` : "", l.premium ? `fixed premium ${M(l.premium, c)}` : "", (l.custom || []).length ? `custom plan of ${plural(l.custom.length, "instalment")}` : "", l.allocation === "principal-first" ? "payments go to principal first" : "", l.lateFee ? `late fee in the agreement ${M(l.lateFee, c)}` : ""].filter(Boolean).join(" · "))}</p>
    ${v.late.length ? `<p class="tw-cf"><span>${icon("alert")} ${l.dir === "lent" ? "Repayments are" : "Payments are"} ${M(v.late[0].short, c)} behind the schedule (as of ${esc(shortDate(v.late[0].date))}${l.graceDays ? `, after the ${l.graceDays}-day grace` : ""}).</span></p>` : ""}
    ${(() => { const lf = lateFeeNote(l, v.late); return lf ? `<p class="hint small">${icon("info")} The agreement mentions a late fee of ${M(lf.amount, c)} after ${esc(shortDate(lf.after))}. It isn't added automatically: record it as a fee if it applies.</p>` : ""; })()}
    ${v.never ? `<p class="tw-cf"><span>${icon("alert")} At ${M(l.payment, c)} the payment doesn't cover the interest, so the balance wouldn't fall.</span></p>` : ""}
  </section>
  ${section("Balance over time", pts.length > 1 ? `<div class="lnp-ch" role="img" aria-label="Balance from ${M(l.principal, c)} to ${M(v.balance, c)} now${v.payoff ? `, paid off ${v.payoff} if payments continue` : ""}">${pts.map((p) => `<span class="${p.proj ? "proj" : ""}" title="${esc(`${p.d}: ${M(p.b, c)}${p.proj ? " (projected)" : ""}`)}"><i style="--h:${(p.b / maxB) * 100}%"></i></span>`).join("")}</div><div class="tm-leg"><span><i class="a"></i>Recorded</span><span><i class="e"></i>Projected at ${l.payment ? M(l.payment, c) : "the scheduled payment"}</span>${v.payoff ? `<span>Paid off ${esc(shortDate(v.payoff))} ${v.payoff.slice(0, 4)} if payments continue (projection)</span>` : ""}</div>` : `<p class="hint small">The chart fills in as payments are recorded.</p>`, { ico: "trend" })}
  <div class="tw-cols">
    ${section("What happened", evs.length ? `<ul class="lnp-ev">${evs.map((r) => `<li class="${esc(r.type)}"><span class="dl-d"><b>${esc(r.date ? shortDate(r.date) : "Start")}</b><small>${esc((r.date || "").slice(0, 4))}</small></span><span><b>${esc({ payment: l.dir === "lent" ? "Repayment received" : "Payment", fee: "Fee", writeoff: "Written off", advance: "More lent", correction: "Correction", premium: "Fixed premium" }[r.type] || r.type)} ${M(r.amount, c)}</b><small>${esc([r.type === "payment" ? `${M(r.toInterest, c)} interest · ${M(r.toPrincipal, c)} principal${r.toFees ? ` · ${M(r.toFees, c)} fees` : ""}` : "", r.note].filter(Boolean).join(" · "))}</small></span><em>${M(r.principal + r.accrued, c)} left</em></li>`).join("")}</ul>` : `<p class="hint small">No payments recorded yet.</p>`, { ico: "history" })}
    ${v.plan ? section("Repayment plan", `<div class="lnp-t"><table><thead><tr><th>Date</th><th class="r">Agreed</th><th>State</th></tr></thead><tbody>${v.plan.rows.map((r) => `<tr class="lpl-${r.status}"><td>${esc(shortDate(r.date))} ${r.date.slice(2, 4)}${r.note ? `<small class="lpl-n">${esc(r.note)}</small>` : ""}</td><td class="r">${M(r.amount, c)}</td><td><span class="lpl-s">${esc({ paid: "Paid", partly: `Part paid · ${M(r.short, c)} to go`, late: `Late · ${M(r.short, c)} short`, due: "Due", upcoming: "Upcoming" }[r.status])}</span></td></tr>`).join("")}</tbody></table></div><p class="hint small">The dates and amounts you agreed. Payments fill the earliest instalment first. ${M(v.plan.paid, c)} of ${M(v.plan.due, c)} paid${v.plan.left ? `, ${M(v.plan.left, c)} to go` : ""}.</p>`, { ico: "calendar" }) : section("Still to come", rem.length ? `<div class="lnp-t"><table><thead><tr><th>Date</th><th class="r">Payment</th><th class="r">Interest</th><th class="r">Principal</th><th class="r">Left</th></tr></thead><tbody>${rem.slice(0, 60).map((r) => `<tr><td>${esc(shortDate(r.date))} ${r.date.slice(2, 4)}</td><td class="r">${M(r.payment, c)}</td><td class="r">${M(r.interest, c)}</td><td class="r">${M(r.principal, c)}</td><td class="r">${M(r.balance, c)}</td></tr>`).join("")}</tbody></table></div><p class="hint small">Projected from today's balance at the scheduled payment${l.method !== "zero" ? " and today's rate" : ""}. ${plural(rem.length, "payment")}, ${M(v.remaining.totalInterest, c)} more interest. Changes as real payments are recorded.</p>` : `<p class="hint small">${v.balance > 0 ? "Set a payment amount in the terms to see a schedule." : "Nothing left to pay."}</p>`, { ico: "calendar", action: `<a class="linkbtn" href="#/loans?calc=1&p=${v.balance}&r=${l.ratePct || 0}&pay=${l.payment || ""}">Try a what-if</a>` })}
  </div>
  ${(() => {
    const obs = obligations(l, k), amends = (l.amendments || []).slice().sort((a, b) => b.date.localeCompare(a.date));
    const prev = l.replaces ? byId(st, "loan", l.replaces) : null, next = list(st, "loan", { archived: true }).find((x) => x.replaces === l.id);
    const body = [
      obs.length ? section("Other obligations", `<ul class="lno">${obs.map((o) => `<li class="${o.done ? "done" : ""}${o.late ? " late" : ""}"><button type="button" class="ck${o.done ? " on" : ""}" data-act="loan-nc" data-id="${esc(l.id)}" data-i="${esc(o.id || "")}" role="checkbox" aria-checked="${!!o.done}" aria-label="${esc(o.text)}"></button><span><b>${esc(o.text)}</b>${o.due ? `<small>${o.done ? "" : o.late ? "past " : "by "}${esc(shortDate(o.due))}</small>` : ""}</span></li>`).join("")}</ul><p class="hint small">Agreed things that aren't money. Kept with the loan; never counted in its balance.</p>`, { ico: "handshake" }) : "",
      amends.length || prev || next ? section("Changes to the terms", `${prev ? `<p class="lno-ref">${icon("link")} Replaces <a href="#/loans?id=${encodeURIComponent(prev.id)}">${esc(prev.name)}</a> (refinanced).</p>` : ""}${next ? `<p class="lno-ref">${icon("link")} Replaced by <a href="#/loans?id=${encodeURIComponent(next.id)}">${esc(next.name)}</a>.</p>` : ""}${amends.length ? `<ul class="lnp-ev">${amends.map((a) => `<li><span class="dl-d"><b>${esc(shortDate(a.date))}</b><small>${a.date.slice(0, 4)}</small></span><span><b>${esc(a.change)}</b>${a.note ? `<small>${esc(a.note)}</small>` : ""}</span></li>`).join("")}</ul>` : ""}`, { ico: "history", action: `<button type="button" class="linkbtn" data-act="loan-amend" data-id="${esc(l.id)}">Record a change</button>` }) : "",
    ].filter(Boolean);
    return body.length ? `<div class="tw-cols">${body.join("")}</div>` : `<p class="hint small"><button type="button" class="linkbtn" data-act="loan-amend" data-id="${esc(l.id)}">Record a change to the terms</button></p>`;
  })()}
  ${l.notes ? section("Notes", `<p class="tw-notes">${esc(l.notes).replace(/\n/g, "<br>")}</p>`, { ico: "file" }) : ""}
  <p class="hint small">${icon("info")} A personal record of what was agreed and what was paid: not a legal assessment${l.dir === "lent" ? ", and money owed to you isn't guaranteed income" : ""}. Projections assume the terms as entered.</p>`;
}

/* ── Sprint 10: non-cash obligations and changes to the terms ── */
R.acts["loan-nc"] = (el) => {
  const l = byId(H.state(), "loan", el.dataset.id); if (!l) return false;
  const noncash = (l.noncash || []).map((o) => (o.id === el.dataset.i ? { ...o, done: !o.done } : o));
  saveRecord("loan", { ...l, noncash }, { silent: true }); H.render(); return false;
};
R.acts["loan-amend"] = (el) => { H.openPanel({ kind: "loanamend", id: el.dataset.id, draft: { date: H.ctx().today, change: "", note: "" } }); return false; };
R.panels.loanamend = (ctx, p) => {
  const l = byId(ctx.state, "loan", p.id);
  const others = list(ctx.state, "loan", { archived: true }).filter((x) => x.id !== p.id);
  return `<form class="rse" data-form="loanamend"><header class="rse-h"><div><div class="eyebrow">${esc(l?.name || "Loan")}</div><h2>Record a change to the terms</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="kx-grid"><label class="kxf"><span class="kxf-l">When it changed</span><span class="kx-sv"><input type="date" name="date" value="${esc(p.draft.date)}" required></span></label>
      <label class="kxf wide"><span class="kxf-l">What changed</span><span class="kx-sv wide"><input name="change" maxlength="300" required placeholder="Payment lowered to $150 a month" data-focus></span></label>
      <label class="kxf wide"><span class="kxf-l">Notes</span><span class="kx-sv wide"><input name="note" maxlength="500"></span></label>
      ${others.length ? `<label class="kxf wide"><span class="kxf-l">Refinanced from another loan? (optional)</span><span class="kx-sv wide"><select name="replaces"><option value="">No</option>${others.map((x) => `<option value="${esc(x.id)}"${l?.replaces === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></span></label>` : ""}</div>
    <p class="hint small">This keeps a history of the agreement. To change the numbers the balance uses (rate, payment, plan), edit the terms too: a new rate applies from its date.</p>
    <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save change</button></footer></form>`;
};
R.forms.loanamend = (f) => {
  const p = H.panel(); const l = p && byId(H.state(), "loan", p.id); if (!l) return false;
  const e = f.elements;
  const rec = saveRecord("loan", { ...l, amendments: [...(l.amendments || []), { date: e.date.value, change: e.change.value.trim(), note: e.note.value.trim() || undefined }], ...(e.replaces ? { replaces: e.replaces.value || undefined } : {}) });
  if (rec) { H.closePanel(); H.toast("Change recorded"); }
  return false;
};

/* ── record a payment ── */
R.acts["loan-pay"] = (el) => {
  const l = byId(H.state(), "loan", el.dataset.id); if (!l) return false;
  H.openPanel({ kind: "loanpay", id: l.id, draft: { date: H.ctx().today, type: "payment", amount: l.payment || "" } });
  return false;
};
R.panels.loanpay = (ctx, p) => {
  const st = ctx.state, l = byId(st, "loan", p.id), d = p.draft, c = l.currency || hqOf(st).wealth.currency;
  const txns = list(st, "txn");
  const cands = d.amount ? matchTxns(null, txns, { amount: Number(d.amount), date: d.date, direction: l.dir === "lent" ? "in" : "out", window: 10, name: who(st, l), taken: new Set((l.events || []).map((e) => e.txnId).filter(Boolean)) }).slice(0, 3) : [];
  const peers = list(st, "peer").filter((x) => x.person && x.person === l.person && !x.loanId && x.dir === (l.dir === "lent" ? "received" : "sent")).slice(-5);
  return `<form class="rse" data-form="loanpay" data-id="${esc(l.id)}">
    <header class="rse-h"><div><div class="eyebrow">${esc(l.name)}</div><h2>${l.dir === "lent" ? "Record a repayment" : "Record a payment"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${segmented({ name: "type", value: d.type, label: "What happened", options: [["payment", l.dir === "lent" ? "They paid" : "I paid"], ["fee", "A fee"], ["advance", "More lent"], ["writeoff", "Forgave some"], ["correction", "Correction"]] })}
    <div class="exp-amt"><label><span class="sr-only">Amount</span><input type="number" name="amount" value="${esc(d.amount)}" step="any" inputmode="decimal" placeholder="0.00" required data-focus></label><input value="${esc(c)}" disabled aria-label="Currency"></div>
    <label class="kxf"><span class="kxf-l">Date</span><span class="kx-sv"><input type="date" name="date" value="${esc(d.date)}" required></span></label>
    ${more("Split it yourself (otherwise fees, then interest, then principal)", `<div class="rse-g"><label class="kxf"><span class="kxf-l">To interest</span><span class="kx-sv"><input type="number" step="any" min="0" name="interest"></span></label><label class="kxf"><span class="kxf-l">To principal</span><span class="kx-sv"><input type="number" step="any" min="0" name="principal"></span></label></div><p class="hint small">Use this when a statement says how a payment was split.</p>`)}
    ${peers.length ? `<label class="kxf"><span class="kxf-l">It was this peer payment</span><span class="kx-sv wide"><select name="peer"><option value="">None</option>${peers.map((x) => `<option value="${esc(x.id)}">${esc(`${shortDate(x.date)} · ${x.platform} · ${money(x.amount, x.currency || c)}`)}</option>`).join("")}</select></span></label>` : ""}
    ${cands.length ? `<label class="kxf"><span class="kxf-l">Matches a bank transaction</span><span class="kx-sv wide"><select name="txn"><option value="">None</option>${cands.map((m) => { const t = txns.find((x) => x.id === m.id); return `<option value="${esc(m.id)}"${m.auto ? " selected" : ""}>${esc(`${shortDate(t.date)} · ${t.merchant || "transaction"} · ${money(t.amount, c)} (${m.why.join(", ")})`)}</option>`; }).join("")}</select></span></label>` : ""}
    <label class="kxf wide"><span class="kxf-l">Note${d.type === "correction" ? " (why: required)" : ""}</span><span class="kx-sv wide"><input name="note" maxlength="300"></span></label>
    <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer></form>`;
};
R.forms.loanpay = (f) => {
  const l = byId(H.state(), "loan", f.dataset.id); if (!l) return;
  const type = f.querySelector('input[name="type"]:checked')?.value || "payment";
  const amount = Number(f.elements.amount.value);
  if (!Number.isFinite(amount) || (type !== "correction" && !(amount > 0))) { H.toast("Enter the amount"); return; }
  const note = f.elements.note.value.trim();
  if (type === "correction" && !note) { H.toast("Say why it's corrected, so the history makes sense later"); return; }
  const ev = { id: newId("le"), date: f.elements.date.value, type, amount, note: note || undefined };
  const i = f.elements.interest?.value, pr = f.elements.principal?.value;
  if (type === "payment" && (i !== "" || pr !== "")) { ev.interest = Number(i) || 0; ev.principal = Number(pr) || 0; if (ev.interest + ev.principal > amount + 0.001) { H.toast("The split is more than the payment"); return; } }
  if (f.elements.txn?.value) ev.txnId = f.elements.txn.value;
  if (f.elements.peer?.value) ev.peerId = f.elements.peer.value;
  saveRecord("loan", { ...l, events: [...(l.events || []), ev] }, { silent: true });
  if (ev.peerId) { const p = byId(H.state(), "peer", ev.peerId); if (p) saveRecord("peer", { ...p, loanId: l.id, purpose: "repayment" }, { silent: true, quiet: true, by: "match" }); }
  if (ev.txnId) { const t = byId(H.state(), "txn", ev.txnId); if (t && !t.loanId) saveRecord("txn", { ...t, loanId: l.id }, { silent: true, quiet: true, by: "match" }); }
  const v = loanView({ ...l, events: [...(l.events || []), ev] }, H.ctx().today);
  H.closePanel(); H.toast(`Recorded. ${money(v.balance, l.currency || "USD")} ${l.dir === "lent" ? "still owed to you" : "left to pay"}.`);
};

/* ── the loan editor ── */
R.acts["loan-new"] = () => { H.openPanel({ kind: "loanedit", draft: { _new: true, dir: "lent", type: "personal", method: "zero", rateType: "none", perYear: 12, status: "active", start: H.ctx().today, currency: hqOf(H.state()).wealth.currency }, wide: true }); return false; };
R.acts["loan-edit"] = (el) => { const l = byId(H.state(), "loan", el.dataset.id); if (l) H.openPanel({ kind: "loanedit", draft: structuredClone(l), wide: true }); return false; };
R.panels.loanedit = (ctx, p) => {
  const d = p.draft, st = ctx.state;
  const ppl = list(st, "person").sort((a, b) => a.name.localeCompare(b.name));
  const accts = list(st, "account").filter((a) => ["loan", "liability", "credit"].includes(a.type));
  return `<form class="rse" data-form="loanedit" data-kind="loan" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">Loans & debt</div><h2>${d._new ? "Add a loan" : `Terms: ${esc(d.name)}`}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="rse-body"><div class="rse-main">
      ${segmented({ name: "f.dir", value: d.dir, label: "Direction", options: [["lent", "I lent money"], ["borrowed", "I borrowed money"]] })}
      <label class="kxf"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="f.name" value="${esc(d.name || "")}" required maxlength="160" placeholder="Car help for Sam" data-focus></span></label>
      ${tiles({ name: "f.type", value: d.type, compact: true, label: "Kind", options: Object.entries(TYPES).map(([v, [l, ico]]) => ({ v, label: l, ico })) })}
      <div class="kxf"><span class="kxf-l">Who</span><div class="kx-people">${ppl.map((x) => `<label class="kx-pp"><input type="radio" name="f.person" value="${esc(x.id)}"${x.id === d.person ? " checked" : ""}>${avatar(x)}<b>${esc(x.name)}</b></label>`).join("")}<label class="kx-pp"><input type="radio" name="f.person" value=""${!d.person ? " checked" : ""}><b>Someone else</b></label></div></div>
      <label class="kxf"><span class="kxf-l">Lender or borrower (if not in People)</span><span class="kx-sv wide"><input name="f.counterparty" value="${esc(d.counterparty || "")}" maxlength="120"></span></label>
      <div class="exp-amt"><label><span class="sr-only">Amount</span><input type="number" name="f.principal" value="${esc(d.principal ?? "")}" step="any" min="0" inputmode="decimal" placeholder="Original amount" required></label><input name="f.currency" value="${esc(d.currency || "USD")}" maxlength="3" aria-label="Currency"></div>
      <div class="rse-g"><label class="kxf"><span class="kxf-l">Started</span><span class="kx-sv"><input type="date" name="f.start" value="${esc(d.start || "")}"></span></label><label class="kxf"><span class="kxf-l">First payment due</span><span class="kx-sv"><input type="date" name="f.firstDue" value="${esc(d.firstDue || "")}"></span></label><label class="kxf"><span class="kxf-l">Due in full (optional)</span><span class="kx-sv"><input type="date" name="f.maturity" value="${esc(d.maturity || "")}"></span></label></div>
      ${segmented({ name: "f.method", value: d.method, label: "Interest", options: [["zero", "None"], ["simple-daily", "Simple, daily"], ["monthly", "Monthly on balance"], ["amortizing", "Amortizing"]] })}
      <div class="lne-rate"${d.method === "zero" ? " hidden" : ""}>${slider({ name: "f.ratePct", value: d.ratePct ?? "", min: 0, max: 30, step: 0.05, unit: "% a year", label: "Rate", marks: [[0, "0"], [5, "5"], [10, "10"], [20, "20"], [30, "30"]] })}
        ${segmented({ name: "f.rateType", value: d.rateType || "fixed", label: "Rate type", options: [["fixed", "Fixed"], ["variable", "Variable"]] })}</div>
      <div class="rse-g"><label class="kxf"><span class="kxf-l">Payment</span><span class="kx-sv"><input type="number" name="f.payment" value="${esc(d.payment ?? "")}" step="any" min="0" inputmode="decimal"><em>${esc(d.currency || "USD")}</em></span></label>
        <label class="kxf"><span class="kxf-l">How often</span><span class="kx-sv wide"><select name="f.perYear">${[[12, "Monthly"], [26, "Every two weeks"], [52, "Weekly"], [4, "Quarterly"], [1, "Yearly"]].map(([v, l]) => `<option value="${v}"${Number(d.perYear || 12) === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
        <label class="kxf"><span class="kxf-l">Number of payments (optional)</span><span class="kx-sv"><input type="number" name="f.n" value="${esc(d.n ?? "")}" min="1" max="1200" step="1"></span></label></div>
      ${more("Status, documents, grace period, day count and notes", `${segmented({ name: "f.status", value: d.status || "active", label: "Status", options: [["active", "Active"], ["paid", "Paid off"], ["written-off", "Written off"], ["restructured", "Restructured"], ["paused", "Paused"]] })}
        <div class="rse-g"><label class="kxf"><span class="kxf-l">Grace period (days)</span><span class="kx-sv"><input type="number" name="f.graceDays" value="${esc(d.graceDays ?? "")}" min="0" max="3650"></span></label><label class="kxf"><span class="kxf-l">Day count (simple interest)</span><span class="kx-sv wide"><select name="f.dayCount"><option value="365"${d.dayCount !== 360 ? " selected" : ""}>365 days</option><option value="360"${d.dayCount === 360 ? " selected" : ""}>360 days</option></select></span></label>
        ${accts.length ? `<label class="kxf"><span class="kxf-l">Tracked as an account</span><span class="kx-sv wide"><select name="f.accountId"><option value="">No</option>${accts.map((a) => `<option value="${esc(a.id)}"${a.id === d.accountId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></span></label>` : ""}</div>
        <label class="kxf wide"><span class="kxf-l">Fees in the agreement</span><span class="kx-sv wide"><input name="f.fees" value="${esc(d.fees || "")}" maxlength="500"></span></label>
        <label class="kxf wide"><span class="kxf-l">Notes</span><textarea name="f.notes" rows="3">${esc(d.notes || "")}</textarea></label>
        <p class="hint small">Only the terms you enter are used: nothing is assumed about a loan's interest method. A rate change is recorded from its date (Edit, then add it under the loan's history).</p>`)}
      ${more("Fixed premium, custom plan, late fee, payment order and other obligations", `<div class="rse-g"><label class="kxf"><span class="kxf-l">Fixed premium (owed on top)</span><span class="kx-sv"><input type="number" name="f.premium" value="${esc(d.premium ?? "")}" step="any" min="0" inputmode="decimal"><em>${esc(d.currency || "USD")}</em></span></label>
          <label class="kxf"><span class="kxf-l">Late fee in the agreement</span><span class="kx-sv"><input type="number" name="f.lateFee" value="${esc(d.lateFee ?? "")}" step="any" min="0" inputmode="decimal"><em>${esc(d.currency || "USD")}</em></span></label></div>
        ${segmented({ name: "f.allocation", value: d.allocation || "standard", label: "Payments pay off", options: [["standard", "Fees, interest, then principal"], ["principal-first", "Principal first"]] })}
        <label class="kxf wide"><span class="kxf-l">Custom plan: one instalment per line, “date amount note” <small>(replaces the level payment)</small></span><textarea name="x.custom" rows="4" placeholder="2027-02-01 250 first payment&#10;2027-03-15 400">${esc((d.custom || []).map((r) => `${r.date} ${r.amount}${r.note ? ` ${r.note}` : ""}`).join("\n"))}</textarea></label>
        <label class="kxf wide"><span class="kxf-l">Other obligations: one per line, optional “| date”</span><textarea name="x.noncash" rows="3" placeholder="Return the trailer | 2027-02-10">${esc((d.noncash || []).map((o) => `${o.text}${o.due ? ` | ${o.due}` : ""}`).join("\n"))}</textarea></label>
        <p class="hint small">A late fee is never added for you: when a payment is late, the loan shows the fee so you can record it if it applies. A fixed premium counts as interest charged up front.</p>`)}
    </div><div class="rse-side" role="complementary" aria-label="Preview">${preview("loan", loanPreview(d))}</div></div>
    <footer class="rse-f">${!d._new ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="loan" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${d._new ? "Add loan" : "Save"}</button></footer></form>`;
};
function loanPreview(d) {
  const c = d.currency || "USD";
  if (!(Number(d.principal) > 0)) return `<span class="kx-prev-l">Preview</span><p class="hint small">Enter the amount to see the schedule.</p>`;
  const n = Number(d.n) || null, pay = Number(d.payment) || null;
  if (!n && !pay) return `<span class="kx-prev-l">Preview</span><p class="hint small">Add a payment amount or a number of payments to see when it's repaid.</p>`;
  const s = schedule({ principal: Number(d.principal), ratePct: d.method === "zero" ? 0 : Number(d.ratePct) || 0, perYear: Number(d.perYear) || 12, n: pay ? undefined : n, method: d.method === "zero" ? "zero" : "amortizing", start: d.firstDue ? stepBack(d.firstDue, Number(d.perYear) || 12) : d.start, paymentAmount: pay, cur: c });
  const lvl = !pay && n ? levelPayment(Number(d.principal), d.method === "zero" ? 0 : Number(d.ratePct) || 0, Number(d.perYear) || 12, n) : null;
  return `<span class="kx-prev-l">Preview (projection)</span><div class="bie-prev">
    ${lvl ? `<div><small>Level payment</small><b>${money(lvl, c)}</b></div>` : ""}
    <div><small>Payments</small><b>${s.never ? "—" : s.periods}</b></div>
    <div><small>Total interest</small><b>${money(s.totalInterest, c)}</b></div>
    <div><small>Total repaid</small><b>${money(s.totalPaid, c)}</b></div>
    <div><small>Repaid by</small><span>${s.never ? "never at this payment" : s.payoffDate ? `${MO[Number(s.payoffDate.slice(5, 7)) - 1]} ${s.payoffDate.slice(0, 4)}` : "—"}</span></div>
  </div>`;
}
const stepBack = (k, perYear) => { const [y, m, dd] = k.split("-").map(Number); if (perYear === 12) return new Date(Date.UTC(y, m - 2, dd)).toISOString().slice(0, 10); return addDays(k, -Math.round(365 / perYear)); };
previews.loan = (form) => {
  const v = (n) => form.elements[n]?.value;
  const on = (n) => form.querySelector(`input[name="${n}"]:checked`)?.value;
  const d = { principal: v("f.principal"), currency: (v("f.currency") || "USD").toUpperCase(), method: on("f.method"), ratePct: v("f.ratePct"), perYear: v("f.perYear"), n: v("f.n"), payment: v("f.payment"), firstDue: v("f.firstDue"), start: v("f.start") };
  form.querySelector(".lne-rate")?.toggleAttribute("hidden", d.method === "zero");
  return loanPreview(d);
};
R.forms.loanedit = async (f) => {
  const p = H.panel(); if (!p) return;
  const { readRecordForm } = await import("./kit.js");
  const { _new, ...base } = p.draft;
  const raw = readRecordForm(f, base);
  if (raw.currency) raw.currency = String(raw.currency).toUpperCase();
  const planLines = f.elements["x.custom"]?.value ?? null, obLines = f.elements["x.noncash"]?.value ?? null;
  if (planLines != null) {
    const bad = [];
    raw.custom = planLines.split("\n").map((x) => x.trim()).filter(Boolean).map((line) => { const m = line.match(/^(\d{4}-\d{2}-\d{2})\s+([\d.,]+)\s*(.*)$/); if (!m) { bad.push(line); return null; } return { date: m[1], amount: Number(m[2].replace(/,/g, "")), note: m[3] || undefined }; }).filter(Boolean);
    if (bad.length) { H.toast(`Couldn't read ${bad.length === 1 ? "this line" : `${bad.length} lines`} of the plan: “${bad[0].slice(0, 40)}”. Use “2027-02-01 250”.`); return; }
  }
  if (obLines != null) {
    const prevOb = base.noncash || [];
    raw.noncash = obLines.split("\n").map((x) => x.trim()).filter(Boolean).map((line) => { const [text, due] = line.split("|").map((x) => x.trim()); const old = prevOb.find((o) => o.text === text); return { id: old?.id || newId("ob"), text, due: /^\d{4}-\d{2}-\d{2}$/.test(due || "") ? due : undefined, done: old?.done || false }; });
  }
  if (raw.method === "zero") { raw.ratePct = undefined; raw.rateType = "none"; }
  // a changed rate on an existing loan is a fact from today, not a rewrite of the past
  if (!_new && base.method !== "zero" && raw.ratePct != null && Number(raw.ratePct) !== Number(base.ratePct)) {
    raw.rates = [...(base.rates || []), { date: H.ctx().today, ratePct: Number(raw.ratePct), note: `Changed from ${base.ratePct ?? 0}%` }];
    raw.ratePct = base.ratePct;
  }
  const rec = saveRecord("loan", raw);
  if (rec) { H.closePanel(); if (_new) location.hash = `#/loans?id=${encodeURIComponent(rec.id)}`; H.toast(_new ? "Loan added" : "Saved"); }
};

/* ── the calculator (hypothetical) ── */
function calcPage(ctx) {
  const q = ctx.params || {};
  const P = Number(q.p) || 20000, r = Number(q.r ?? 6), per = Number(q.f) || 12, years = Number(q.y) || 5, extra = Number(q.x) || 0, pay = Number(q.pay) || null;
  const c = hqOf(ctx.state).wealth.currency;
  const base = schedule({ principal: P, ratePct: r, perYear: per, n: pay ? undefined : Math.round(years * per), paymentAmount: pay, cur: c, start: ctx.today });
  const withX = extra ? schedule({ principal: P, ratePct: r, perYear: per, n: pay ? undefined : Math.round(years * per), paymentAmount: pay, extra, cur: c, start: ctx.today }) : null;
  const shorter = schedule({ principal: P, ratePct: r, perYear: per, n: Math.max(1, Math.round((years - 1) * per)), cur: c, start: ctx.today });
  const longer = schedule({ principal: P, ratePct: r, perYear: per, n: Math.round((years + 2) * per), cur: c, start: ctx.today });
  const rowFor = (s) => (s?.rows?.[0] ? s.rows[0].payment : null);
  return `${header(ctx, { title: "Loan calculator", eyebrow: "Loans & debt", actions: `<a class="btn" href="#/loans">All loans</a>` })}
  <p class="hint">${icon("spark")} A what-if: it doesn't change any loan. Level payments, interest compounded each period, rounded to the cent.</p>
  <form class="card lcx" data-form="calc-noop">
    <div class="lcx-g">
      ${slider({ name: "c.p", value: P, min: 500, max: 500000, step: 500, unit: c, label: "Amount", marks: [[10000, "10k"], [100000, "100k"], [250000, "250k"], [500000, "500k"]] })}
      ${slider({ name: "c.r", value: r, min: 0, max: 25, step: 0.05, unit: "%", label: "Interest rate (a year)", marks: [[0, "0"], [5, "5"], [10, "10"], [25, "25"]] })}
      ${slider({ name: "c.y", value: years, min: 1, max: 30, step: 0.5, unit: "years", label: "Term", marks: [[1, "1"], [5, "5"], [15, "15"], [30, "30"]] })}
      ${slider({ name: "c.x", value: extra, min: 0, max: 2000, step: 10, unit: `${c} extra`, label: "Extra each payment" })}
      ${segmented({ name: "c.f", value: String(per), label: "Payments", options: [["12", "Monthly"], ["26", "Every 2 weeks"], ["52", "Weekly"]] })}
    </div>
  </form>
  <div class="lcx-out">
    <div class="tw-kpi"><span>Payment</span><b data-count="${rowFor(base) ?? 0}">${rowFor(base) != null ? money(rowFor(base), c) : "—"}</b><em>${({ 12: "a month", 26: "every two weeks", 52: "a week" })[per]}</em></div>
    <div class="tw-kpi"><span>Total interest</span><b>${money(base.totalInterest, c)}</b><em>${plural(base.periods, "payment")}</em></div>
    <div class="tw-kpi"><span>Repaid by</span><b>${base.payoffDate ? `${MO[Number(base.payoffDate.slice(5, 7)) - 1]} ${base.payoffDate.slice(0, 4)}` : "—"}</b><em>from today</em></div>
    ${withX ? `<div class="tw-kpi pos"><span>With ${money(extra, c)} extra</span><b>${money(base.totalInterest - withX.totalInterest, c)} less</b><em>interest · ${plural(base.periods - withX.periods, "payment")} sooner</em></div>` : ""}
  </div>
  <div class="tw-cols">
    ${section("Shorter or longer", `<table class="tmo-t"><thead><tr><th>Term</th><th class="r">Payment</th><th class="r">Interest</th></tr></thead><tbody>${[[`${years - 1} years`, shorter], [`${years} years`, base], [`${years + 2} years`, longer]].filter(([, s]) => s.rows.length).map(([l, s]) => `<tr><td>${esc(l)}</td><td class="r">${money(rowFor(s), c)}</td><td class="r">${money(s.totalInterest, c)}</td></tr>`).join("")}</tbody></table>`, { ico: "scale" })}
    ${section("Schedule", `<div class="lnp-t"><table><thead><tr><th>#</th><th class="r">Payment</th><th class="r">Interest</th><th class="r">Principal</th><th class="r">Left</th></tr></thead><tbody>${(withX || base).rows.slice(0, 120).map((x) => `<tr><td>${x.n}</td><td class="r">${money(x.payment, c)}</td><td class="r">${money(x.interest, c)}</td><td class="r">${money(x.principal, c)}</td><td class="r">${money(x.balance, c)}</td></tr>`).join("")}</tbody></table></div>`, { ico: "calendar" })}
  </div>`;
}
R.forms["calc-noop"] = () => {};
// the sliders and boxes update the address (so a what-if can be bookmarked) and the numbers
let calcT;
document.addEventListener("input", (e) => {
  const n = e.target.name || e.target.closest("[data-ix=slide]")?.querySelector("input[type=number]")?.name;
  if (!n || !n.startsWith("c.") || H?.ctx?.().page !== "loans") return;
  clearTimeout(calcT);
  calcT = setTimeout(() => {
    const f = e.target.closest("form");
    const val = (k) => f.querySelector(`input[name="c.${k}"]:checked`)?.value ?? f.elements[`c.${k}`]?.value;
    H.setRouteParams({ calc: "1", p: val("p"), r: val("r"), y: val("y"), x: val("x"), f: val("f") });
  }, 220);
});
document.addEventListener("change", (e) => { if (e.target.name === "c.f" && H?.ctx?.().page === "loans") { const q = { ...(H.ctx().params || {}), f: e.target.value }; H.setRouteParams(q); } });
