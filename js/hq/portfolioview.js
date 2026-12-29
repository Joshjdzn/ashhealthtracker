/* ──────────────────────────────────────────────────────────────────────────
   Wealth → Portfolio (#/portfolio): what you hold across Fidelity, Vanguard,
   Robinhood, Coinbase and any other broker whose file you import, how it's
   split, what it cost, what it earned, and how fresh each account is.

   Values are recorded (from a file, as of its date); totals, shares and
   unrealized gains are calculated; realized gains are estimated with average
   cost. Nothing here buys, sells or recommends either.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, plural, shortDate, relDays } from "./kit.js";
import { R, H, list, byId, saveRecord, deleteRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { portfolio, bySymbol, realizedGains, investmentIncome, netContributions, portfolioNotes, CLASSES } from "./invest.js";
import { tradeHash } from "./institutions.js";

const cur = (ctx) => hqOf(ctx.state).wealth.currency;
const pct = (f, d = 0) => (f == null ? "—" : `${(f * 100).toFixed(d)}%`);
const signedMoney = (v, c) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${money(Math.abs(v), c)}`);
const ACTION = { buy: "Bought", sell: "Sold", dividend: "Dividend", interest: "Interest", reinvest: "Reinvested", fee: "Fee", deposit: "Deposit", withdrawal: "Withdrawal", transfer_in: "Transferred in", transfer_out: "Transferred out", split: "Split", convert: "Converted", sweep: "Cash sweep", other: "Other" };

/** Where each institution keeps its export. From their help pages; menus move, so it says what to look for. */
export const HOW_TO_EXPORT = [
  { inst: "Fidelity", files: "Positions, and Account history", how: "On fidelity.com: Positions → Download (CSV). Activity & Orders → History → Download." },
  { inst: "Vanguard", files: "Holdings and transactions in one file", how: "On vanguard.com: Activity (Transaction history) → Download → a spreadsheet-compatible CSV, choosing the date range and accounts." },
  { inst: "Robinhood", files: "Account activity", how: "In the app or website: Account → Reports and statements → Reports → generate an account activity report (CSV). It can take a while to be ready." },
  { inst: "Coinbase", files: "Transaction history", how: "On coinbase.com: Profile → Statements (Reports) → Transaction history → Generate report → CSV." },
  { inst: "Chase", files: "Checking, savings and card activity", how: "On chase.com: open the account → the download icon above the activity → Spreadsheet (CSV). Each download holds up to about 1,000 transactions." },
];

R.pages.portfolio = {
  title: "Portfolio",
  render: (ctx) => {
    const st = ctx.state, c = cur(ctx), k = ctx.today;
    const holds = list(st, "holding");
    const trades = list(st, "trade");
    const accts = list(st, "account");
    const name = (id) => byId(st, "account", id)?.name || "An account";
    const head = header(ctx, { title: "Portfolio", sub: `${icon("lock")} From the files you import: values are as of each file's date. Totals and gains are calculated; realized gains are estimated.`, actions: `<button type="button" class="btn primary" data-act="csv-open">${icon("upload")}<span>Import a file</span></button>` });
    if (!holds.length && !trades.length) {
      return `${head}<section class="card">${empty({ ico: "trend", title: "Bring in your investments", text: "Import the positions or activity file your broker exports. Ash HQ recognises Fidelity, Vanguard, Robinhood and Coinbase files (and Chase for bank activity), shows a preview, and imports only what you confirm. No passwords, and nothing can be traded from here.", action: `<button type="button" class="btn primary" data-act="csv-open">${icon("upload")}<span>Import a file</span></button>` })}</section>
        ${howTo()}`;
    }
    const pf = portfolio(holds, k);
    const syms = bySymbol(holds);
    const year = k.slice(0, 4);
    const rg = realizedGains(trades, `${year}-01-01`, k);
    const inc = investmentIncome(trades, `${year}-01-01`, k);
    const net = netContributions(trades, `${year}-01-01`, k);
    const notes = portfolioNotes(pf, syms, { names: Object.fromEntries(accts.map((a) => [a.id, a.name])) });
    const oldest = pf.byAccount.reduce((m, a) => (a.asOf < m ? a.asOf : m), k);
    const stat = (label, value, sub, tag) => `<div class="pf-stat"><span class="hs-l">${esc(label)}${tag ? ` <em class="pf-tag ${tag}">${tag}</em>` : ""}</span><b>${value}</b><span class="pf-sub">${sub}</span></div>`;
    return `${head}
      <section class="pf-top card">
        ${stat("Value", money(pf.total, c, { cents: false }), pf.byAccount.length ? `${plural(pf.byAccount.length, "account")} · as of ${esc(shortDate(oldest))}${oldest !== k ? ` or later` : ""}` : "", "recorded")}
        ${stat("Unrealized gain", pf.cost.gain == null ? "Unknown" : signedMoney(pf.cost.gain, c), pf.cost.of ? `on ${pct(pf.cost.coverage)} of value with a known cost` : "", "calculated")}
        ${stat(`Realized in ${year}`, rg.sales ? signedMoney(rg.realized, c) : "None", `${plural(rg.sales, "sale")}${rg.unknown.length ? `, ${rg.unknown.length} without known cost` : ""}`, "estimated")}
        ${stat(`Dividends & interest ${year}`, money(inc.dividends + inc.interest, c), `${inc.fees ? `${money(inc.fees, c)} in fees · ` : ""}${net ? `${signedMoney(net, c)} put in` : "no deposits"}`, "recorded")}
      </section>
      ${notes.length ? `<ul class="pf-notes">${notes.map((n) => `<li class="pf-n-${n.kind}">${icon(n.kind === "stale" ? "history" : n.kind === "cost" ? "receipt" : "pie")}<span>${esc(n.text)}</span></li>`).join("")}</ul>` : ""}
      <div class="hq-cols pf-cols"><div class="col">
        ${section("How it's split", `<ul class="pf-alloc">${pf.byClass.map((x) => `<li><span class="pf-al">${esc(x.label)}</span><span class="pf-bar" role="img" aria-label="${esc(`${x.label} ${pct(x.share)}`)}"><i class="cl-${esc(x.id)}" style="width:${Math.max(1, (x.share || 0) * 100)}%"></i></span><b>${pct(x.share)}</b><em>${money(x.value, c, { cents: false })}</em></li>`).join("")}</ul>
          <p class="hint small">Asset classes are guessed from each holding's name; change one from its row.</p>`, { ico: "pie" })}
        ${section("Accounts", `<ul class="hq-list">${pf.byAccount.map((a) => `<li class="hq-row"><span class="rt"><b>${esc(name(a.accountId))}</b><span>${money(a.value, c, { cents: false })} · as of ${esc(shortDate(a.asOf))}</span></span><span class="hq-chip ${a.stale ? "warn" : "ok"}">${a.stale ? `${a.ageDays} days old` : a.ageDays === 0 ? "today" : relDays(a.asOf, k)}</span></li>`).join("")}</ul>`, { ico: "wallet" })}
      </div><div class="col">
        ${section("Biggest positions", `<ul class="pf-syms">${syms.slice(0, 8).map((x) => `<li><b>${esc(x.symbol)}</b><span>${esc(x.name || "")}</span><em>${pct(x.share, 1)}</em></li>`).join("")}</ul>${syms.length > 8 ? `<p class="hint small">…and ${syms.length - 8} more below.</p>` : ""}`, { ico: "trend" })}
        ${trades.length ? section("Recent activity", `<ul class="hq-list pf-act">${[...trades].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 10).map((t) => `<li class="hq-row"><span class="rt"><b>${esc(ACTION[t.action] || t.action)}${t.symbol ? ` ${esc(t.symbol)}` : ""}</b><span>${esc(shortDate(t.date))}${t.qty ? ` · ${esc(String(Math.abs(t.qty)))} units` : ""} · ${esc(name(t.accountId))}</span></span><span class="pf-amt ${t.amount > 0 ? "in" : ""}">${t.amount ? signedMoney(t.amount, c) : "—"}</span></li>`).join("")}</ul>`, { ico: "history" }) : ""}
      </div></div>
      ${section("Holdings", `<div class="pf-tbl"><table><thead><tr><th>Holding</th><th>Account</th><th class="r">Units</th><th class="r">Price</th><th class="r">Value</th><th class="r">Share</th><th class="r">Cost basis</th><th class="r">Gain</th><th></th></tr></thead><tbody>
        ${pf.rows.map((h) => `<tr><td><b>${esc(h.symbol)}</b><span>${esc(h.name || "")} · ${esc(CLASSES[h.assetClass] || "Other")}</span></td><td>${esc(name(h.accountId))}</td><td class="r">${h.qty == null ? "—" : esc(Number(h.qty).toLocaleString("en-US", { maximumFractionDigits: 6 }))}</td><td class="r">${h.price == null ? "—" : money(h.price, c)}</td><td class="r">${money(h.value, c)}</td><td class="r">${pct(h.share, 1)}</td><td class="r">${h.cost == null ? `<em class="unk">unknown</em>` : money(h.cost, c)}</td><td class="r ${h.gain > 0 ? "up" : h.gain < 0 ? "down" : ""}">${h.gain == null ? "—" : `${signedMoney(h.gain, c)}${h.gainPct != null ? `<em>${pct(h.gainPct, 1)}</em>` : ""}`}</td><td><button type="button" class="btn sm ghost" data-act="hq-edit" data-kind="holding" data-id="${esc(h.id)}" aria-label="Edit ${esc(h.symbol)}">${icon("edit")}</button></td></tr>`).join("")}
      </tbody></table></div><p class="hint small">Each row is what the file said on its date. A newer positions file for the same account replaces its rows; activity is kept as history.</p>`, { ico: "grid" })}
      ${howTo(true)}`;
  },
};

function howTo(collapsed = false) {
  const body = `<ul class="pf-how">${HOW_TO_EXPORT.map((x) => `<li><b>${esc(x.inst)}</b><span class="pf-hf">${esc(x.files)}</span><span>${esc(x.how)}</span></li>`).join("")}</ul><p class="hint small">From each institution's help pages; their menus change, so if a step isn't where it says, look for Download or Export. A file Ash HQ doesn't recognise can still be imported with the column picker.</p>`;
  return collapsed ? `<details class="card pf-howd"><summary>Where to get the files</summary>${body}</details>` : section("Where to get the files", body, { ico: "file" });
}

/* ── importing a broker's file: a preview, which account, then only what you confirm ── */

/** The account a file's account most likely is: same last four digits; or, for files without account
    numbers (Robinhood, Coinbase, some histories), your only account at that institution. Else a new one. */
function defaultTarget(accts, inv, a4) {
  if (a4) return accts.find((x) => x.last4 === a4)?.id || "new";
  const same = accts.filter((x) => String(x.institution || x.name || "").toLowerCase().startsWith(inv.inst.toLowerCase()) && !["credit", "loan", "liability"].includes(x.type));
  return same.length === 1 ? same[0].id : "new";
}
R.panels.invimport = (ctx, p) => {
  const st = ctx.state, c = cur(ctx);
  const inv = p.inv;
  const accts = list(st, "account");
  const have = new Set(list(st, "trade").map((t) => `${t.accountId}|${t.hash}`));
  const keys = inv.accts.length ? inv.accts : [""];
  const target = (a4) => p.map?.[a4] ?? defaultTarget(accts, inv, a4);
  const fresh = inv.activity.filter((t) => { const acc = target(t.acct); return acc === "new" || !have.has(`${acc}|${tradeHash(t)}`); });
  const counts = {};
  for (const t of inv.activity) counts[t.action] = (counts[t.action] || 0) + 1;
  const posTotal = inv.positions.reduce((n, x) => n + x.value, 0);
  return `<div class="qk invp">
    <header><div><div class="eyebrow">Recognised: ${esc(inv.label)}</div><h2>${esc(p.fileName)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${keys.map((a4) => `<label class="field wide"><span>${inv.inst} account${a4 ? ` ending ${esc(a4)}` : ""} goes to</span><span class="inp"><select data-inv-acct="${esc(a4)}">
      <option value="new"${target(a4) === "new" ? " selected" : ""}>A new account: ${esc(inv.inst)}${a4 ? ` …${esc(a4)}` : ""}</option>
      ${accts.filter((x) => !["credit", "loan", "liability"].includes(x.type)).map((x) => `<option value="${esc(x.id)}"${target(a4) === x.id ? " selected" : ""}>${esc(x.name)}${x.last4 ? ` (…${esc(x.last4)})` : ""}</option>`).join("")}
    </select></span></label>`).join("")}
    ${inv.positions.length ? `<label class="field"><span>Positions as of</span><span class="inp"><input type="date" data-inv-asof value="${esc(p.asOf)}" max="${esc(ctx.today)}"></span></label>
    <div class="csv-prev"><table><thead><tr><th>Holding</th><th class="r">Units</th><th class="r">Value</th><th class="r">Cost basis</th><th>Class</th></tr></thead><tbody>
      ${inv.positions.slice(0, 60).map((x) => `<tr><td><b>${esc(x.symbol)}</b> ${esc(x.name)}</td><td class="r">${x.qty == null ? "—" : esc(String(x.qty))}</td><td class="r">${money(x.value, c)}</td><td class="r">${x.cost == null ? "<em>unknown</em>" : money(x.cost, c)}</td><td>${esc(CLASSES[x.assetClass])}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="hint small">${plural(inv.positions.length, "holding")}, ${money(posTotal, c)} in all. They replace that account's holdings, and its balance is recorded as ${money(posTotal, c)} on that date.</p>` : ""}
    ${inv.activity.length ? `<p class="invp-act">${icon("history")}<span><b>${plural(inv.activity.length, "line")} of activity</b>${inv.from ? `, ${esc(shortDate(inv.from))} ${esc(inv.from.slice(0, 4))} to ${esc(shortDate(inv.to))} ${esc(inv.to.slice(0, 4))}` : ""}: ${Object.entries(counts).map(([a, n]) => `${n} ${esc((ACTION[a] || a).toLowerCase())}`).join(", ")}.${inv.activity.length - fresh.length ? ` ${plural(inv.activity.length - fresh.length, "line")} already imported will be skipped.` : ""}</span></p>` : ""}
    <p class="hint small">${icon("lock")} Read from the file on this device and saved to your own Ash HQ only when you press Import. Only the last four digits of account numbers are kept.</p>
    <div class="formfoot"><button type="button" class="btn ghost" data-act="csv-open">Choose another file</button><button type="button" class="btn primary" data-act="inv-import"${inv.positions.length || fresh.length ? "" : " disabled"}>Import${inv.positions.length ? ` ${plural(inv.positions.length, "holding")}` : ""}${inv.positions.length && fresh.length ? " and" : ""}${fresh.length ? ` ${plural(fresh.length, "activity line")}` : ""}</button></div>
  </div>`;
};
document.addEventListener("change", (e) => {
  const p = H?.panel?.();
  if (!p || p.kind !== "invimport") return;
  if (e.target.matches("[data-inv-acct]")) { p.map = { ...(p.map || {}), [e.target.dataset.invAcct]: e.target.value }; H.refreshPanel(); }
  if (e.target.matches("[data-inv-asof]") && e.target.value) p.asOf = e.target.value;
});
R.acts["inv-import"] = () => {
  const p = H.panel();
  if (!p?.inv) return false;
  const st = H.state(), inv = p.inv;
  H.leaveDemo?.();
  const importId = `inv${Date.now().toString(36)}`;
  const accts = list(st, "account");
  // where each of the file's accounts goes (made once if new)
  const dest = {};
  for (const a4 of inv.accts.length ? inv.accts : [""]) {
    const choice = p.map?.[a4] ?? defaultTarget(accts, inv, a4);
    if (choice !== "new") { dest[a4] = choice; continue; }
    const rec = saveRecord("account", { id: newId("ac"), name: `${inv.inst}${a4 ? ` …${a4}` : ""}`, institution: inv.inst, type: "investment", last4: a4 || undefined, balances: [] }, { silent: true, quiet: true });
    dest[a4] = rec?.id;
  }
  let holdings = 0, lines = 0;
  // positions: a snapshot per account, as of the date you confirmed
  const byAcct = new Map();
  for (const x of inv.positions) { const id = dest[x.acct] ?? dest[""]; if (id) byAcct.set(id, [...(byAcct.get(id) || []), x]); }
  for (const [accountId, rows] of byAcct) {
    const keep = new Set();
    for (const x of rows) {
      const id = `ho_${accountId}_${String(x.symbol).toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20) || "x"}`;
      keep.add(id);
      const prev = byId(H.state(), "holding", id);
      saveRecord("holding", { id, accountId, symbol: x.symbol, name: x.name, qty: x.qty ?? undefined, price: x.price ?? undefined, value: x.value, cost: x.cost ?? undefined, assetClass: prev?.assetClass && prev.assetClass !== x.assetClass ? prev.assetClass : x.assetClass, asOf: p.asOf, source: "import", importId }, { silent: true, quiet: true });
      holdings += 1;
    }
    for (const h of list(H.state(), "holding").filter((h) => h.accountId === accountId && !keep.has(h.id))) deleteRecord("holding", h.id);
    const acc = byId(H.state(), "account", accountId);
    const total = Math.round(rows.reduce((n, x) => n + x.value, 0) * 100) / 100;
    if (acc) saveRecord("account", { ...acc, balances: [...(acc.balances || []).filter((b) => !(b.date === p.asOf && b.source === "import")), { date: p.asOf, amount: total, source: "import" }].sort((a, b) => (a.date < b.date ? -1 : 1)) }, { silent: true, quiet: true });
  }
  // activity: facts, each once
  const have = new Set(list(H.state(), "trade").map((t) => `${t.accountId}|${t.hash}`));
  for (const t of inv.activity) {
    const accountId = dest[t.acct] ?? dest[""];
    const hash = tradeHash(t);
    if (have.has(`${accountId}|${hash}`)) continue;
    have.add(`${accountId}|${hash}`);
    saveRecord("trade", { id: newId("tr"), date: t.date, accountId, action: t.action, symbol: t.symbol || undefined, name: t.name || undefined, qty: t.qty ?? undefined, price: t.price ?? undefined, amount: t.amount || 0, fees: t.fees || undefined, text: t.text || undefined, note: t.note || undefined, importId, hash, source: "import" }, { silent: true, quiet: true });
    lines += 1;
  }
  H.closePanel();
  H.toast(`Imported ${[holdings ? plural(holdings, "holding") : "", lines ? plural(lines, "activity line") : ""].filter(Boolean).join(" and ") || "nothing new"} from ${inv.inst}`);
  if (H.ctx().page !== "portfolio") location.hash = "#/portfolio"; else H.render();
  return false;
};

/** Called by the file importer when it recognises a broker's file. */
export function openInvestmentImport(inv, fileName) {
  // a "Date downloaded" line, when the file has one, is the best guess for the positions date
  H.openPanel({ kind: "invimport", wide: true, inv, fileName, asOf: inv.downloaded || H.ctx().today, map: {} });
}
