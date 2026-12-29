/* ──────────────────────────────────────────────────────────────────────────
   The Setup Center (#/setup): a short, skippable setup for each department,
   optional templates, and the contextual suggestions pages show
   (setup.js has the logic). Forms are prefilled only with what's saved.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, chip, bar, plural, shortDate } from "./kit.js";
import { R, H, byId, saveRecord, saveHQ } from "./registry.js";
import { hqOf } from "./records.js";
import { STEPS, setupCtx, setupProgress, suggestionFor, snoozeUntil } from "./setup.js";
import { TEMPLATES, buildTemplate, templateLines } from "./templates.js";
import { nowKey, isKey, addDays } from "./recur.js";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "JPY", "SEK", "NOK", "DKK", "MXN", "BRL", "INR", "SGD", "HKD", "ZAR"];

function stepForm(s, hq) {
  switch (s.form) {
    case "name": return `<form class="su-form" data-form="su-name"><span class="inp"><input name="name" value="${esc(hq.profile.name)}" maxlength="40" placeholder="Optional" aria-label="Your name"></span><button type="submit" class="btn sm">Save</button></form>`;
    case "hours": return `<form class="su-form wrap" data-form="su-hours">
        <div class="su-days" role="group" aria-label="Working days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="chk sm"><input type="checkbox" name="d${d}"${hq.time.workDays.includes(d) ? " checked" : ""}><i></i>${WD[d]}</label>`).join("")}</div>
        <span class="inp"><input type="time" name="start" value="${esc(hq.time.workStart)}" aria-label="Start"></span><span class="to">to</span><span class="inp"><input type="time" name="end" value="${esc(hq.time.workEnd)}" aria-label="End"></span>
        <button type="submit" class="btn sm">Save</button></form>`;
    case "focus": return `<form class="su-form" data-form="su-focus"><span class="inp unit"><input type="number" name="min" min="0" max="720" step="15" value="${hq.time.focusGoalMin || ""}" placeholder="e.g. 120" aria-label="Focus minutes a workday"><em>min a workday</em></span><button type="submit" class="btn sm">Save</button></form>`;
    case "meditation": return `<form class="su-form" data-form="su-meditation"><span class="inp unit"><input type="number" name="min" min="0" max="3000" step="5" value="${hq.mind.meditationGoalMin || ""}" placeholder="e.g. 60" aria-label="Meditation minutes a week"><em>min a week</em></span><button type="submit" class="btn sm">Save</button></form>`;
    case "currency": return `<form class="su-form" data-form="su-currency"><span class="inp"><input name="cur" value="${esc(hq.wealth.currency)}" maxlength="3" list="su-cur" aria-label="Currency code"></span><datalist id="su-cur">${CURRENCIES.map((c) => `<option value="${c}">`).join("")}</datalist><button type="submit" class="btn sm">Save</button></form>`;
    case "categories": return `<form class="su-form col" data-form="su-categories">
        <div class="su-two"><label class="field"><span>Spending (one per line)</span><span class="inp ta"><textarea name="spend" rows="7">${esc(hq.wealth.spend.join("\n"))}</textarea></span></label>
        <label class="field"><span>Income (one per line)</span><span class="inp ta"><textarea name="income" rows="7">${esc(hq.wealth.income.join("\n"))}</textarea></span></label></div>
        <div class="formfoot"><span class="hint small">Renaming a category doesn't change transactions already sorted; they keep the name they had.</span><button type="submit" class="btn sm">Save</button></div></form>`;
    case "areas": return `<form class="su-form col" data-form="su-areas"><label class="field"><span>Areas (one per line)</span><span class="inp ta"><textarea name="areas" rows="6">${esc(hq.lifestyle.areas.join("\n"))}</textarea></span></label><div class="formfoot"><span class="hint small">Home tasks and appliances keep the area they have.</span><button type="submit" class="btn sm">Save</button></div></form>`;
    default: return "";
  }
}

function stepAction(s) {
  if (s.how === "link") return `<a class="btn sm" href="${esc(s.href)}"${s.jump ? ` data-jump="${esc(s.jump)}"` : ""}>Open</a>`;
  if (s.how === "new") return `<button type="button" class="btn sm" data-act="hq-new" data-kind="${esc(s.kind)}"${s.preset ? ` data-preset='${esc(JSON.stringify(s.preset))}'` : ""}>${icon("plus")}<span>Add</span></button>`;
  if (s.how === "act") return `<button type="button" class="btn sm" data-act="${esc(s.act)}">Start</button>`;
  return "";
}

function stepRow(s, hq, explore, open) {
  const done = s.state === "done", skipped = s.state === "skipped";
  const status = done ? (s.by === "data" ? "Done (from your data)" : `Done${s.on ? ` · ${shortDate(s.on)}` : ""}`) : skipped ? "Skipped" : "To do";
  const body = explore ? `<p class="hint small">Setup is paused while you explore sample data.</p>` : `
    ${s.how === "form" ? stepForm(s, hq) : ""}
    <div class="su-acts">${stepAction(s)}
      ${!done && s.how !== "form" && !s.auto ? `<button type="button" class="btn sm ghost" data-act="setup-done" data-id="${esc(s.id)}">${icon("check")}<span>Mark done</span></button>` : ""}
      ${!done && !skipped ? `<button type="button" class="btn sm ghost" data-act="setup-skip" data-id="${esc(s.id)}">Skip</button>` : ""}
      ${(s.state !== "todo" && s.by !== "data") ? `<button type="button" class="btn sm ghost" data-act="setup-undo" data-id="${esc(s.id)}">${skipped ? "Unskip" : "Not done"}</button>` : ""}
    </div>`;
  return `<details class="su-step ${s.state}"${open ? " open" : ""}>
    <summary><span class="su-dot" aria-hidden="true">${done ? icon("check") : ""}</span><span class="su-t"><b>${esc(s.title)}</b><span>${esc(s.why)}</span></span><span class="su-st">${status}</span></summary>
    <div class="su-body">${body}</div>
  </details>`;
}

/** A group's optional templates, always in view: each opens a preview of exactly what it adds. */
function tplStrip(g, hq, explore) {
  const ids = [...new Set(g.steps.flatMap((s) => s.templates || []))];
  if (!ids.length || explore) return "";
  return `<div class="su-tpls"><span class="hs-l">Optional templates</span>${ids.map((id) => `<button type="button" class="catchip" data-act="tpl-preview" data-id="${esc(id)}">${esc(TEMPLATES[id].name)}${hq.setup.templates[id] ? `<em>added</em>` : ""}</button>`).join("")}</div>`;
}

R.pages.setup = {
  title: "Setup",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st);
    const p = setupProgress(setupCtx(ctx, hq));
    const focus = ctx.params?.g;
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
    return `${header(ctx, { title: "Setup Center", eyebrow: "Ash HQ", sub: "A short setup for each department. Every step is optional and can be skipped, and nothing is filled in for you: forms start from what you've already saved." })}
    ${st.explore ? `<p class="hint">You're exploring sample data, so setup is paused. Go back to your data to continue.</p>` : ""}
    <section class="card su-top">
      <div class="su-ring" style="--p:${pct}"><b>${p.done}<small>/${p.total}</small></b><span>steps done</span></div>
      <div class="su-next">${p.next ? `<span class="hs-l">Next up</span><b>${esc(p.next.title)}</b><span>${esc(p.next.why)}</span><a class="btn primary sm" href="#/setup?g=${p.next.group}">Go to it</a>` : `<b>Everything's set up.</b><span>Change anything later in Settings, or come back here.</span>`}</div>
      <div class="su-jump">${p.groups.map((g) => `<a class="hq-chip${focus === g.id ? " acc" : ""}" href="#/setup?g=${g.id}" style="--acc:var(--a-${g.accent === "hq" ? "overview" : g.accent})">${esc(g.name)} ${g.done}/${g.total}</a>`).join("")}</div>
    </section>
    <div class="su-grid">${p.groups.map((g) => `<section class="card su-g${focus === g.id ? " focus" : ""}" id="su-${g.id}" data-d="${g.accent === "hq" ? "overview" : g.accent}">
        <div class="cardhead"><h2><span class="hico" aria-hidden="true">${icon(g.accent === "hq" ? "hq" : g.accent)}</span>${esc(g.name)}</h2><span class="hs-s">${g.done} of ${plural(g.total, "step")}</span></div>
        ${bar(g.total ? g.done / g.total : null, `${g.name} setup`)}
        <div class="su-steps">${g.steps.map((s) => stepRow(s, hq, st.explore, focus === g.id && s.state === "todo" && s === g.steps.find((x) => x.state === "todo"))).join("")}</div>
        ${tplStrip(g, hq, st.explore)}
      </section>`).join("")}</div>
    <p class="hint small">Hide the setup strip on the overview from its menu; this page stays in Settings and the ⌘K palette.</p>`;
  },
  mount: (view, ctx) => {
    const g = ctx.params?.g;
    if (g) view.querySelector(`#su-${CSS.escape(g)}`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  },
};

/* ── marking steps ─────────────────────────────────────────────────────── */

function markSetup(patch) {
  const hq = hqOf(H.state());
  saveHQ({ ...hq, setup: { ...hq.setup, ...patch(hq.setup) } });
}
const today = () => nowKey();
const withDone = (hq, id) => ({ ...hq.setup, done: { ...hq.setup.done, [id]: today() } });

R.acts["setup-done"] = (el) => { markSetup((s) => ({ done: { ...s.done, [el.dataset.id]: today() } })); return false; };
R.acts["setup-skip"] = (el) => { markSetup((s) => ({ skipped: { ...s.skipped, [el.dataset.id]: today() } })); return false; };
R.acts["setup-undo"] = (el) => {
  const id = el.dataset.id;
  markSetup((s) => { const done = { ...s.done }, skipped = { ...s.skipped }; delete done[id]; delete skipped[id]; return { done, skipped }; });
  return false;
};
R.acts["setup-hide"] = () => { markSetup(() => ({ hidden: true })); H.toast("Setup strip hidden. The Setup Center is still in Settings."); return false; };

/* ── step forms ────────────────────────────────────────────────────────── */

const lines = (v, max, n) => [...new Set(String(v || "").split("\n").map((x) => x.trim().slice(0, max)).filter(Boolean))].slice(0, n);
function saveStep(id, next, msg) {
  saveHQ({ ...next, setup: withDone(next, id) });
  H.toast(msg);
}
R.forms["su-name"] = (f) => { const hq = hqOf(H.state()); saveStep("basics-name", { ...hq, profile: { ...hq.profile, name: f.elements.name.value.trim() } }, "Saved"); };
R.forms["su-hours"] = (f) => {
  const hq = hqOf(H.state());
  const workDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => f.elements[`d${d}`]?.checked);
  const start = f.elements.start.value, end = f.elements.end.value;
  if (!start || !end || start >= end) { H.toast("The end has to be after the start"); return; }
  saveStep("time-hours", { ...hq, time: { ...hq.time, workDays, workStart: start, workEnd: end } }, `Working hours saved: ${start}–${end}`);
};
R.forms["su-focus"] = (f) => { const hq = hqOf(H.state()); const v = Math.max(0, Math.min(720, Math.round(Number(f.elements.min.value) || 0))); saveStep("time-focus", { ...hq, time: { ...hq.time, focusGoalMin: v } }, v ? `Focus target: ${v} min a workday` : "No focus target"); };
R.forms["su-meditation"] = (f) => { const hq = hqOf(H.state()); const v = Math.max(0, Math.min(3000, Math.round(Number(f.elements.min.value) || 0))); saveStep("mind-meditation", { ...hq, mind: { ...hq.mind, meditationGoalMin: v } }, v ? `Meditation goal: ${v} min a week` : "No meditation goal"); };
R.forms["su-currency"] = (f) => {
  const hq = hqOf(H.state());
  const c = String(f.elements.cur.value || "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) { H.toast("Use a three-letter code, like USD or EUR"); return; }
  if (c !== hq.wealth.currency && !confirm(`Show totals in ${c}? Accounts with no currency of their own are treated as ${c} from now on; nothing is converted.`)) return;
  saveStep("wealth-currency", { ...hq, wealth: { ...hq.wealth, currency: c } }, `Main currency: ${c}`);
};
R.forms["su-categories"] = (f) => {
  const hq = hqOf(H.state());
  const spend = lines(f.elements.spend.value, 60, 60), income = lines(f.elements.income.value, 60, 30);
  if (!spend.length || !income.length) { H.toast("Keep at least one spending and one income category"); return; }
  saveStep("wealth-categories", { ...hq, wealth: { ...hq.wealth, spend, income } }, "Categories saved");
};
R.forms["su-areas"] = (f) => {
  const hq = hqOf(H.state());
  const areas = lines(f.elements.areas.value, 40, 40);
  if (!areas.length) { H.toast("Keep at least one area"); return; }
  saveStep("life-areas", { ...hq, lifestyle: { ...hq.lifestyle, areas } }, "Areas saved");
};

/* ── templates ─────────────────────────────────────────────────────────── */

R.panels.template = (ctx, p) => {
  const t = TEMPLATES[p.id];
  if (!t) return "";
  const st = H.state(), hq = hqOf(st);
  const plan = buildTemplate(p.id, nowKey(), hq, st.library);
  const n = plan.records.length + (plan.hq ? 1 : 0);
  return `<div class="qk tpl">
    <header><div><div class="eyebrow">Template</div><h2>${esc(t.name)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p>${esc(t.blurb)}</p>
    <h3 class="sub-h">What it adds</h3>
    <ul class="tpl-lines">${templateLines(p.id, nowKey()).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
    ${plan.skipped.length ? `<p class="hint small">Already there, so not added again: ${esc(plan.skipped.join(", "))}.</p>` : ""}
    <p class="hint small">Everything it adds is yours to edit or delete. It only adds: nothing you have is changed or removed.${hq.setup.templates[p.id] ? ` You added this template on ${shortDate(hq.setup.templates[p.id])}.` : ""}</p>
    <div class="formfoot"><button type="button" class="btn ghost" data-close>Cancel</button>${n ? `<button type="button" class="btn primary" data-act="tpl-apply" data-id="${esc(p.id)}">Add it</button>` : `<span class="hint small">Nothing new to add.</span>`}</div>
  </div>`;
};
R.acts["tpl-preview"] = (el) => { H.openPanel({ kind: "template", id: el.dataset.id }); return false; };
R.acts["tpl-apply"] = (el) => {
  const st = H.state();
  if (st.explore) { H.toast("Templates can't be added while you're exploring sample data."); return false; }
  const id = el.dataset.id, k = nowKey();
  const plan = buildTemplate(id, k, hqOf(st), st.library);
  if (!plan) return false;
  for (const r of plan.records) saveRecord(r.kind, r.rec, { silent: true });
  const base = plan.hq || hqOf(H.state());
  saveHQ({ ...base, setup: { ...base.setup, templates: { ...base.setup.templates, [id]: k } } });
  H.closePanel();
  H.toast(`${TEMPLATES[id].name}: ${plural(plan.records.length + (plan.hq ? 1 : 0), "thing")} added`);
  return false;
};

/* ── contextual suggestions ────────────────────────────────────────────── */

/** The suggestion card a page shows under its header (kit.js setPageHints). */
export function pageHint(ctx) {
  const hq = hqOf(ctx.state);
  const s = suggestionFor(ctx.page, setupCtx(ctx, hq), ctx.today);
  if (!s) return "";
  const act = (a) => (a.href ? `<a class="btn sm" href="${esc(a.href)}">${esc(a.label)}</a>`
    : `<button type="button" class="btn sm" data-act="${esc(a.act)}"${Object.entries(a.data || {}).map(([k, v]) => ` data-${k}='${esc(String(v))}'`).join("")}>${esc(a.label)}</button>`);
  return `<div class="sugg" role="note" aria-label="Suggestion">${icon("bulb")}<p>${esc(s.text)}</p>
    <div class="sugg-a">${s.actions.map(act).join("")}<button type="button" class="btn sm ghost" data-act="hint-later" data-id="${esc(s.id)}">Not now</button><button type="button" class="btn sm ghost" data-act="hint-never" data-id="${esc(s.id)}">Don't suggest this</button></div>
  </div>`;
}
function setHint(id, v) {
  const hq = hqOf(H.state());
  saveHQ({ ...hq, setup: { ...hq.setup, hints: { ...hq.setup.hints, [id]: v } } });
}
R.acts["hint-later"] = (el) => { setHint(el.dataset.id, snoozeUntil(nowKey())); return false; };
R.acts["hint-never"] = (el) => { setHint(el.dataset.id, "never"); return false; };
R.acts["hint-repeat"] = (el) => {
  const t = byId(H.state(), "task", el.dataset.id);
  if (!t) return false;
  let rule = null;
  try { rule = JSON.parse(el.dataset.rule); } catch { rule = { freq: "weekly", interval: 1 }; }
  const due = isKey(t.due) && t.due >= nowKey() ? t.due : addDays(nowKey(), 1);
  // opens the task's form with a suggested rhythm: nothing changes until you save it
  H.openPanel({ kind: "record", rk: "task", draft: R.drafts.task?.({ ...t, due, recur: rule }) || { ...t, due, recur: rule } });
  return false;
};
R.acts["hint-link"] = (el) => {
  const g = byId(H.state(), "goal", el.dataset.id);
  if (!g) return false;
  const draft = { ...g, measure: "linked", link: el.dataset.link };
  H.openPanel({ kind: "record", rk: "goal", draft: R.drafts.goal?.(draft) || draft });
  return false;
};

/* ── the overview strip ────────────────────────────────────────────────── */

/** A one-line nudge on the overview while setup has barely started; hidden for good from its button. */
export function setupStrip(ctx) {
  const st = ctx.state, hq = hqOf(st);
  if (st.demo || hq.setup.hidden) return "";
  const p = setupProgress(setupCtx(ctx, hq));
  if (!p.next || p.done / Math.max(1, p.total) >= 0.6) return "";
  return `<div class="su-strip"><span class="su-mini" style="--p:${Math.round((p.done / Math.max(1, p.total)) * 100)}" aria-hidden="true"></span>
    <span><b>Next to set up: ${esc(p.next.title)}</b>${p.done ? ` <em>${p.done} done</em>` : ""}</span>
    <a class="btn sm" href="#/setup?g=${p.next.group}">Continue</a><button type="button" class="btn sm ghost" data-act="setup-hide">Hide</button></div>`;
}

export { STEPS };
