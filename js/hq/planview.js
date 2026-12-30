/* ──────────────────────────────────────────────────────────────────────────
   The year plan (#/plan?y=2027). An optional, guided way to shape a year:
   a theme, up to three words, the areas you want to focus on, and one
   objective for each — then, when you're ready, each objective becomes a
   real goal (horizon "year", dated to the year), measured however you like.

   Nothing is filled in for you. The prompts are questions, not answers, and
   an empty plan stays empty. Saved in HQ settings (plans[year]).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, plural } from "./kit.js";
import { R, H, list, saveHQ } from "./registry.js";
import { hqOf, GOAL_AREAS } from "./records.js";
import { goalProgress } from "./goals.js";
import { sourcesFor } from "./bridge.js";
import { ring } from "./widgets.js";

const yearOf = (ctx) => (/^20\d\d$/.test(ctx.params?.y || "") ? ctx.params.y : ctx.today.slice(0, 4) >= "2027" ? ctx.today.slice(0, 4) : "2027");
const blank = { theme: "", words: [], focus: [], objectives: {}, why: "", review: "" };
const PROMPTS = [
  "What would make this year feel well spent, looking back from December?",
  "What do you want more of? What do you want less of?",
  "Which one change would make the others easier?",
  "What are you already doing that deserves to keep going?",
];

R.pages.plan = {
  title: "Year plan",
  render: (ctx) => {
    const y = yearOf(ctx);
    const hq = hqOf(ctx.state);
    const p = { ...blank, ...(hq.plans[y] || {}) };
    const src = sourcesFor(ctx);
    const goals = list(ctx.state, "goal").filter((g) => g.status !== "archived" && (g.horizon === "year" || g.horizon === "multi-year") && (String(g.target || "").startsWith(y) || String(g.start || "").startsWith(y)));
    const byArea = (a) => goals.filter((g) => g.area === a);
    const focusCards = p.focus.map((a) => {
      const area = GOAL_AREAS.find((x) => x.id === a);
      const obj = p.objectives[a] || "";
      const gs = byArea(a);
      return `<li class="yp-area" style="--nc:var(--a-${area.dept})">
        <div class="yp-ah"><b>${esc(area.name)}</b><button type="button" class="linkbtn" data-act="yp-focus" data-a="${a}" aria-label="Remove ${esc(area.name)} from the focus">${icon("x")}</button></div>
        <label class="field"><span>Objective for ${y}</span><span class="inp"><input name="obj-${a}" value="${esc(obj)}" maxlength="300" placeholder="In your words: what would progress here look like?"></span></label>
        ${gs.length ? `<ul class="yp-goals">${gs.map((g) => { const pr = goalProgress(g, src); return `<li>${ring(pr.frac, { size: 34, stroke: 4, color: `var(--a-${area.dept})` })}<button type="button" class="linkish" data-act="hq-edit" data-kind="goal" data-id="${esc(g.id)}">${esc(g.title)}<em>${esc(pr.label)}</em></button></li>`; }).join("")}</ul>` : ""}
        <button type="button" class="btn sm ghost" data-act="yp-goal" data-a="${a}"${obj ? "" : " disabled title=\"Write the objective first\""}>${icon("plus")}<span>${gs.length ? "Add another goal" : "Turn into a goal"}</span></button>
      </li>`;
    }).join("");
    const others = GOAL_AREAS.filter((a) => !p.focus.includes(a.id));
    return `${header(ctx, { title: `${y}`, sub: "An optional plan for the year: a theme, the areas that matter most, and what you want from each. Nothing here is decided for you." })}
      <div class="yp-years seg" role="group" aria-label="Year">${[Number(y) - 1, Number(y), Number(y) + 1].map((x) => `<a href="#/plan?y=${x}" class="${String(x) === y ? "on" : ""}"${String(x) === y ? ' aria-current="page"' : ""}>${x}</a>`).join("")}</div>
      <form class="yp" data-form="yp-save" data-y="${y}">
        <section class="card yp-theme">
          <h2 data-ico="target">The year's theme</h2>
          <label class="field yp-big"><span class="sr-only">Theme</span><span class="inp"><input name="theme" value="${esc(p.theme)}" maxlength="120" placeholder="A phrase to steer by, e.g. “Build the foundations”"></span></label>
          <div class="yp-words">${[0, 1, 2].map((i) => `<label class="field"><span class="sr-only">Word ${i + 1}</span><span class="inp"><input name="w${i}" value="${esc(p.words[i] || "")}" maxlength="30" placeholder="${["One word", "Another", "A third (optional)"][i]}"></span></label>`).join("")}</div>
          <label class="field"><span>Why this, why now (optional)</span><textarea name="why" rows="2" maxlength="1000">${esc(p.why)}</textarea></label>
          <details class="yp-prompts"><summary>Questions that can help</summary><ul>${PROMPTS.map((q) => `<li>${esc(q)}</li>`).join("")}</ul></details>
        </section>
        <section class="card">
          <div class="cardhead"><h2 data-ico="map">Focus areas <span class="sub">${p.focus.length} of 6 chosen</span></h2></div>
          ${p.focus.length ? `<ol class="yp-areas">${focusCards}</ol>` : `<p class="hint">Pick up to six areas you want this year to be about. Fewer is usually better.</p>`}
          ${p.focus.length < 6 ? `<div class="cc-add">${others.map((a) => `<button type="button" class="cap-chip" data-act="yp-focus" data-a="${a.id}" style="--acc:var(--a-${a.dept})">${icon("plus")}<span>${esc(a.name)}</span></button>`).join("")}</div>` : ""}
        </section>
        <section class="card">
          <h2 data-ico="review">At the end of ${y}</h2>
          <label class="field"><span>A look back (fill in when the year closes)</span><textarea name="review" rows="3" maxlength="2000" placeholder="What happened, what you learned, what carries into ${Number(y) + 1}">${esc(p.review)}</textarea></label>
        </section>
        <div class="actions yp-save"><button type="submit" class="btn primary">Save the plan</button><span class="hint small">${goals.length ? `${plural(goals.length, "goal")} set for ${y} so far.` : `No goals dated ${y} yet.`} Goals made here show on the Goals page and the Life Map.</span></div>
      </form>`;
  },
};

/** The form as a plan (what's typed counts, even before Save). */
function readPlan(f, prev) {
  const el = f.elements;
  const objectives = {};
  for (const a of prev.focus) { const v = el[`obj-${a}`]?.value?.trim(); if (v) objectives[a] = v; }
  return { ...prev, theme: el.theme.value.trim(), words: [0, 1, 2].map((i) => el[`w${i}`].value.trim()).filter(Boolean), why: el.why.value.trim(), review: el.review.value.trim(), objectives };
}
function savePlan(y, plan) {
  const hq = hqOf(H.state());
  saveHQ({ ...hq, plans: { ...hq.plans, [y]: plan } });
}

R.forms["yp-save"] = (f) => {
  const y = f.dataset.y;
  savePlan(y, readPlan(f, { ...blank, ...(hqOf(H.state()).plans[y] || {}) }));
  H.toast(`Plan for ${y} saved`);
};
R.acts["yp-focus"] = (el) => {
  const f = document.querySelector('form[data-form="yp-save"]');
  const y = f.dataset.y;
  const prev = readPlan(f, { ...blank, ...(hqOf(H.state()).plans[y] || {}) });
  const a = el.dataset.a;
  const focus = prev.focus.includes(a) ? prev.focus.filter((x) => x !== a) : [...prev.focus, a].slice(0, 6);
  savePlan(y, { ...prev, focus });
  return false;
};
R.acts["yp-goal"] = (el) => {
  const f = document.querySelector('form[data-form="yp-save"]');
  const y = f.dataset.y, a = el.dataset.a;
  const plan = readPlan(f, { ...blank, ...(hqOf(H.state()).plans[y] || {}) });
  savePlan(y, plan);
  H.runAct("hq-new", { kind: "goal", preset: JSON.stringify({ title: plan.objectives[a] || "", area: a, horizon: "year", status: "planned", start: `${y}-01-01`, target: `${y}-12-31`, measure: "milestones" }) });
  return false;
};
