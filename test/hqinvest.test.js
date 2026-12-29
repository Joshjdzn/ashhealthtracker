// Sprint 03, milestone 4: institution files (Chase, Fidelity, Vanguard, Robinhood, Coinbase) and
// investment arithmetic. The files here are invented, in each institution's published column layout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCSV } from "../js/hq/csv.js";
import { recognise, readInvestmentFile, cashMapping, guessClass, actionOf, tradeHash } from "../js/hq/institutions.js";
import { toTxns } from "../js/hq/csv.js";
import { portfolio, bySymbol, realizedGains, investmentIncome, netContributions, portfolioNotes } from "../js/hq/invest.js";

const CHASE_BANK = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,12/20/2026,"TRADER JOE'S #123",-54.20,DEBIT_CARD,2045.80,
CREDIT,12/18/2026,PAYROLL ACME INC,2500.00,ACH_CREDIT,2100.00,
DEBIT,12/15/2026,Payment to Chase card ending in 1234,-400.00,ACCT_XFER,-400.00,`;
const CHASE_CARD = `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
12/21/2026,12/22/2026,BLUE BOTTLE COFFEE,Food & Drink,Sale,-6.50,
12/15/2026,12/15/2026,Payment Thank You-Mobile,,Payment,400.00,`;
const FID_POS = `Account Number,Account Name,Symbol,Description,Quantity,Last Price,Last Price Change,Current Value,Today's Gain/Loss Dollar,Today's Gain/Loss Percent,Total Gain/Loss Dollar,Total Gain/Loss Percent,Percent Of Account,Cost Basis Total,Average Cost Basis,Type
Z12345678,Individual,SPAXX**,HELD IN MONEY MARKET,,,,$1520.33,,,,,5.1%,,,Cash
Z12345678,Individual,FXAIX,FIDELITY 500 INDEX FUND,40.5,$210.10,+$1.20,$8509.05,+$48.60,+0.57%,+$1509.05,+21.5%,28.6%,$7000.00,$172.84,Cash
Z12345678,Individual,AAPL,APPLE INC,25,$250.00,-$2.00,$6250.00,-$50.00,-0.79%,,,21.0%,,,Cash

"The data and information in this spreadsheet is provided to you solely for your use and is not for distribution."
"Date downloaded 12/28/2026 9:15 PM ET"`;
const FID_HIST = `

Run Date,Action,Symbol,Description,Type,Quantity,Price ($),Commission ($),Fees ($),Accrued Interest ($),Amount ($),Settlement Date
12/20/2026,YOU SOLD APPLE INC (AAPL) (Cash),AAPL,APPLE INC,Cash,-5,260.00,,0.02,,1299.98,12/22/2026
11/02/2026,YOU BOUGHT APPLE INC (AAPL) (Cash),AAPL,APPLE INC,Cash,30,200.00,,,,-6000.00,11/04/2026
10/31/2026,DIVIDEND RECEIVED FIDELITY 500 INDEX FUND (FXAIX) (Cash),FXAIX,FIDELITY 500 INDEX FUND,Cash,,,,,,45.10,
10/01/2026,Electronic Funds Transfer Received (Cash),,No Description,Cash,,,,,,5000.00,

"Brokerage services are provided by Fidelity Brokerage Services LLC"`;
const VANGUARD = `Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,
98765432,VANGUARD TOTAL STOCK MARKET ETF,VTI,100.0000,300.00,30000.00,
98765432,VANGUARD TOTAL BOND MARKET ETF,BND,50.0000,72.00,3600.00,
98765432,VANGUARD FEDERAL MONEY MARKET FUND,VMFXX,1200.5,1.00,1200.50,



Account Number,Trade Date,Settlement Date,Transaction Type,Transaction Description,Investment Name,Symbol,Shares,Share Price,Principal Amount,Commissions and Fees,Net Amount,Accrued Interest,Account Type,
98765432,2026-12-01,2026-12-03,Buy,Buy,VANGUARD TOTAL STOCK MARKET ETF,VTI,10.0000,290.00,-2900.00,0.0,-2900.00,0.0,CASH,
98765432,2026-12-15,2026-12-15,Dividend,Dividend Received,VANGUARD TOTAL STOCK MARKET ETF,VTI,0.0000,0.0,88.20,0.0,88.20,0.0,CASH,`;
const ROBINHOOD = `"Activity Date","Process Date","Settle Date","Instrument","Description","Trans Code","Quantity","Price","Amount"
"12/10/2026","12/10/2026","12/11/2026","NVDA","NVIDIA
CUSIP: 67066G104","Buy","2","$140.00","($280.00)"
"12/12/2026","12/12/2026","12/13/2026","NVDA","NVIDIA
CUSIP: 67066G104","Sell","1","$150.00","$150.00"
"12/01/2026","12/01/2026","12/01/2026","","ACH Deposit","ACH","","","$500.00"
"12/05/2026","12/05/2026","12/05/2026","KO","Cash Div: R/D 2026-11-28 P/D 2026-12-05 - 10 shares at 0.49","CDIV","","","$4.90"`;
const COINBASE = `Transactions
User,Jamie Example,abcd-1234
ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes
a1,2026-11-01 14:00:00 UTC,Buy,BTC,0.01,USD,$60000.00,$600.00,$609.00,$9.00,Bought 0.01 BTC for 609.00 USD
a2,2026-12-01 09:00:00 UTC,Staking Income,ETH,0.002,USD,$3000.00,$6.00,$6.00,$0.00,
a3,2026-12-20 10:00:00 UTC,Sell,BTC,0.004,USD,$70000.00,$280.00,$276.00,$4.00,Sold 0.004 BTC`;

test("Chase files are recognised and read through the ordinary transaction importer", () => {
  for (const [txt, id, n] of [[CHASE_BANK, "chase-bank", 3], [CHASE_CARD, "chase-card", 2]]) {
    const rows = parseCSV(txt);
    const r = recognise(rows);
    assert.equal(r.inst, "Chase");
    assert.equal(r.sections[0].profile.id, id);
    const { rows: body, map } = cashMapping(rows, r.sections[0]);
    const { txns, errors } = toTxns(body, map, { accountId: "a1" });
    assert.equal(errors.length, 0);
    assert.equal(txns.length, n);
    assert.ok(txns.every((t) => /^2026-12-\d\d$/.test(t.date)));
  }
  const card = toTxns(...(() => { const rows = parseCSV(CHASE_CARD); const m = cashMapping(rows, recognise(rows).sections[0]); return [m.rows, m.map]; })()).txns;
  assert.equal(card.find((t) => /BLUE BOTTLE/.test(t.merchant)).category, "Food & Drink");
  assert.equal(card.find((t) => /Payment Thank You/.test(t.merchant)).kind, "payment", "a card payment never counts as income or spending");
  assert.equal(recognise(parseCSV("Date,Amount,Memo\n2026-01-01,5,x")), null, "an unknown file goes to the general column picker");
});

test("Fidelity positions and history: holdings with cost basis where given, activity with signs", () => {
  const pos = readInvestmentFile(parseCSV(FID_POS));
  assert.equal(pos.inst, "Fidelity");
  assert.equal(pos.positions.length, 3, "the disclaimer lines at the end are skipped");
  const spaxx = pos.positions.find((p) => p.symbol === "SPAXX");
  assert.equal(spaxx.assetClass, "cash"); assert.equal(spaxx.value, 1520.33); assert.equal(spaxx.acct, "5678", "only the last four digits are kept");
  const fx = pos.positions.find((p) => p.symbol === "FXAIX");
  assert.equal(fx.cost, 7000); assert.equal(fx.qty, 40.5); assert.equal(fx.assetClass, "fund");
  assert.equal(pos.positions.find((p) => p.symbol === "AAPL").cost, null, "missing cost basis is unknown, not zero");
  const hist = readInvestmentFile(parseCSV(FID_HIST));
  assert.deepEqual(hist.activity.map((a) => a.action), ["sell", "buy", "dividend", "deposit"]);
  const sell = hist.activity[0];
  assert.equal(sell.qty, -5); assert.equal(sell.amount, 1299.98); assert.equal(sell.fees, 0.02);
  assert.equal(hist.activity[1].qty, 30); assert.equal(hist.activity[1].amount, -6000);
  assert.equal(hist.from, "2026-10-01"); assert.equal(hist.to, "2026-12-20");
});

test("Vanguard's two-part download, Robinhood's activity report and Coinbase's history", () => {
  const v = readInvestmentFile(parseCSV(VANGUARD));
  assert.equal(v.sections.length, 2);
  assert.equal(v.positions.length, 3);
  assert.equal(v.positions.find((p) => p.symbol === "BND").assetClass, "bond");
  assert.equal(v.positions.find((p) => p.symbol === "VMFXX").assetClass, "cash");
  assert.equal(v.positions.find((p) => p.symbol === "VTI").assetClass, "fund");
  assert.deepEqual(v.activity.map((a) => [a.date, a.action, a.qty, a.amount]), [["2026-12-01", "buy", 10, -2900], ["2026-12-15", "dividend", 0, 88.2]]);
  assert.deepEqual(v.accts, ["5432"]);
  const rh = readInvestmentFile(parseCSV(ROBINHOOD));
  assert.equal(rh.inst, "Robinhood");
  assert.deepEqual(rh.activity.map((a) => [a.action, a.qty, a.amount]), [["buy", 2, -280], ["sell", -1, 150], ["deposit", null, 500], ["dividend", null, 4.9]]);
  assert.equal(rh.activity[0].name, "NVIDIA", "the CUSIP line is dropped");
  const cb = readInvestmentFile(parseCSV(COINBASE));
  assert.equal(cb.inst, "Coinbase");
  assert.deepEqual(cb.activity.map((a) => [a.action, a.symbol, a.qty, a.amount]), [["buy", "BTC", 0.01, -609], ["interest", "ETH", 0.002, 0], ["sell", "BTC", -0.004, 276]]);
  assert.equal(guessClass("BTC", "BTC", "Coinbase"), "crypto");
  assert.equal(actionOf("ACH", "Robinhood", -50), "withdrawal");
  const t = cb.activity[0];
  assert.equal(tradeHash(t), tradeHash({ ...t }), "the same line always hashes the same");
});

test("portfolio: totals, allocation, cost coverage and freshness, all labelled by what they're based on", () => {
  const h = [
    { accountId: "f", symbol: "FXAIX", value: 8000, cost: 7000, assetClass: "fund", asOf: "2026-12-28" },
    { accountId: "f", symbol: "AAPL", value: 2000, cost: null, assetClass: "stock", asOf: "2026-12-28" },
    { accountId: "v", symbol: "BND", value: 3000, cost: 3100, assetClass: "bond", asOf: "2026-12-01" },
    { accountId: "v", symbol: "VTI", value: 7000, assetClass: "fund", asOf: "2026-12-01" },
  ];
  const pf = portfolio(h, "2026-12-29");
  assert.equal(pf.total, 20000);
  assert.deepEqual(pf.byClass.map((c) => [c.id, c.value]), [["fund", 15000], ["bond", 3000], ["stock", 2000]]);
  assert.equal(pf.byClass[0].share, 0.75);
  assert.equal(pf.cost.known, 2); assert.equal(pf.cost.of, 4);
  assert.equal(pf.cost.gain, 900, "only where cost is known: (8000-7000) + (3000-3100)");
  assert.equal(pf.rows.find((r) => r.symbol === "AAPL").gain, null);
  const v = pf.byAccount.find((a) => a.accountId === "v");
  assert.equal(v.stale, true); assert.equal(v.ageDays, 28);
  assert.equal(pf.byAccount.find((a) => a.accountId === "f").stale, false);
  const syms = bySymbol([...h, { accountId: "r", symbol: "vti", value: 1000, asOf: "2026-12-28" }]);
  assert.equal(syms[0].symbol, "FXAIX"); assert.equal(syms.find((s) => s.symbol === "VTI").value, 8000, "the same fund in two accounts adds up");
  const notes = portfolioNotes(pf, bySymbol(h), { names: { v: "Vanguard" } });
  assert.ok(notes.some((n) => n.kind === "concentration" && /FXAIX is 40%/.test(n.text)));
  assert.ok(notes.some((n) => n.kind === "stale" && /Vanguard/.test(n.text)));
  assert.ok(notes.some((n) => n.kind === "cost"));
  assert.ok(!notes.some((n) => /\b(buy|sell|rebalance|should)\b/i.test(n.text)), "observations, never advice");
  assert.equal(portfolio([], "2026-12-29").total, 0);
});

test("realized gains use average cost; a sale without its buys is unknown, never a made-up gain", () => {
  const trades = [
    { date: "2026-01-05", accountId: "a", symbol: "X", action: "buy", qty: 10, amount: -1000 },
    { date: "2026-02-05", accountId: "a", symbol: "X", action: "buy", qty: 10, amount: -2000 },
    { date: "2026-03-05", accountId: "a", symbol: "X", action: "sell", qty: -5, amount: 1000 },
    { date: "2026-04-05", accountId: "a", symbol: "Y", action: "sell", qty: -3, amount: 300 },
    { date: "2026-05-05", accountId: "a", symbol: "Z", action: "transfer_in", qty: 4 },
    { date: "2026-06-05", accountId: "a", symbol: "Z", action: "sell", qty: -4, amount: 400 },
    { date: "2026-06-30", accountId: "a", symbol: "X", action: "dividend", amount: 12.5 },
    { date: "2026-07-01", accountId: "a", action: "interest", amount: 1.25 },
    { date: "2026-07-02", accountId: "a", action: "deposit", amount: 500 },
    { date: "2026-07-03", accountId: "a", action: "withdrawal", amount: -200 },
    { date: "2026-07-04", accountId: "a", action: "fee", amount: -3 },
  ];
  const g = realizedGains(trades, "2026-01-01", "2026-12-31");
  assert.equal(g.realized, 250, "5 sold at 200 each, average cost 150: 1000 - 750");
  assert.equal(g.sales, 1);
  assert.deepEqual(g.unknown.map((u) => u.symbol), ["Y", "Z"], "no buys for Y; Z arrived from elsewhere");
  assert.equal(realizedGains(trades, "2026-04-01", "2026-12-31").realized, 0, "only sales in the range count");
  assert.deepEqual(investmentIncome(trades, "2026-01-01", "2026-12-31"), { dividends: 12.5, interest: 1.25, fees: 3 });
  assert.equal(netContributions(trades, "2026-01-01", "2026-12-31"), 300);
});

test("units keep their decimals when saved (a few thousandths of a coin is still a holding)", async () => {
  const { cleanRecord } = await import("../js/hq/records.js");
  assert.equal(cleanRecord("trade", { id: "t", date: "2026-01-01", action: "sell", qty: -0.004, price: 70000.12345678 }).qty, -0.004);
  assert.equal(cleanRecord("holding", { id: "h", accountId: "a", symbol: "BTC", value: 10, asOf: "2026-01-01", qty: 0.00012345 }).qty, 0.00012345);
});
