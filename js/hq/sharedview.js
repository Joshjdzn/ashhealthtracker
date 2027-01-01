/* ──────────────────────────────────────────────────────────────────────────
   Shared expenses and peer payments (Sprint 07, milestone 21): one ledger of
   shared costs and the Venmo, Zelle, Cash App, PayPal, bank and cash payments
   between you and other people, with a profile per person. Travel reads the
   same records, so a dinner on a trip and a utility bill at home settle the
   same way. A payment linked to its bank transaction is counted once.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, shortDate, plural, relDays } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { peopleBalances, loanView } from "./wealth2.js";
import { avatar } from "./ix.js";
import { matchTxns, duplicates } from "./links.js";
import { parseCSV } from "./csv.js";
import { openExp } from "./tripplan.js";

const PLAT = { venmo: "Venmo", zelle: "Zelle", cashapp: "Cash App", paypal: "PayPal", applecash: "Apple Cash", bank: "Bank transfer", cash: "Cash", other: "Other" };
const PURP = { unclassified: "Not classified", shared: "Their share", reimbursement: "Repaying a shared cost", purchase: "A purchase", gift: "Gift", loan: "Loan", repayment: "Loan repayment", interest: "Interest", transfer: "Between my accounts" };

function sctx(ctx) {
  const st = ctx.state, hq = hqOf(st), cur = hq.wealth.currency || "USD";
  const rates = Object.fromEntries(Object.entries(hq.wealth.fx || {}).map(([c, v]) => [c, { rate: v.rate, asOf: v.date, estimated: v.source === "estimate" }]));
  const peers = list(st, "peer"), expenses = list(st, "expense"), loans = list(st, "loan"), people = list(st, "person"), reservations = list(st, "reservation"), txns = list(st, "txn");
  const pb = peopleBalances({ expenses, peers, loans, reservations, cur, rates, today: ctx.today });
  return { st, cur, rates, peers, expenses, loans, people, reservations, txns, pb: pb.people, missing: pb.missing, today: ctx.today };
}
const nameOf = (s, id) => s.people.find((p) => p.id === id)?.name || "Someone";

R.pages.shared = {
  title: "Shared expenses",
  render: (ctx) => {
    const s = sctx(ctx);
    if (ctx.params?.p) return personPage(ctx, s, ctx.params.p);
    const ids = Object.keys(s.pb);
    const owed = ids.reduce((a, id) => a + s.pb[id].owesMe, 0), owe = ids.reduce((a, id) => a + s.pb[id].iOwe, 0);
    const f = ctx.params?.f || "";
    const feed = [
      ...s.expenses.filter((e) => !e.archived && (e.split?.mode && e.split.mode !== "payer")).map((e) => ({ k: "expense", date: e.date || e.createdAt?.slice(0, 10) || "", rec: e })),
      ...s.peers.filter((p) => !p.archived).map((p) => ({ k: "peer", date: p.date, rec: p })),
    ].filter((x) => !f || (f === "review" ? x.k === "peer" && (x.rec.purpose === "unclassified" || (!x.rec.txnId && x.rec.platform !== "cash" && x.rec.status === "completed")) : f === "trips" ? x.rec.tripId : x.k === f)).sort((a, b) => b.date.localeCompare(a.date));
    const review = s.peers.filter((p) => p.purpose === "unclassified" || (!p.txnId && p.platform !== "cash" && p.status === "completed")).length;
    return `${header(ctx, { title: "Shared expenses", actions: `<button type="button" class="btn" data-act="venmo-import">${icon("upload")}<span>Import Venmo CSV</span></button><button type="button" class="btn" data-act="peer-new">${icon("handshake")}<span>Payment</span></button><button type="button" class="btn primary" data-act="shx-new">${icon("plus")}<span>Shared expense</span></button>` })}
    <div class="tw-kpis k4 tmo-k">${[["Owed to you", money(owed, s.cur), "from shared costs"], ["You owe", money(owe, s.cur), ""], ["People", String(ids.length), "with shared records"], ["To review", String(review), "unclassified or not matched to the bank"]].map(([l, v, x]) => `<div class="tw-kpi"><span>${esc(l)}</span><b>${v}</b>${x ? `<em>${esc(x)}</em>` : ""}</div>`).join("")}</div>
    ${ids.length ? `<div class="shp-grid">${ids.sort((a, b) => Math.abs(s.pb[b].net) - Math.abs(s.pb[a].net)).map((id) => { const p = s.pb[id]; const pr = s.people.find((x) => x.id === id) || { id, name: "Someone" }; return `<a class="shp" href="#/shared?p=${encodeURIComponent(id)}">${avatar(pr, "")}<span><b>${esc(pr.name)}</b><small>${esc([p.expenses.length ? plural(p.expenses.length, "shared cost") : "", p.payments.length ? plural(p.payments.length, "payment") : "", p.loans.length ? plural(p.loans.length, "loan") : ""].filter(Boolean).join(" · "))}</small></span><em class="${p.owesMe ? "pos" : p.iOwe ? "neg" : ""}">${p.owesMe ? `owes you ${money(p.owesMe, s.cur)}` : p.iOwe ? `you owe ${money(p.iOwe, s.cur)}` : "square"}</em>${p.loanOwesMe ? `<small class="shp-l">+ ${money(p.loanOwesMe, s.cur)} on a loan</small>` : p.loanIOwe ? `<small class="shp-l">you owe ${money(p.loanIOwe, s.cur)} on a loan</small>` : ""}</a>`; }).join("")}</div>` : ""}
    <div class="kx-seg sm" role="group" aria-label="Show">${[["", "Everything"], ["expense", "Shared costs"], ["peer", "Payments"], ["trips", "From trips"], ["review", `To review · ${review}`]].map(([v, l]) => `<button type="button" class="kx-sgb${f === v ? " on" : ""}" aria-pressed="${f === v}" data-act="shx-f" data-v="${v}">${esc(l)}</button>`).join("")}</div>
    ${feed.length ? `<ul class="shl">${feed.slice(0, 150).map((x) => feedRow(s, x)).join("")}</ul>` : section("", empty({ ico: "handshake", title: f ? "Nothing here" : "No shared costs yet", text: "Split a bill, or record a Venmo or Zelle payment. Trips add their shared costs here too.", action: `<button type="button" class="btn primary" data-act="shx-new">Shared expense</button>` }))}
    ${s.missing.length ? `<p class="hint small">${plural(s.missing.length, "record")} in another currency ${s.missing.length === 1 ? "isn't" : "aren't"} in these balances until there's an exchange rate.</p>` : ""}
    <p class="hint small">${icon("lock")} Records only: Ash HQ can't send or request money. A payment linked to its bank transaction counts once — it isn't income or spending on top.</p>`;
  },
};
function feedRow(s, x) {
  if (x.k === "expense") {
    const e = x.rec, amt = e.actual ?? e.estimate;
    return `<li class="shl-e"><button type="button" class="shl-b" data-act="exp-edit" data-id="${esc(e.id)}"><span class="shl-i">${icon("receipt")}</span><span class="shl-t"><b>${esc(e.title)}</b><small>${esc([e.date ? shortDate(e.date) : "", e.paidBy === "me" || !e.paidBy ? "you paid" : `${nameOf(s, e.paidBy)} paid`, (e.split?.among || []).filter((id) => id !== "me").map((id) => nameOf(s, id)).join(", "), e.tripId ? "trip" : "", e.actual == null ? "estimate" : ""].filter(Boolean).join(" · "))}</small></span><b class="shl-a">${money(amt, e.currency || s.cur)}</b></button></li>`;
  }
  const p = x.rec;
  const cands = !p.txnId && p.platform !== "cash" && p.status === "completed" ? matchTxns(null, s.txns, { amount: p.amount, date: p.date, direction: p.dir === "received" ? "in" : "out", window: 5, name: PLAT[p.platform], taken: new Set(s.peers.map((q) => q.txnId).filter(Boolean)) }) : [];
  return `<li class="shl-p ${p.dir}"><button type="button" class="shl-b" data-act="hq-edit" data-kind="peer" data-id="${esc(p.id)}"><span class="shl-i">${icon(p.dir === "received" ? "download" : "send")}</span><span class="shl-t"><b>${esc(p.dir === "received" ? `${p.person ? nameOf(s, p.person) : p.name || "Someone"} paid you` : `You paid ${p.person ? nameOf(s, p.person) : p.name || "someone"}`)}</b><small>${esc([shortDate(p.date), PLAT[p.platform], PURP[p.purpose], p.status !== "completed" ? p.status : "", p.txnId ? "matched to the bank" : "", p.note].filter(Boolean).join(" · "))}</small></span><b class="shl-a ${p.dir === "received" ? "pos" : ""}">${p.dir === "received" ? "+" : "−"}${money(p.amount, p.currency || s.cur)}</b></button>
    ${cands[0] ? `<span class="shl-m">${icon("swap")}Bank: ${esc(s.txns.find((t) => t.id === cands[0].id)?.merchant || "transaction")} ${esc(shortDate(s.txns.find((t) => t.id === cands[0].id)?.date))} · ${esc(cands[0].why.join(", "))}<button type="button" class="btn xs" data-act="peer-link" data-id="${esc(p.id)}" data-txn="${esc(cands[0].id)}">Same payment</button></span>` : ""}</li>`;
}
R.acts["shx-f"] = (el) => { H.setRouteParams({ f: el.dataset.v }); return false; };
R.acts["shx-new"] = () => { openExp({ date: H.ctx().today }); return false; };
R.acts["peer-link"] = (el) => {
  const p = byId(H.state(), "peer", el.dataset.id), t = byId(H.state(), "txn", el.dataset.txn);
  if (!p || !t) return false;
  saveRecord("peer", { ...p, txnId: t.id }, { silent: true, by: "match" });
  // the bank side is a reimbursement (or a transfer) now, so it isn't income or spending twice
  const kind = ["reimbursement", "shared"].includes(p.purpose) ? "reimbursement" : p.purpose === "transfer" ? "transfer" : t.kind;
  saveRecord("txn", { ...t, kind, catBy: t.catBy || "you" }, { silent: true, quiet: true, by: "match" });
  H.toast("Linked: one payment, counted once");
  return false;
};

function personPage(ctx, s, id) {
  const p = s.pb[id];
  const pr = s.people.find((x) => x.id === id) || { id, name: "Someone" };
  if (!p) return `${header(ctx, { title: pr.name, eyebrow: "Shared expenses" })}${section("", empty({ ico: "people", title: "Nothing shared with them yet", action: `<a class="btn" href="#/shared">Back</a>` }))}`;
  const hist = [...p.expenses.map((e) => ({ date: e.date || "", k: "expense", e })), ...p.payments.map((x) => ({ date: x.date, k: "peer", x }))].sort((a, b) => b.date.localeCompare(a.date));
  return `${header(ctx, { title: pr.name, eyebrow: "Shared expenses", actions: `<button type="button" class="btn" data-act="shx-new-with" data-person="${esc(id)}">${icon("plus")}<span>Shared expense</span></button><button type="button" class="btn primary" data-act="peer-new" data-person="${esc(id)}"${p.owesMe ? ` data-amount="${p.owesMe}" data-dir="received"` : p.iOwe ? ` data-amount="${p.iOwe}" data-dir="sent"` : ""}>${icon("handshake")}<span>Record a payment</span></button>` })}
  <section class="card shpp">${avatar(pr, "")}<div><span class="hs-l">${p.owesMe ? "Owes you" : p.iOwe ? "You owe" : "Shared costs"}</span><b class="${p.owesMe ? "pos" : p.iOwe ? "neg" : ""}">${money(p.owesMe || p.iOwe || 0, s.cur)}</b><span class="hs-s">${p.owesMe || p.iOwe ? "from shared costs and repayments" : "all square"}</span></div>
    <div class="shpp-k">${[["You paid for them", p.sharedPaidByMe], ["They paid for you", p.sharedPaidByThem], ["They repaid you", p.settledIn], ["You repaid them", p.settledOut]].map(([l, v]) => `<span><small>${l}</small><b>${money(v, s.cur)}</b></span>`).join("")}</div></section>
  ${p.loans.length ? section("Loans", `<ul class="hq-list">${p.loans.map(({ l, v }) => `<li><a class="hq-row" href="#/loans?id=${encodeURIComponent(l.id)}"><span class="rt"><b>${esc(l.name)}</b><span>${l.dir === "lent" ? "you lent" : "you borrowed"} ${money(l.principal, l.currency || s.cur)}${v.late.length ? " · behind the schedule" : ""}</span></span><span class="rv">${money(v.balance, v.currency)} left</span></a></li>`).join("")}</ul><p class="hint small">Loans are kept apart from shared-cost balances.</p>`, { ico: "bank" }) : ""}
  ${p.gifts.length ? section("Gifts", `<p class="hint small">${plural(p.gifts.length, "gift")} (${money(p.gifts.reduce((a, g) => a + g.amount, 0), s.cur)}): gifts don't change what anyone owes.</p>`, { ico: "spark" }) : ""}
  ${section("History", hist.length ? `<ul class="shl">${hist.map((h) => feedRow(s, h.k === "expense" ? { k: "expense", rec: h.e } : { k: "peer", rec: h.x })).join("")}</ul>` : `<p class="hint small">No records yet.</p>`, { ico: "history" })}
  <p class="hint small"><a class="linkish" href="#/people">${esc(pr.name)}'s People record</a></p>`;
}
R.acts["shx-new-with"] = (el) => { openExp({ date: H.ctx().today, split: { mode: "equal", among: ["me", el.dataset.person] } }); return false; };

/* ── Venmo CSV import: preview, duplicates left out, nothing guessed ── */
/** Venmo statement rows → peer payment drafts. Columns are found by their header names; unknown people stay as names. */
export function venmoRows(text, { people = [], me = "" } = {}) {
  const rows = parseCSV(text);
  const hi = rows.findIndex((r) => r.some((c) => /^datetime$/i.test(String(c).trim())) && r.some((c) => /amount/i.test(c)));
  if (hi < 0) return { ok: false, why: "This doesn't look like a Venmo statement (no Datetime and Amount columns)", rows: [] };
  const h = rows[hi].map((c) => String(c).trim().toLowerCase());
  const col = (re) => h.findIndex((c) => re.test(c));
  const ci = { id: col(/^id$/), dt: col(/^datetime$/), type: col(/^type$/), status: col(/^status$/), note: col(/^note$/), from: col(/^from$/), to: col(/^to$/), amt: col(/^amount \(total\)$|^amount$/) };
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    const raw = String(r[ci.amt] || "").replace(/[$,\s]/g, "");
    const m = /^([+-])?(\d+(?:\.\d+)?)$/.exec(raw);
    const dt = String(r[ci.dt] || "").slice(0, 10);
    if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
    const dir = raw.startsWith("-") ? "sent" : "received";
    const other = String(dir === "sent" ? r[ci.to] : r[ci.from] || "").trim();
    const person = people.find((p) => p.name && other && p.name.toLowerCase() === other.toLowerCase())?.id;
    out.push({ date: dt, dir, amount: Number(m[2]), currency: "USD", platform: "venmo", ref: String(r[ci.id] || "").slice(0, 80) || undefined, note: String(r[ci.note] || "").slice(0, 500) || undefined, person, name: person ? undefined : other.slice(0, 120) || undefined, status: /complete/i.test(r[ci.status] || "") ? "completed" : /pend/i.test(r[ci.status] || "") ? "pending" : "completed", purpose: "unclassified", source: "import" });
  }
  return { ok: true, rows: out };
}
R.acts["venmo-import"] = () => {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = ".csv,text/csv";
  inp.onchange = async () => {
    const f = inp.files?.[0]; if (!f) return;
    if (f.size > 5e6) { H.toast("That file is over 5 MB"); return; }
    const st = H.state();
    const r = venmoRows(await f.text(), { people: list(st, "person") });
    if (!r.ok) { H.toast(r.why); return; }
    const have = list(st, "peer");
    const rows = r.rows.map((x) => ({ ...x, dup: duplicates("peer", { id: "new", ...x }, have)[0] || null }));
    H.openPanel({ kind: "venmoprev", rows, file: f.name });
  };
  inp.click();
  return false;
};
R.panels.venmoprev = (ctx, p) => {
  const fresh = p.rows.filter((x) => !x.dup);
  return `<div class="rse"><header class="rse-h"><div><div class="eyebrow">Import · ${esc(p.file)}</div><h2>${plural(p.rows.length, "payment")} found</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">Each becomes a peer payment marked “not classified” for you to sort (their share, a repayment, a gift…). ${p.rows.length - fresh.length ? `${plural(p.rows.length - fresh.length, "payment")} already in Ash HQ (same reference) ${p.rows.length - fresh.length === 1 ? "is" : "are"} left out.` : ""} People are matched by exact name; anyone else keeps the name from the file.</p>
    <ul class="shl">${p.rows.slice(0, 60).map((x) => `<li class="shl-p ${x.dir}${x.dup ? " dup" : ""}"><span class="shl-b"><span class="shl-i">${icon(x.dir === "received" ? "download" : "send")}</span><span class="shl-t"><b>${esc(x.dir === "received" ? `${x.name || byId(ctx.state, "person", x.person)?.name || "Someone"} paid you` : `You paid ${x.name || byId(ctx.state, "person", x.person)?.name || "someone"}`)}</b><small>${esc([x.date, x.note, x.dup ? "already imported" : ""].filter(Boolean).join(" · "))}</small></span><b class="shl-a">${x.dir === "received" ? "+" : "−"}${money(x.amount, "USD")}</b></span></li>`).join("")}</ul>
    <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" data-act="venmo-go"${fresh.length ? "" : " disabled"}>Import ${plural(fresh.length, "payment")}</button></footer></div>`;
};
R.acts["venmo-go"] = () => {
  const p = H.panel(); if (!p) return false;
  H.leaveDemo?.();
  const batch = `imp_${Date.now().toString(36)}`;
  let n = 0;
  for (const { dup, ...x } of p.rows) if (!dup) { saveRecord("peer", { ...x, importId: batch, prov: { via: "import", label: "Venmo CSV", batch } }, { silent: true, quiet: true, by: "import" }); n++; }
  H.closePanel(); H.render(); H.toast(`${plural(n, "payment")} imported: sort them under “To review”`);
  return false;
};
