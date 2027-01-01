/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the Life simulator (#/simulate) in Goals.
   Levers on one side (sliders with the exact number beside them), the years
   ahead on the other, redrawn as you move them: net worth in today's money
   with the pessimistic-to-optimistic range, the 168-hour week, what moves
   the result most, and whether each goal's money and hours fit. Scenarios
   are saved as records (finance group) and compared side by side
   (#/simulate?cmp=a,b). Starting numbers can come from your records and
   say where each came from. Hypothetical only: nothing is forecast,
   recommended or acted on. Logic in simulate.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, money } from "./kit.js";
import { R, H, list, byId, saveRecord, deleteRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { slider, more } from "./ix.js";
import { balanceOn, monthlyCommitments, LIABILITY } from "./wealth.js";
import { monthlyFlow } from "./wealthintel.js";
import { convert } from "./money.js";
import { sourcesFor } from "./bridge.js";
import { addDays, dayKey, weekdayOf } from "./recur.js";
import { entryMinutes } from "./time.js";
import { SIM_DEFAULTS, VARIANTS, VARIANT_LABEL, TIME_ROWS, withDefaults, simulate, savingsRate, timeBudget, sensitivity, goalChecks, compareScenarios, startFrom } from "./simulate.js";

const VC = { pessimistic: "var(--sim-lo)", baseline: "var(--sim-base)", optimistic: "var(--sim-hi)" };
const CMP_COL = ["#E7C56A", "#72BBFF", "#C79BFF"];
const cur = (st) => hqOf(st).wealth.currency;
const M = (v, c) => money(Math.round(v), c, { cents: false, compact: Math.abs(v) >= 1e6 });

/** The starting point from your records (balances, recent months, housing bills, sleep, work hours), with where each came from. */
function fromRecords(ctx) {
  const st = ctx.state, k = ctx.today, hq = hqOf(st), c = hq.wealth.currency, fx = hq.wealth.fx;
  const balances = [];
  for (const a of list(st, "account")) {
    if (a.exclude) continue;
    const b = balanceOn(a, k);
    if (!b) continue;
    // another currency is converted with a rate you recorded, or left out (never added at face value)
    const v = a.currency && a.currency !== c ? convert(b.amount, a.currency, c, fx || {}).amount : b.amount;
    if (v == null || !Number.isFinite(Number(v))) continue;
    balances.push({ type: a.type, amount: LIABILITY.has(a.type) ? -Math.abs(Number(v)) : Number(v) });
  }
  const months = monthlyFlow(list(st, "txn"), k, 4, { accounts: list(st, "account"), base: c, fx }).filter((m) => m.n && !m.partial).slice(-3);
  const bills = list(st, "bill").map((b) => ({ name: b.name, category: b.category, monthly: monthlyCommitments([b]) })).filter((b) => b.monthly > 0);
  const src = sourcesFor(ctx);
  const nights = Array.from({ length: 28 }, (_, i) => src.sleepHours(addDays(k, -i - 1))).filter((v) => v != null);
  const sleepAvg = nights.length >= 7 ? nights.reduce((a, b) => a + b, 0) / nights.length : null;
  const work = new Set((hq.time.categories || []).filter((x) => x.group === "work").map((x) => x.id));
  const ws = addDays(k, -((weekdayOf(k) + 6) % 7));
  const weeks = [];
  for (let i = 1; i <= 4; i++) {
    const a = addDays(ws, -7 * i), b = addDays(a, 6);
    const es = list(st, "timeentry").filter((e) => !e.isBreak && work.has(e.category) && dayKey(e.start) >= a && dayKey(e.start) <= b);
    if (es.length) weeks.push(es.reduce((n, e) => n + entryMinutes(e), 0) / 60);
  }
  const workWeek = weeks.length >= 2 ? weeks.reduce((a, b) => a + b, 0) / weeks.length : null;
  return startFrom({ balances, months, bills, sleepAvg, workWeek });
}

/* ── drawing ── */
function bandChart(sims, c, years) {
  const W = 640, Hh = 220, L = 8, T = 10, B = 24;
  const pts = (v) => sims[v].points;
  const all = VARIANTS.flatMap((v) => pts(v).map((p) => p.real));
  const hi = Math.max(1, ...all), lo = Math.min(0, ...all);
  const X = (y) => L + (y / years) * (W - L * 2), Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (Hh - T - B);
  const line = (v) => pts(v).map((p, i) => `${i ? "L" : "M"}${X(p.y).toFixed(1)} ${Y(p.real).toFixed(1)}`).join(" ");
  const band = `${pts("optimistic").map((p, i) => `${i ? "L" : "M"}${X(p.y).toFixed(1)} ${Y(p.real).toFixed(1)}`).join(" ")} ${pts("pessimistic").slice().reverse().map((p) => `L${X(p.y).toFixed(1)} ${Y(p.real).toFixed(1)}`).join(" ")} Z`;
  const ticks = [...new Set([0, Math.round(years / 4), Math.round(years / 2), Math.round((3 * years) / 4), years])];
  const last = pts("baseline")[pts("baseline").length - 1];
  return `<svg class="sim-chart" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Net worth in today's money over ${plural(years, "year")}: baseline ${esc(M(last.real, c))}, with the pessimistic to optimistic range shaded">
    ${lo < 0 ? `<line x1="${L}" x2="${W - L}" y1="${Y(0)}" y2="${Y(0)}" class="sim-zero"/>` : ""}
    <path d="${band}" class="sim-band"/>
    <path d="${line("pessimistic")}" class="sim-l lo" vector-effect="non-scaling-stroke"/>
    <path d="${line("optimistic")}" class="sim-l hi" vector-effect="non-scaling-stroke"/>
    <path d="${line("baseline")}" class="sim-l base" vector-effect="non-scaling-stroke"/>
  </svg>
  <div class="sim-ticks">${ticks.map((y) => `<span style="left:${(X(y) / W) * 100}%">${y === 0 ? "Now" : `${y}y`}</span>`).join("")}</div>`;
}

function weekBar(tb) {
  const tot = Math.max(168, tb.used);
  const hues = { sleep: 250, workHours: 35, commute: 15, care: 160, exercise: 120, projects: 280, learning: 200, social: 330, goals: 50 };
  return `<div class="sim-week" role="img" aria-label="${esc(tb.rows.map((r) => `${r.label} ${r.hours} hours`).join(", "))}; ${tb.over ? `${Math.round((tb.used - 168) * 10) / 10} hours more than a week has` : `${tb.free} hours left`}">
    ${tb.rows.filter((r) => r.hours > 0).map((r) => `<i style="flex:${r.hours};--h:${hues[r.id] ?? 0}" title="${esc(r.label)}: ${r.hours} h"></i>`).join("")}${!tb.over && tb.free > 0 ? `<i class="free" style="flex:${tb.free}" title="Left: ${tb.free} h"></i>` : ""}
  </div>${tb.over ? `<div class="sim-over" style="--over:${((tb.used - 168) / tot) * 100}%"></div>` : ""}
  <ul class="sim-wl">${tb.rows.filter((r) => r.hours > 0).map((r) => `<li style="--h:${hues[r.id] ?? 0}"><span>${esc(r.label)}</span><b>${Math.round(r.hours * 10) / 10}</b></li>`).join("")}<li class="free"><span>${tb.over ? "Over a week by" : "Left for everything else"}</span><b>${tb.over ? Math.round((tb.used - 168) * 10) / 10 : tb.free}</b></li></ul>`;
}

function tornado(rows, c) {
  if (!rows.length) return `<p class="hint small">Add income or spending to see what moves the result most.</p>`;
  const span = Math.max(1, ...rows.map((r) => Math.max(Math.abs(r.low), Math.abs(r.high))));
  return `<ul class="sim-tor">${rows.slice(0, 6).map((r) => {
    const a = Math.min(r.low, r.high), b = Math.max(r.low, r.high);
    // the part below today's result and the part above, each from the middle line
    const seg = (x, y, cls) => (y > x ? `<i class="${cls}" style="left:${50 + (x / span) * 50}%;right:${50 - (y / span) * 50}%"></i>` : "");
    return `<li><span class="sim-tn">${esc(r.label)} <small>${r.kind === "pt" ? "±1 point" : "±10%"}</small></span>
      <em class="sim-tv l">${a < 0 ? "−" : "+"}${esc(M(Math.abs(a), c))}</em><span class="sim-tb">${seg(Math.min(a, 0), Math.min(b, 0), "neg")}${seg(Math.max(a, 0), Math.max(b, 0), "pos")}</span><em class="sim-tv r">${b < 0 ? "−" : "+"}${esc(M(Math.abs(b), c))}</em></li>`;
  }).join("")}</ul>`;
}

/** The headline, pinned above the levers on a phone so a change shows without scrolling back up. */
function mini(s0, st) {
  const c = cur(st), sims = simulate(s0), tb = timeBudget(s0), y = withDefaults(s0).years;
  const end = sims.baseline.points[sims.baseline.points.length - 1];
  return `<span>In ${plural(y, "year")}</span><b>${esc(M(end.real, c))}</b><span>${tb.over ? `week over by ${Math.round((tb.used - 168) * 10) / 10} h` : `${tb.free} h left a week`}</span>`;
}

/** Everything on the right, worked out from a scenario (redrawn as you move a lever). */
function results(s0, ctx) {
  const st = ctx.state, c = cur(st), s = withDefaults(s0);
  const sims = simulate(s), tb = timeBudget(s), rate = savingsRate(s), sens = sensitivity(s), gc = goalChecks(s);
  const end = (v) => sims[v].points[sims[v].points.length - 1];
  const b = sims.baseline;
  const goalTitle = (g) => g.title || byId(st, "goal", g.goalId)?.title || "A goal";
  return `<section class="card sim-res">
      <div class="sim-hero">
        <div><span class="sim-k">In ${plural(s.years, "year")}, in today's money</span><b class="sim-big" data-count>${esc(M(end("baseline").real, c))}</b>
          <span class="sim-range">${esc(M(Math.min(end("pessimistic").real, end("optimistic").real), c))} to ${esc(M(Math.max(end("pessimistic").real, end("optimistic").real), c))} across the three variants</span></div>
        <ul class="sim-facts">
          <li><span>Kept each month at first</span><b>${b.firstMonth ? esc(M(b.firstMonth.left, c)) : "—"}</b>${rate != null ? `<em>${rate}% of income</em>` : ""}</li>
          <li><span>Debt-free</span><b>${s.debt > 0 ? (b.debtFreeYear != null ? `year ${b.debtFreeYear}` : "not within the horizon") : "no debt entered"}</b></li>
          <li class="${b.shortfallYear ? "neg" : ""}"><span>Money runs short</span><b>${b.shortfallYear ? `in year ${b.shortfallYear}` : "not in the baseline"}</b>${sims.pessimistic.shortfallYear && !b.shortfallYear ? `<em>pessimistic: year ${sims.pessimistic.shortfallYear}</em>` : ""}</li>
        </ul>
      </div>
      ${bandChart(sims, c, s.years)}
      <ul class="glegend">${VARIANTS.map((v) => `<li style="--ec:${VC[v]}">${VARIANT_LABEL[v]}</li>`).join("")}</ul>
      <p class="hint small">Calculated from your assumptions, month by month: not a forecast, not advice. Costs grow with inflation; amounts you add are in today's money.</p>
    </section>
    <section class="card"><div class="cardhead"><h2 data-ico="clock">Your week</h2><span class="sim-k">168 hours</span></div>${weekBar(tb)}</section>
    <section class="card"><div class="cardhead"><h2 data-ico="sliders">What moves it most</h2></div>${tornado(sens, c)}<p class="hint small">Each lever nudged on its own, everything else the same: the change in the baseline at ${plural(s.years, "year")}.</p></section>
    ${gc.length ? `<section class="card"><div class="cardhead"><h2 data-ico="flag">Goals in this scenario</h2></div><ul class="hq-list">${gc.map((g) => `<li class="hq-row"><span class="rt"><b>${esc(goalTitle(g))}</b>${g.goalId ? " <small class=\"hint\">linked to your goal</small>" : ""}<span>${[g.hours ? `${g.hours} h a week${tb.over ? ", and the week is already full" : ""}` : "", g.cost ? `${M(g.cost, c)} in year ${g.year}: ${VARIANTS.map((v) => `${VARIANT_LABEL[v].toLowerCase()} leaves ${M(g.left[v], c)}`).join(", ")}` : ""].filter(Boolean).map(esc).join(" · ")}</span></span></li>`).join("")}</ul></section>` : ""}`;
}

/* ── levers ── */
const num = (name, v, o) => slider({ name, value: v ?? "", ...o });
function levers(s, c, goals = []) {
  const money = (k, label, max, step = 50, hint = "") => num(k, s[k], { label, min: 0, max, step, unit: c, hint });
  const pct = (k, label, min, max, step = 0.1) => num(k, s[k], { label, min, max, step, unit: "%" });
  const hrs = (k, label, max, unit = "h/wk") => num(k, s[k], { label, min: 0, max, step: 0.5, unit });
  const sp = s.spread || SIM_DEFAULTS.spread;
  const evs = s.events || [], gls = s.goals || [];
  return `${num("years", s.years, { label: "Look ahead", min: 1, max: 40, step: 1, unit: "years", marks: [[1, "1"], [5, "5"], [10, "10"], [20, "20"], [30, "30"]] })}
    ${more("Money in and out", `${money("income", "Take-home income a month", 30000)}${pct("raisePct", "Raises a year", -5, 15)}${money("spending", "Spending a month (not housing)", 20000)}${money("housing", "Housing a month", 10000)}${money("travel", "Travel a year", 50000, 100)}${money("contribution", "Invested each month", 10000, 25, "moved from cash into investments")}`, { open: true })}
    ${more("Where you start", `${num("startCash", s.startCash, { label: "Cash and savings", min: 0, max: 500000, step: 500, unit: c })}${num("startInvested", s.startInvested, { label: "Investments", min: 0, max: 2000000, step: 1000, unit: c })}${money("debt", "Debt", 500000, 500)}${pct("debtRatePct", "Debt interest", 0, 35)}${money("debtPayment", "Debt payment a month", 10000, 25)}`)}
    ${more("Assumptions", `${pct("returnPct", "Investment return a year", -5, 15)}${pct("cashPct", "Interest on cash", 0, 8)}${pct("inflationPct", "Inflation", 0, 12)}
      <div class="sim-spread"><p class="hint small">How far the other two variants move from the baseline:</p>
        <div class="sim-sp2"><span>Optimistic</span>${num("spread.upReturn", sp.upReturn, { label: "Return +", min: 0, max: 10, step: 0.5, unit: "pt" })}${num("spread.upInflation", sp.upInflation, { label: "Inflation −", min: 0, max: 5, step: 0.5, unit: "pt" })}${num("spread.upRaise", sp.upRaise, { label: "Raises +", min: 0, max: 10, step: 0.5, unit: "pt" })}</div>
        <div class="sim-sp2"><span>Pessimistic</span>${num("spread.downReturn", sp.downReturn, { label: "Return −", min: 0, max: 10, step: 0.5, unit: "pt" })}${num("spread.downInflation", sp.downInflation, { label: "Inflation +", min: 0, max: 5, step: 0.5, unit: "pt" })}${num("spread.downRaise", sp.downRaise, { label: "Raises −", min: 0, max: 10, step: 0.5, unit: "pt" })}${num("spread.downSpend", sp.downSpend, { label: "Spending +", min: 0, max: 30, step: 1, unit: "%" })}</div></div>`)}
    ${more("Your week", TIME_ROWS.map(([k, label]) => k === "sleep" ? hrs(k, "Sleep a night", 12, "h") : hrs(k, label, k === "workHours" ? 90 : 40)).join(""))}
    ${more("One-time and repeating amounts", `<ul class="sim-rows" data-sim-rows="events">${evs.map((e, i) => `<li><input name="ev.${i}.label" value="${esc(e.label || "")}" placeholder="What" aria-label="What"><label><span>Year</span><input type="number" name="ev.${i}.year" value="${esc(e.year ?? 0)}" min="0" max="60" inputmode="numeric"></label><label><span>${esc(c)}</span><input type="number" name="ev.${i}.amount" value="${esc(e.amount ?? "")}" step="100" inputmode="decimal" aria-label="Amount (minus for a cost)"></label><label><span>Every</span><input type="number" name="ev.${i}.every" value="${esc(e.every || "")}" min="0" max="60" placeholder="once" aria-label="Repeat every N years"></label><button type="button" class="kx-x" data-act="sim-rm" data-list="events" data-i="${i}" aria-label="Remove">${icon("x")}</button></li>`).join("")}</ul>
      <p class="hint small">A cost is a minus amount (a car: −25000 in year 2); money in is plus. In today's money.</p><button type="button" class="btn sm" data-act="sim-add" data-list="events">${icon("plus")}<span>Add an amount</span></button>`, { count: evs.length ? String(evs.length) : "" })}
    ${more("Goals", `<ul class="sim-rows" data-sim-rows="goals">${gls.map((g, i) => `<li><input name="gl.${i}.title" value="${esc(g.title || "")}" placeholder="Goal" aria-label="Goal" list="sim-goals"><label><span>h/wk</span><input type="number" name="gl.${i}.hours" value="${esc(g.hours ?? "")}" min="0" max="80" step="0.5"></label><label><span>${esc(c)}</span><input type="number" name="gl.${i}.cost" value="${esc(g.cost ?? "")}" min="0" step="100" aria-label="Cost"></label><label><span>Year</span><input type="number" name="gl.${i}.year" value="${esc(g.year ?? 0)}" min="0" max="60"></label><button type="button" class="kx-x" data-act="sim-rm" data-list="goals" data-i="${i}" aria-label="Remove">${icon("x")}</button></li>`).join("")}</ul>
      <datalist id="sim-goals">${goals.map((g) => `<option value="${esc(g.title)}">`).join("")}</datalist>
      <button type="button" class="btn sm" data-act="sim-add" data-list="goals">${icon("plus")}<span>Add a goal</span></button>`, { count: gls.length ? String(gls.length) : "" })}`;
}

/** Reads the levers back into a scenario. */
function readForm(f, base) {
  const s = { ...base, spread: { ...(base.spread || SIM_DEFAULTS.spread) } };
  const v = (name) => { const el = f.elements[name]; return el && el.value !== "" ? Number(el.value) : null; };
  for (const k of Object.keys(SIM_DEFAULTS)) if (typeof SIM_DEFAULTS[k] === "number") { const x = v(k); s[k] = x == null ? null : x; }
  for (const k of Object.keys(SIM_DEFAULTS.spread)) { const x = v(`spread.${k}`); if (x != null) s.spread[k] = x; }
  const rows = (prefix, keys) => {
    const out = [];
    for (let i = 0; f.elements[`${prefix}.${i}.${keys[0]}`]; i++) out.push(Object.fromEntries(keys.map((k) => { const el = f.elements[`${prefix}.${i}.${k}`]; return [k, !el || el.value === "" ? null : el.type === "number" ? Number(el.value) : el.value]; })));
    return out;
  };
  s.events = rows("ev", ["label", "year", "amount", "every"]);
  s.goals = rows("gl", ["title", "hours", "cost", "year"]);
  // a goal typed with the same name as one of your goals is linked to it
  const mine = list(H.state(), "goal");
  s.goals = s.goals.map((g) => { const hit = mine.find((x) => x.title.toLowerCase() === String(g.title || "").trim().toLowerCase()); return { ...g, goalId: hit ? hit.id : null }; });
  return s;
}

const draft = () => H.ui.simDraft || null;
function current(ctx) {
  const id = ctx.params?.id;
  if (id === "draft" && H.ui.simDraft) return H.ui.simDraft;
  return id ? byId(ctx.state, "scenario", id) : null;
}

/* ── the page ── */
R.pages.simulate = {
  title: "Life simulator",
  render: (ctx) => {
    const st = ctx.state, c = cur(st), p = ctx.params || {};
    const saved = list(st, "scenario").sort((a, b) => a.name.localeCompare(b.name));
    if (p.cmp) return compareView(ctx, saved, p.cmp.split(",").filter(Boolean));
    const s = current(ctx);
    const chips = `<div class="sim-chips" role="group" aria-label="Scenarios">${saved.map((x) => `<a class="srcchip${s?.id === x.id ? " on" : ""}" href="#/simulate?id=${encodeURIComponent(x.id)}"${s?.id === x.id ? ' aria-current="true"' : ""}>${esc(x.name)}</a>`).join("")}${draft() ? `<a class="srcchip${p.id === "draft" ? " on" : ""}" href="#/simulate?id=draft">${esc(draft().name || "Unsaved")}<small>unsaved</small></a>` : ""}
      <button type="button" class="srcchip add" data-act="sim-new" data-from="records">${icon("plus")}From my records</button><button type="button" class="srcchip add" data-act="sim-new" data-from="blank">${icon("plus")}Blank</button>
      ${saved.length >= 2 ? `<a class="srcchip cmp" href="#/simulate?cmp=${saved.slice(0, 3).map((x) => encodeURIComponent(x.id)).join(",")}">${icon("layers")}Compare</a>` : ""}</div>`;
    const head = header(ctx, { title: "Life simulator", sub: "Try a what-if: move a lever and watch the years ahead and your week change. Hypothetical, from numbers you choose: not a forecast, not advice, and nothing is acted on." });
    if (!s) return `${head}${chips}${empty({ ico: "sliders", title: saved.length ? "Pick a scenario above, or start a new one" : "No scenarios yet", text: "Start from your records (balances, recent months, housing bills, sleep and work hours, each labelled with where it came from) or from a blank page.", action: `<button type="button" class="btn primary" data-act="sim-new" data-from="records">Start from my records</button><button type="button" class="btn" data-act="sim-new" data-from="blank">Start blank</button>` })}`;
    const basis = s.basis && typeof s.basis === "object" ? s.basis : null;
    return `${head}${chips}
      <div class="sim-grid">
        <form class="sim-lev card" data-sim data-id="${esc(s.id)}" autocomplete="off">
          <div class="sim-mini" data-sim-mini aria-hidden="true">${mini(s, st)}</div>
          <div class="sim-name"><input name="name" value="${esc(s.name || "")}" placeholder="Name this scenario" aria-label="Scenario name" maxlength="80"></div>
          ${levers(withDefaults(s), c, list(st, "goal").filter((g) => !["completed", "abandoned", "archived"].includes(g.status)))}
          ${basis?.notes?.length ? `<p class="hint small sim-basis">${icon("info")} ${basis.notes.map(esc).join(" ")} Everything else is a default you can change.</p>` : ""}
          <div class="sim-act">${p.id === "draft" ? `<button type="button" class="btn primary" data-act="sim-save">${icon("check")}<span>Save scenario</span></button>` : `<span class="sim-saved hint small" data-sim-state>Saved as you go</span><button type="button" class="btn" data-act="sim-copy">${icon("copy")}<span>Copy</span></button><button type="button" class="btn ghost" data-act="sim-del" data-id="${esc(s.id)}">${icon("trash")}<span>Delete</span></button>`}</div>
        </form>
        <div class="sim-out" data-sim-out role="region" aria-live="polite" aria-label="Results">${results(s, ctx)}</div>
      </div>`;
  },
  mount: (view) => {
    const f = view.querySelector("[data-sim]"), out = view.querySelector("[data-sim-out]");
    if (!f || !out) return;
    let t = null;
    f.addEventListener("input", () => {
      const ctx = H.ctx(), base = current(ctx);
      if (!base) return;
      const s = readForm(f, base);
      s.name = f.elements.name.value.trim() || base.name;
      out.innerHTML = results(s, ctx);
      const mi = view.querySelector("[data-sim-mini]");
      if (mi) mi.innerHTML = mini(s, ctx.state);
      if (base.id === "draft" || ctx.params?.id === "draft") { H.ui.simDraft = { ...s, id: "draft" }; return; }
      // a saved scenario keeps your changes quietly, a moment after you stop
      clearTimeout(t);
      const state = view.querySelector("[data-sim-state]");
      if (state) state.textContent = "Saving…";
      t = setTimeout(() => saveRecord("scenario", clean(s), { quiet: true, silent: true, onSaved: (r) => { if (state) state.textContent = r === "failed" ? "Not saved: try again" : r === "queued" ? "Saved on this device; sends when you're back online" : "Saved as you go"; } }), 700);
    });
  },
};

/** Only the fields a scenario stores (results are never stored). */
function clean(s) {
  const out = { id: s.id, name: s.name || "Scenario", notes: s.notes || "", basis: s.basis || null, spread: s.spread, events: (s.events || []).filter((e) => e.label && e.amount), goals: (s.goals || []).filter((g) => g.title) };
  for (const k of Object.keys(SIM_DEFAULTS)) if (typeof SIM_DEFAULTS[k] === "number" && s[k] != null && s[k] !== "") out[k] = Number(s[k]);
  return out;
}

function compareView(ctx, saved, ids) {
  const st = ctx.state, c = cur(st);
  const picked = ids.map((id) => saved.find((x) => x.id === id)).filter(Boolean).slice(0, 3);
  const rows = compareScenarios(picked);
  const years = Math.max(1, ...picked.map((x) => withDefaults(x).years));
  const W = 640, Hh = 200, L = 8, T = 10, B = 10;
  const series = picked.map((x) => ({ x, sims: simulate(x) }));
  const vals = series.flatMap(({ sims }) => VARIANTS.flatMap((v) => sims[v].points.map((p) => p.real)));
  const hi = Math.max(1, ...vals), lo = Math.min(0, ...vals);
  const X = (y) => L + (y / years) * (W - L * 2), Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (Hh - T - B);
  const toggle = (x) => { const on = ids.includes(x.id); const next = on ? ids.filter((i) => i !== x.id) : [...ids, x.id].slice(-3); return `<a class="srcchip${on ? " on" : ""}" href="#/simulate?cmp=${next.map(encodeURIComponent).join(",")}" aria-pressed="${on}">${esc(x.name)}</a>`; };
  return `${header(ctx, { title: "Compare scenarios", sub: "Up to three side by side, each with its own range. Hypothetical, from the numbers in each.", actions: `<a class="btn" href="#/simulate">${icon("back")}<span>Back to the simulator</span></a>` })}
    <div class="sim-chips" role="group" aria-label="Scenarios to compare">${saved.map(toggle).join("")}</div>
    ${picked.length ? `<section class="card"><svg class="sim-chart" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Baseline net worth in today's money for ${esc(picked.map((x) => x.name).join(", "))}">
      ${lo < 0 ? `<line x1="${L}" x2="${W - L}" y1="${Y(0)}" y2="${Y(0)}" class="sim-zero"/>` : ""}
      ${series.map(({ sims }, i) => `<path d="${sims.optimistic.points.map((p, j) => `${j ? "L" : "M"}${X(p.y).toFixed(1)} ${Y(p.real).toFixed(1)}`).join(" ")} ${sims.pessimistic.points.slice().reverse().map((p) => `L${X(p.y).toFixed(1)} ${Y(p.real).toFixed(1)}`).join(" ")} Z" fill="${CMP_COL[i]}" opacity=".12"/>
        <path d="${sims.baseline.points.map((p, j) => `${j ? "L" : "M"}${X(p.y).toFixed(1)} ${Y(p.real).toFixed(1)}`).join(" ")}" fill="none" stroke="${CMP_COL[i]}" stroke-width="2.2" vector-effect="non-scaling-stroke"/>`).join("")}
    </svg><ul class="glegend">${picked.map((x, i) => `<li style="--ec:${CMP_COL[i]}">${esc(x.name)}</li>`).join("")}</ul></section>
    <section class="card sc-cmp"><table><thead><tr><th></th>${rows.map((r, i) => `<th style="--ec:${CMP_COL[i]}"><a href="#/simulate?id=${encodeURIComponent(r.id)}">${esc(r.name)}</a></th>`).join("")}</tr></thead><tbody>
      ${[...new Set(rows.flatMap((r) => r.marks.map((m) => m.y)))].sort((a, b) => a - b).map((y) => `<tr><th>${plural(y, "year")}</th>${rows.map((r) => { const m = r.marks.find((x) => x.y === y); return `<td>${m ? `<b>${esc(M(m.base, c))}</b><em>${esc(M(m.lo, c))} to ${esc(M(m.hi, c))}</em>` : "<em>beyond its horizon</em>"}</td>`; }).join("")}</tr>`).join("")}
      <tr><th>Debt-free</th>${rows.map((r) => `<td>${r.debt > 0 ? (r.debtFreeYear != null ? `year ${r.debtFreeYear}` : "not within its horizon") : "no debt entered"}</td>`).join("")}</tr>
      <tr><th>Money runs short</th>${rows.map((r) => `<td class="${r.shortfallYear ? "neg" : ""}">${r.shortfallYear ? `year ${r.shortfallYear}` : "no"}</td>`).join("")}</tr>
      <tr><th>Hours left in the week</th>${rows.map((r) => `<td>${r.free < 0 ? `over by ${-r.free}` : r.free}</td>`).join("")}</tr>
    </tbody></table><p class="hint small">In today's money. The range is each scenario's pessimistic to optimistic variant.</p></section>` : empty({ ico: "layers", title: "Pick up to three scenarios above" })}`;
}

/* ── acts ── */
R.acts["sim-new"] = (el) => {
  const ctx = H.ctx();
  if (el.dataset.from === "records") {
    const fr = fromRecords(ctx);
    H.ui.simDraft = { id: "draft", name: "From my records", ...fr.values, basis: { fields: fr.basis, notes: fr.notes.length ? fr.notes : ["Nothing to start from was recorded yet, so every number is a default."] } };
  } else H.ui.simDraft = { id: "draft", name: "New scenario" };
  H.setRouteParams({ id: "draft", cmp: null });
  return false;
};
R.acts["sim-save"] = () => {
  const d = H.ui.simDraft;
  if (!d) return false;
  const f = document.querySelector("[data-sim]");
  const s = f ? { ...readForm(f, d), name: f.elements.name.value.trim() || d.name } : d;
  const rec = saveRecord("scenario", clean({ ...s, id: newId("sc") }));
  if (rec) { H.ui.simDraft = null; H.toast("Scenario saved"); H.setRouteParams({ id: rec.id }); }
  return false;
};
R.acts["sim-copy"] = () => {
  const s = current(H.ctx());
  if (!s) return false;
  H.ui.simDraft = { ...s, id: "draft", name: `${s.name} (copy)` };
  H.setRouteParams({ id: "draft" });
  return false;
};
R.acts["sim-del"] = (el) => {
  const s = byId(H.state(), "scenario", el.dataset.id);
  if (!s || !confirm(`Delete the scenario "${s.name}"? Your other records aren't touched.`)) return false;
  deleteRecord("scenario", s.id);
  H.setRouteParams({ id: null });
  return false;
};
const editRows = (el, fn) => {
  const ctx = H.ctx(), base = current(ctx), f = document.querySelector("[data-sim]");
  if (!base || !f) return false;
  const s = readForm(f, base);
  s.name = f.elements.name.value.trim() || base.name;
  fn(s);
  if (ctx.params?.id === "draft") H.ui.simDraft = { ...s, id: "draft" };
  else saveRecord("scenario", clean(s), { silent: true });
  H.render();
  return false;
};
// a new row starts filled in (yours to change) so it's kept as soon as it's added
R.acts["sim-add"] = (el) => editRows(el, (s) => { if (el.dataset.list === "events") s.events = [...s.events, { label: "A one-time cost", year: 1, amount: -1000, every: 0 }]; else s.goals = [...s.goals, { title: "A goal", hours: 2, cost: null, year: 1 }]; });
R.acts["sim-rm"] = (el) => editRows(el, (s) => { const i = Number(el.dataset.i); s[el.dataset.list] = s[el.dataset.list].filter((_, j) => j !== i); });
