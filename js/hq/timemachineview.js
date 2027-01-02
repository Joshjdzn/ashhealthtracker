/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the Time Machine (#/timemachine) and the review stories
   (#/story) in Goals.
   Go back to a month, a quarter or a year: what you recorded then, section
   by section, each line marked recorded, reconstructed or missing. The
   story page writes it up in fixed sentences (no AI), quotes your own
   lessons, lists what wasn't recorded, and keeps your review (kind
   `retro`, journal group) with the numbers frozen when you saved it, so a
   later visit shows the snapshot beside today's reconstruction. Nothing
   is scored; journals are never read. Logic in timemachine.js (pure).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, money } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { cashFlow, netWorth } from "./wealth.js";
import { timeTotals } from "./time.js";
import { valueOf } from "../metrics.js";
import { sourcesFor } from "./bridge.js";
import { addDays } from "./recur.js";
import { periodOf, periodFacts, storyOf, snapshotOf, sinceSnapshot } from "./timemachine.js";

const SEC_ICO = { money: "wallet", goals: "flag", health: "pulse", experiences: "sparkles", travel: "plane", people: "users", entertainment: "film", projects: "folder", decisions: "decision", learning: "book", time: "clock" };
const BASIS = { recorded: "Recorded", reconstructed: "Reconstructed", missing: "Not recorded", confirmed: "Confirmed", snapshot: "Snapshot" };

/** Everything the pure facts need, worked out from your records for one period. */
function factsFor(ctx, p) {
  const st = ctx.state, hq = hqOf(st), k = ctx.today, c = hq.wealth.currency, fx = hq.wealth.fx;
  const end = p.end < k ? p.end : k;
  const accounts = list(st, "account");
  const flow = p.future ? null : cashFlow(list(st, "txn"), p.start, end, { accounts, base: c, fx });
  const w0 = netWorth(accounts, addDays(p.start, -1), c, fx), w1 = netWorth(accounts, end, c, fx);
  const worth = { start: w0.asOf ? { total: w0.total, asOf: w0.asOf } : null, end: w1.asOf ? { total: w1.total, asOf: w1.asOf } : null };
  const src = sourcesFor(ctx);
  const health = (d) => {
    const day = ctx.days?.[d];
    if (!day) return null;
    const steps = valueOf("steps", day), sleep = src.sleepHours(d), workout = (day.workouts?.length || 0) > 0 || !!day.workout, water = src.waterMl(d);
    return steps != null || sleep != null || workout || water ? { steps, sleep, workout } : null;
  };
  const tt = timeTotals(list(st, "timeentry"), hq.time.categories, p.start, end);
  const catName = Object.fromEntries((hq.time.categories || []).map((x) => [x.id, x.name]));
  const time = { total: tt.total, byCat: Object.entries(tt.byCat).sort((a, b) => b[1] - a[1]).map(([id, minutes]) => ({ name: catName[id] || id, minutes })) };
  return periodFacts({
    flow, worth, health, time,
    goals: list(st, "goal", { archived: true }), trips: list(st, "trip"), experiences: list(st, "experience"), interactions: list(st, "interaction"),
    decisions: list(st, "decision"), projects: list(st, "project"), books: st.library?.books || [], bridged: list(st, "bridged"), principles: list(st, "principle"),
    names: (id) => byId(st, "person", id)?.name || "Someone",
    cur: (v) => money(Math.round(v), c, { cents: false }),
  }, p, k);
}

const retroId = (p) => `rv-${p.id}`;
const retroOf = (st, p) => byId(st, "retro", retroId(p)) || byId(st, "retro", `demo_${retroId(p)}`);
const tag = (b) => `<em class="tmx-b ${b}">${BASIS[b] || b}</em>`;

function picker(p, today, page) {
  const kinds = [["month", "Month"], ["quarter", "Quarter"], ["year", "Year"]];
  const y = p.start.slice(0, 4), mo = Number(p.start.slice(5, 7));
  const as = { month: `${y}-${p.start.slice(5, 7)}`, quarter: `${y}-Q${Math.ceil(mo / 3)}`, year: y };
  const cy = Number(today.slice(0, 4));
  return `<div class="tmx-pick">
    <div class="kx-seg sm tmx-seg" role="group" aria-label="Period">${kinds.map(([id, l]) => `<a class="tmx-sg${p.kind === id ? " on" : ""}" href="#/${page}?p=${as[id]}"${p.kind === id ? ' aria-current="true"' : ""}><span>${l}</span></a>`).join("")}</div>
    <div class="cal-nav"><a class="nav" href="#/${page}?p=${p.prev}" aria-label="Earlier">‹</a><h2 class="cal-title">${esc(p.label)}</h2><a class="nav${p.start > today ? " off" : ""}" href="#/${page}?p=${p.next}" aria-label="Later">›</a></div>
    <div class="tmx-years" role="group" aria-label="Year">${[cy, cy - 1, cy - 2, cy - 3].map((yy) => `<a class="srcchip${p.kind === "year" && y === String(yy) ? " on" : ""}" href="#/${page}?p=${yy}">${yy}</a>`).join("")}</div>
  </div>`;
}

/* ── Time Machine ── */
R.pages.timemachine = {
  title: "Time Machine",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, p = periodOf(ctx.params?.p, k);
    const head = header(ctx, { title: "Time Machine", sub: "Go back to a month, a quarter or a year and see what you recorded then. Nothing is filled in: what wasn't recorded says so.", actions: `<a class="btn" href="#/story?p=${p.id}">${icon("review")}<span>Read it as a story</span></a>` });
    if (p.future) return `${head}${picker(p, k, "timemachine")}${empty({ ico: "hourglass", title: `${p.label} hasn't happened yet`, text: "The Time Machine only goes back. For what's ahead, try the calendar or the life simulator.", action: `<a class="btn" href="#/simulate">Open the simulator</a>` })}`;
    const f = factsFor(ctx, p), retro = retroOf(st, p), since = retro ? sinceSnapshot(retro.snapshot, f) : [];
    const got = f.sections.filter((s) => s.status !== "missing"), none = f.sections.filter((s) => s.status === "missing");
    const card = (s) => `<section class="card tmx-sec" style="--tm:var(--a-${deptOf(s.id)})"><div class="cardhead"><h2 data-ico="${SEC_ICO[s.id]}">${esc(s.title)}</h2></div>
      <ul class="tmx-lines">${s.lines.map((l) => `<li>${l.href ? `<a href="${l.href}">${esc(l.text)}</a>` : `<span>${esc(l.text)}</span>`}${tag(l.basis)}${l.note ? `<small>${esc(l.note)}</small>` : ""}</li>`).join("")}</ul></section>`;
    return `${head}${picker(p, k, "timemachine")}
      ${p.partial ? `<p class="hint small tmx-partial">${icon("info")} ${esc(p.label)} isn't over yet: this is up to today.</p>` : ""}
      ${retro ? `<section class="card tmx-retro"><div class="cardhead"><h2 data-ico="review">Your review of ${esc(p.label)}</h2><a class="linkbtn" href="#/story?p=${p.id}">Open</a></div>
        ${retro.wins ? `<p class="rv-txt">${esc(retro.wins.slice(0, 280))}${retro.wins.length > 280 ? "…" : ""}</p>` : ""}
        ${since.length ? `<p class="hint small">${tag("snapshot")} Since you saved it, records dated in this period changed: ${since.map((x) => `${esc(x.title.toLowerCase())} ${x.then} → ${x.now}`).join(", ")}.</p>` : retro.snapshot ? `<p class="hint small">${tag("snapshot")} The records still match the numbers saved with your review.</p>` : ""}</section>` : ""}
      <div class="tmx-grid">${got.map(card).join("")}</div>
      ${none.length ? `<section class="card tmx-none"><div class="cardhead"><h2 data-ico="info">Not recorded in ${esc(p.label)}</h2></div><p class="hint">${none.map((s) => esc(s.title)).join(" · ")}. Nothing is shown for these rather than a guess or a zero.</p></section>` : ""}
      <p class="hint small tmx-legend">${tag("recorded")} a fact you logged · ${tag("reconstructed")} worked out now from records dated then · ${tag("snapshot")} as saved with your review · ${tag("missing")} nothing was logged</p>`;
  },
};
const DEPT = { money: "wealth", goals: "goals", health: "health", experiences: "lifestyle", travel: "travel", people: "people", entertainment: "lifestyle", projects: "goals", decisions: "mind", learning: "mind", time: "time" };
const deptOf = (id) => DEPT[id] || "overview";

/* ── Review stories ── */
R.pages.story = {
  title: "Reviews",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, p = periodOf(ctx.params?.p, k);
    const retro = retroOf(st, p);
    const saved = list(st, "retro").sort((a, b) => b.period.localeCompare(a.period));
    const head = header(ctx, { title: p.future ? "Reviews" : storyOf({ period: p, sections: [], words: [] }).title, sub: "Your month, quarter or year, written up from what you recorded. Every sentence is built from your records with fixed wording: no AI, no guesses.", actions: `<a class="btn" href="#/timemachine?p=${p.id}">${icon("hourglass")}<span>Time Machine</span></a>` });
    if (p.future) return `${head}${picker(p, k, "story")}${empty({ ico: "review", title: `${p.label} hasn't happened yet` })}`;
    const f = factsFor(ctx, p), story = storyOf(f), since = retro ? sinceSnapshot(retro.snapshot, f) : [];
    const paras = [];
    for (const part of story.parts) { const last = paras[paras.length - 1]; if (last && last.id === part.id) last.parts.push(part); else paras.push({ id: part.id, parts: [part] }); }
    return `${head}${picker(p, k, "story")}
      <div class="rvw-grid">
        <article class="card rvw-story">
          ${p.partial ? `<p class="hint small">${icon("info")} ${esc(p.label)} isn't over yet: this is the story so far.</p>` : ""}
          ${paras.length ? paras.map((x) => `<p class="rvw-p" style="--tm:var(--a-${deptOf(x.id)})">${x.parts.map((s) => `<span class="rvw-s ${s.basis}"${s.note ? ` title="${esc(s.note)}"` : ""}>${s.href ? `<a href="${s.href}">${esc(s.text)}</a>` : esc(s.text)}</span>`).join(" ")}</p>`).join("") : `<p class="hint">Nothing was recorded in ${esc(p.label)}, so there's no story to tell. That's not a judgement, just an empty page.</p>`}
          ${story.words.length ? `<h3 class="rvw-h">In your own words</h3>${story.words.map((w) => `<blockquote class="rvw-q">${esc(w.text.slice(0, 400))}${w.text.length > 400 ? "…" : ""}${w.from ? `<cite>${esc(w.from)}</cite>` : ""}</blockquote>`).join("")}` : ""}
          ${story.missing.length ? `<p class="rvw-miss">${tag("missing")} ${story.missing.map(esc).join(", ")}: nothing recorded, so nothing is said.</p>` : ""}
          <p class="hint small tmx-legend">${tag("confirmed")} from records you logged · ${tag("reconstructed")} worked out now from records dated then · no estimates or AI text are used here</p>
        </article>
        <div class="rvw-side" role="complementary">
          <form class="card rvw-form" data-form="retro" data-p="${esc(p.id)}">
            <div class="cardhead"><h2 data-ico="journal">${retro ? "Your review" : "Write your review"}</h2></div>
            ${[["wins", "What went well"], ["hard", "What was hard"], ["lessons", "What you learned"], ["next", "What's next"]].map(([n, l]) => `<label class="field"><span>${l}</span><textarea name="${n}" rows="3" maxlength="8000">${esc(retro?.[n] || "")}</textarea></label>`).join("")}
            <div class="rvw-fa"><button type="submit" class="btn primary">${icon("check")}<span>${retro ? "Save changes" : "Save review"}</span></button>${retro ? `<button type="button" class="linkbtn" data-act="rv-refreeze" data-p="${esc(p.id)}">Update the saved numbers</button>` : ""}</div>
            <p class="hint small">Kept privately with your journal group and never scored. ${retro?.snapshot?.at ? `Numbers frozen ${esc(String(retro.snapshot.at).slice(0, 10))}.` : "The numbers above are frozen with it when you save."}</p>
            ${since.length ? `<p class="hint small">${tag("snapshot")} Changed since then: ${since.map((x) => `${esc(x.title.toLowerCase())} ${x.then} → ${x.now}`).join(", ")}.</p>` : ""}
          </form>
          ${saved.length ? section("Saved reviews", `<ul class="hq-list">${saved.slice(0, 12).map((r) => { const rp = periodOf(r.period, k); return `<li class="hq-row"><a class="rt" href="#/story?p=${esc(rp.id)}"><b>${esc(rp.label)}</b><span>${esc(rp.kind)}</span></a></li>`; }).join("")}</ul>`, { ico: "history" }) : ""}
        </div>
      </div>`;
  },
};

R.forms.retro = (form) => {
  const ctx = H.ctx(), p = periodOf(form.dataset.p, ctx.today), prev = retroOf(ctx.state, p);
  const val = (n) => form.elements[n].value.trim();
  if (!prev && !["wins", "hard", "lessons", "next"].some(val)) { H.toast("Write something first"); return false; }
  const rec = saveRecord("retro", { ...(prev || {}), id: prev?.id || retroId(p), period: p.id, kind: p.kind, title: `${p.label} review`, wins: val("wins"), hard: val("hard"), lessons: val("lessons"), next: val("next"), snapshot: prev?.snapshot || snapshotOf(factsFor(ctx, p), new Date().toISOString()) });
  if (rec) H.toast(prev ? "Review saved" : "Review saved, with today's numbers frozen");
  return false;
};
R.acts["rv-refreeze"] = (el) => {
  const ctx = H.ctx(), p = periodOf(el.dataset.p, ctx.today), prev = retroOf(ctx.state, p);
  if (!prev) return false;
  saveRecord("retro", { ...prev, snapshot: snapshotOf(factsFor(ctx, p), new Date().toISOString()) });
  H.toast("Saved numbers updated");
  return false;
};
