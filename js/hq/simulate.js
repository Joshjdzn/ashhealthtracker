/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the life simulator (pure, tested in test/s10simulate.test.js).
   A what-if, month by month, over a horizon you choose: money (income with
   raises, spending, housing, travel, contributions, debt, one-time events
   and goal costs, all in today's money and grown with the inflation you
   enter) and time (a 168-hour week). Every number is yours; the starting
   point can come from your records and says where each number came from.
   Three variants (pessimistic, baseline, optimistic) shift the return,
   inflation, raises and spending by amounts you can change. Hypothetical,
   never a forecast or a recommendation; no return is assumed for you
   beyond the default you can see and change.
   ────────────────────────────────────────────────────────────────────────── */

export const VARIANTS = ["pessimistic", "baseline", "optimistic"];
export const VARIANT_LABEL = { pessimistic: "Pessimistic", baseline: "Baseline", optimistic: "Optimistic" };

/** The assumptions a new scenario starts with (all visible and editable). */
export const SIM_DEFAULTS = {
  years: 10, startCash: 0, startInvested: 0, income: 0, raisePct: 2, spending: 0, housing: 0, travel: 0, contribution: 0,
  debt: 0, debtRatePct: 0, debtPayment: 0, returnPct: 5, cashPct: 0, inflationPct: 2.5,
  sleep: 7.5, workHours: 40, commute: 3, care: 10, exercise: 3, projects: 0, learning: 0, social: 5,
  spread: { upReturn: 2, downReturn: 3, upInflation: 0.5, downInflation: 1, upRaise: 1, downRaise: 1, downSpend: 5 },
  events: [], goals: [],
};

const n = (v, d = 0) => (v === "" || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A scenario with every assumption filled in (missing ones take the defaults above). */
export function withDefaults(s = {}) {
  const out = { ...SIM_DEFAULTS, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== "" && v != null)) };
  out.spread = { ...SIM_DEFAULTS.spread, ...(s.spread || {}) };
  for (const k of Object.keys(SIM_DEFAULTS)) if (typeof SIM_DEFAULTS[k] === "number") out[k] = n(out[k], SIM_DEFAULTS[k]);
  out.years = clamp(Math.round(out.years), 1, 60);
  out.events = Array.isArray(s.events) ? s.events : [];
  out.goals = Array.isArray(s.goals) ? s.goals : [];
  return out;
}

/** The same scenario shifted for a variant: the spread you set moves return, inflation, raises and spending. */
export function variantOf(s0, v = "baseline") {
  const s = withDefaults(s0), sp = s.spread;
  if (v === "optimistic") return { ...s, returnPct: s.returnPct + n(sp.upReturn), inflationPct: s.inflationPct - n(sp.upInflation), raisePct: s.raisePct + n(sp.upRaise) };
  if (v === "pessimistic") return { ...s, returnPct: s.returnPct - n(sp.downReturn), inflationPct: s.inflationPct + n(sp.downInflation), raisePct: s.raisePct - n(sp.downRaise), spending: s.spending * (1 + n(sp.downSpend) / 100), housing: s.housing * (1 + n(sp.downSpend) / 100) };
  return s;
}

/** One-time and repeating amounts, plus goal costs, as { year, amount, label, every, goal } (amount: + in, − out; today's money). */
export function eventsOf(s) {
  const out = [];
  for (const e of s.events || []) { const amount = n(e.amount); if (!amount) continue; out.push({ year: clamp(Math.round(n(e.year)), 0, 60), amount, label: e.label || (amount < 0 ? "A cost" : "Money in"), every: clamp(Math.round(n(e.every)), 0, 60), goal: null }); }
  for (const g of s.goals || []) { const cost = n(g.cost); if (cost > 0) out.push({ year: clamp(Math.round(n(g.year)), 0, 60), amount: -cost, label: g.title || "A goal", every: 0, goal: g.goalId || null }); }
  return out;
}
const hits = (e, y) => (e.every > 0 ? y >= e.year && (y - e.year) % e.every === 0 : y === e.year);

/**
 * Runs one scenario month by month. Each month: income (raised each year)
 * comes in; spending, housing and a twelfth of the travel budget (all grown
 * with inflation) go out; debt accrues its rate and gets its payment; the
 * contribution moves from cash to investments; cash earns its rate and
 * investments their return. If cash runs short it's drawn from investments;
 * if both run out, cash goes negative and that's reported as a shortfall.
 * Events happen at the start of their year (year 0 = this year).
 * → { points: [{ y, cash, invested, debt, net, real }], debtFreeYear, lowestLiquid, shortfallYear, firstMonth: { in, out, left } }
 */
export function run(s0) {
  const s = withDefaults(s0);
  const r = s.returnPct / 100 / 12, cr = s.cashPct / 100 / 12, dr = s.debtRatePct / 100 / 12, inf = s.inflationPct / 100;
  let cash = s.startCash, invested = s.startInvested, debt = Math.max(0, s.debt);
  const evs = eventsOf(s);
  const points = [{ y: 0, cash, invested, debt, net: cash + invested - debt, real: cash + invested - debt }];
  let debtFreeYear = debt > 0 ? null : 0, lowestLiquid = cash + invested, shortfallYear = null, firstMonth = null;
  for (let y = 0; y < s.years; y++) {
    const grow = Math.pow(1 + inf, y), raise = Math.pow(1 + s.raisePct / 100, y);
    for (const e of evs) if (hits(e, y)) cash += e.amount * grow;
    for (let m = 0; m < 12; m++) {
      const inc = s.income * raise, out = (s.spending + s.housing) * grow + (s.travel * grow) / 12;
      let pay = 0;
      if (debt > 0) { debt *= 1 + dr; pay = Math.min(debt, Math.max(0, s.debtPayment)); debt -= pay; if (debt < 0.5) debt = 0; }
      if (!firstMonth) firstMonth = { in: inc, out: out + pay, left: inc - out - pay };
      cash += inc - out - pay;
      cash -= s.contribution; invested += s.contribution;
      if (cash < 0 && invested > 0) { const draw = Math.min(invested, -cash); cash += draw; invested -= draw; }
      if (cash > 0) cash *= 1 + cr;
      if (invested > 0) invested *= 1 + r;
      lowestLiquid = Math.min(lowestLiquid, cash + invested);
      if (shortfallYear == null && cash + invested < 0) shortfallYear = y + 1;
    }
    if (debtFreeYear == null && debt === 0) debtFreeYear = y + 1;
    const net = cash + invested - debt;
    points.push({ y: y + 1, cash, invested, debt, net, real: net / Math.pow(1 + inf, y + 1) });
  }
  return { points, debtFreeYear, lowestLiquid, shortfallYear, firstMonth };
}

/** All three variants: { pessimistic, baseline, optimistic } each a run(). */
export const simulate = (s) => Object.fromEntries(VARIANTS.map((v) => [v, run(variantOf(s, v))]));

/** A share of income kept in the first month (null without income). */
export function savingsRate(s0) {
  const f = run(s0).firstMonth;
  return f && f.in > 0 ? Math.round((f.left / f.in) * 1000) / 10 : null;
}

export const TIME_ROWS = [["sleep", "Sleep", 7], ["workHours", "Work", 1], ["commute", "Commute", 1], ["care", "Home & errands", 1], ["exercise", "Exercise", 1], ["projects", "Projects", 1], ["learning", "Learning", 1], ["social", "People", 1]];
/**
 * The week in hours: each row (sleep is per night, the rest per week), goal
 * hours on top, and what's left of 168. Over 168 is reported as a fact.
 * → { rows: [{ id, label, hours }], used, free, over }
 */
export function timeBudget(s0) {
  const s = withDefaults(s0);
  const rows = TIME_ROWS.map(([id, label, mult]) => ({ id, label, hours: Math.max(0, n(s[id]) * mult) }));
  const goalHours = (s.goals || []).reduce((a, g) => a + Math.max(0, n(g.hours)), 0);
  if (goalHours) rows.push({ id: "goals", label: "Goals", hours: goalHours });
  const used = Math.round(rows.reduce((a, r) => a + r.hours, 0) * 10) / 10;
  return { rows, used, free: Math.round((168 - used) * 10) / 10, over: used > 168 };
}

export const LEVERS = [["income", "Income", "pct"], ["spending", "Spending", "pct"], ["housing", "Housing", "pct"], ["travel", "Travel budget", "pct"], ["contribution", "Contributions", "pct"], ["returnPct", "Return", "pt"], ["inflationPct", "Inflation", "pt"], ["raisePct", "Raises", "pt"]];
/**
 * What moves the result most: each lever 10% lower and higher (or one
 * percentage point for rates), and the baseline's net worth at the horizon in
 * today's money. Levers at zero are skipped. → [{ key, label, low, high, span, step }] widest first.
 */
export function sensitivity(s0) {
  const s = withDefaults(s0);
  const at = (x) => { const p = run(x).points; return p[p.length - 1].real; };
  const base = at(s);
  const out = [];
  for (const [key, label, kind] of LEVERS) {
    if (kind === "pct" && !s[key]) continue;
    const step = kind === "pct" ? Math.abs(s[key]) * 0.1 : 1;
    const low = at({ ...s, [key]: s[key] - step }) - base, high = at({ ...s, [key]: s[key] + step }) - base;
    out.push({ key, label, low, high, span: Math.abs(high - low), step, kind });
  }
  return out.sort((a, b) => b.span - a.span);
}

/**
 * Each goal in the scenario: its weekly hours against the week, and, if it
 * has a cost, the money left (cash and investments) at the end of its year
 * in each variant. → [{ goalId, title, hours, cost, year, fits, left: { pessimistic, baseline, optimistic } }]
 */
export function goalChecks(s0) {
  const s = withDefaults(s0), tb = timeBudget(s), sims = simulate(s);
  return (s.goals || []).map((g) => {
    const year = clamp(Math.round(n(g.year)), 0, s.years), cost = n(g.cost);
    const left = cost > 0 ? Object.fromEntries(VARIANTS.map((v) => { const p = sims[v].points[Math.min(year + 1, sims[v].points.length - 1)]; return [v, p.cash + p.invested]; })) : null;
    return { goalId: g.goalId || null, title: g.title || "", hours: n(g.hours), cost, year, fits: !tb.over, left };
  });
}

/**
 * Side by side: for each scenario, net worth in today's money at 1, 5, 10 and
 * its horizon (baseline and the pessimistic–optimistic range), debt-free
 * year, first shortfall and free hours. → [{ id, name, marks: [{ y, base, lo, hi }], debtFreeYear, shortfallYear, free }]
 */
export function compareScenarios(list) {
  return list.map((sc) => {
    const s = withDefaults(sc), sims = simulate(s);
    const ys = [...new Set([1, 5, 10, s.years].filter((y) => y <= s.years))];
    const at = (v, y) => sims[v].points[Math.min(y, sims[v].points.length - 1)].real;
    return { id: sc.id || null, name: sc.name || "Scenario", years: s.years, marks: ys.map((y) => ({ y, base: at("baseline", y), lo: Math.min(at("pessimistic", y), at("optimistic", y)), hi: Math.max(at("pessimistic", y), at("optimistic", y)) })), debtFreeYear: sims.baseline.debtFreeYear, shortfallYear: sims.baseline.shortfallYear, free: timeBudget(s).free, debt: s.debt };
  });
}

const CASH = new Set(["checking", "savings", "cash"]), INVEST = new Set(["investment", "retirement", "brokerage"]), OWED = new Set(["credit", "loan", "liability"]);
const HOUSING = /\b(rent|mortgage|housing|hoa|strata)\b/i;
/**
 * A starting point from what you recorded, with where each number came from.
 * Inputs are already worked out by the caller (pure): balances per account
 * (`[{ type, amount }]` in your currency), the last complete months of cash
 * flow (`[{ income, spending }]`), monthly bills (`[{ name, category, monthly }]`),
 * average recorded sleep a night and average recorded work hours a week (or null).
 * → { values: {…}, basis: { field: "recorded" | "average" | "bills" | "default" }, notes: [text] }
 */
export function startFrom({ balances = [], months = [], bills = [], sleepAvg = null, workWeek = null } = {}) {
  const values = {}, basis = {}, notes = [];
  const sumOf = (set) => balances.filter((b) => set.has(b.type)).reduce((a, b) => a + (Number(b.amount) || 0), 0);
  if (balances.some((b) => CASH.has(b.type))) { values.startCash = Math.round(sumOf(CASH)); basis.startCash = "recorded"; }
  if (balances.some((b) => INVEST.has(b.type))) { values.startInvested = Math.round(sumOf(INVEST)); basis.startInvested = "recorded"; }
  if (balances.some((b) => OWED.has(b.type))) { values.debt = Math.round(Math.abs(sumOf(OWED))); basis.debt = "recorded"; }
  if (balances.length) notes.push(`Balances from the latest you recorded for ${balances.length === 1 ? "one account" : `${balances.length} accounts`}.`);
  const housingBills = bills.filter((b) => HOUSING.test(`${b.category || ""} ${b.name || ""}`));
  const housing = Math.round(housingBills.reduce((a, b) => a + (Number(b.monthly) || 0), 0));
  if (months.length) {
    const avg = (f) => Math.round(months.reduce((a, m) => a + f(m), 0) / months.length / 10) * 10;
    values.income = avg((m) => m.income); basis.income = "average";
    // housing is paid out of the same transactions, so it's taken out of spending rather than counted twice
    values.spending = Math.max(0, avg((m) => m.spending) - housing); basis.spending = "average";
    notes.push(`Income and spending averaged over your last ${months.length === 1 ? "complete month" : `${months.length} complete months`} of transactions${housing ? ", with housing bills taken out of spending" : ""}.`);
  }
  if (housing) { values.housing = housing; basis.housing = "bills"; notes.push(`Housing from ${housingBills.length === 1 ? "a bill" : `${housingBills.length} bills`} you track.`); }
  if (sleepAvg != null) { values.sleep = Math.round(sleepAvg * 2) / 2; basis.sleep = "average"; notes.push("Sleep from the nights you recorded."); }
  if (workWeek != null) { values.workHours = Math.round(workWeek); basis.workHours = "average"; notes.push("Work hours from the time you recorded."); }
  for (const k of Object.keys(SIM_DEFAULTS)) if (typeof SIM_DEFAULTS[k] === "number" && !basis[k]) basis[k] = "default";
  return { values, basis, notes };
}
