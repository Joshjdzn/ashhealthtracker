/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §4: the Orchestrator (#/orchestrate) in Overview.
     Coordinate  where your departments meet, attention first, each with
                 what it rests on (confirmed, estimate, suggestion) and the
                 records behind it
     Capacity    a week, a month or a quarter: free work and personal hours
                 against what your estimates and goals ask, and what gives
     Schedule    pick flexible work, see three ways it could fit your free
                 time side by side, and apply one: that adds local calendar
                 blocks (marked as planned), with Undo. Nothing from another
                 calendar is moved, ever.
   Logic in orchestrator.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, timeText, shortDate, relDays, money } from "./kit.js";
import { R, H, list, byId, saveRecord, deleteRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { segmented } from "./ix.js";
import { coordinate, capacity, proposeSchedules } from "./orchestrator.js";
import { netWorth } from "./wealth.js";

const BASIS = { confirmed: "Confirmed", estimate: "Estimate", suggestion: "Suggestion" };
const LEVEL_ICO = { attention: "alert", prepare: "check", info: "spark" };
const h = (min) => `${Math.round((min / 60) * 10) / 10} h`;
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Everything the orchestrator reads, from your records. */
export function orchData(ctx) {
  const st = ctx.state, hq = hqOf(st);
  const accts = list(st, "account").filter((a) => ["checking", "savings", "cash"].includes(a.type));
  const nw = accts.length ? netWorth(accts, ctx.today, hq.wealth.currency, hq.wealth.fx) : null;
  const now = new Date();
  return {
    today: ctx.today, nowMin: now.getHours() * 60 + now.getMinutes(), hqTime: hq.time, largeAt: hq.wealth.largeAt,
    events: list(st, "event"), tasks: list(st, "task"), trips: list(st, "trip"), bridged: list(st, "bridged"), goals: list(st, "goal"),
    people: list(st, "person"), interactions: list(st, "interaction"), docs: list(st, "doc"), bills: list(st, "bill"), purchases: list(st, "purchase"),
    appointments: [...list(st, "appointment"), ...list(st, "appt")], cash: nw?.asOf ? nw.total : null,
  };
}

R.pages.orchestrate = {
  title: "Orchestrator",
  render: (ctx) => {
    const p = ctx.params || {}, tab = p.t || "coordinate", d = orchData(ctx), c = cur(ctx);
    const tabs = `<nav class="orx-tabs" aria-label="Orchestrator">${[["coordinate", "Coordinate", "network"], ["capacity", "Capacity", "hourglass"], ["schedule", "Schedule", "calendar"]].map(([id, l, ic]) => `<a href="#/orchestrate?t=${id}" class="${tab === id ? "on" : ""}"${tab === id ? ' aria-current="page"' : ""}>${icon(ic)}<span>${l}</span></a>`).join("")}</nav>`;
    const head = header(ctx, { title: "Orchestrator", sub: "Where your calendar, trips, goals, money, people and work meet: what clashes, what needs preparing, and realistic ways to fit things in. Nothing is moved unless you apply it." });
    if (tab === "capacity") return `${head}${tabs}${capacityView(ctx, d, p.h || "week")}`;
    if (tab === "schedule") return `${head}${tabs}${scheduleView(ctx, d)}`;
    const sig = coordinate(d);
    return `${head}${tabs}
      ${sig.length ? `<ul class="orx-list">${sig.map((x) => `<li class="orx-s ${x.level}">
        <span class="orx-ico">${icon(LEVEL_ICO[x.level])}</span>
        <div class="orx-b"><a href="${x.href}"><b>${esc(x.title)}</b></a><p>${esc(x.why)}</p>
          <div class="orx-ev">${x.evidence.slice(0, 5).map((e) => `<span class="orx-chip k-${e.k}">${esc(e.label)}</span>`).join("")}</div></div>
        <span class="orx-basis ${x.basis}" title="${x.basis === "confirmed" ? "From records you keep" : x.basis === "estimate" ? "From your own estimates" : "A possibility, yours to take"}">${BASIS[x.basis]}</span>
        ${x.slot ? `<button type="button" class="btn sm" data-act="orx-hold" data-id="${esc(x.id)}" data-d="${x.slot.date}" data-s="${x.slot.s}">Hold the evening</button>` : ""}
      </li>`).join("")}</ul>` : `<section class="card">${empty({ ico: "network", title: "Nothing needs coordinating right now", text: "When a trip meets a deadline, goals outgrow your calendar, or an appointment needs preparing, it shows here with the records behind it." })}</section>`}
      <p class="hint small">Confirmed: from records you keep. Estimate: from your own estimates. Suggestion: a possibility, yours to take or leave.</p>`;
  },
};
const cur = (ctx) => hqOf(ctx.state).wealth.currency;

function capacityView(ctx, d, hz) {
  const c = capacity(d, hz);
  const bar = (free, asked, label) => { const max = Math.max(free, asked, 1); return `<div class="orx-cap"><div class="orx-capl"><b>${label}</b><span>${h(free)} free · ${h(asked)} asked</span></div><div class="orx-capb"><i class="free" style="width:${(free / max) * 100}%"></i><i class="ask${asked > free ? " over" : ""}" style="width:${(asked / max) * 100}%"></i></div>${asked > free ? `<em>${h(asked - free)} more than there is</em>` : asked ? `<em>${h(free - asked)} to spare</em>` : ""}</div>`; };
  return `<div class="orx-hz">${segmented({ name: "orx-h", value: hz, options: [["week", "Next 7 days"], ["month", "30 days"], ["quarter", "Quarter"]], size: "sm" })}</div>
    <section class="card">${bar(c.free.work, c.asked.work, "Work time")}${bar(c.free.personal, c.asked.personal, "Personal time")}
      <p class="hint small">Free hours come from your calendar and working hours (Settings → Time), with trips counted as away. What's asked comes from task estimates and your goals' hours a week: estimates, not facts.</p></section>
    ${c.tradeoffs.length ? section("What gives", `<p class="hint small">Not everything fits. Lowest priority first: these are what would slip if nothing changes.</p><ul class="hq-list">${c.tradeoffs.map((x) => `<li class="hq-row"><span class="rt"><b>${esc(x.title)}</b><span>${esc(x.k === "goal" ? "Goal" : "Task")} · ${h(x.minutes)} asked · ${esc(x.why)}</span></span><a class="linkbtn" href="${x.k === "goal" ? "#/goals" : "#/tasks"}">Open</a></li>`).join("")}</ul>`, { ico: "scale" }) : c.items.length ? `<p class="hint">Everything asked of this ${hz === "week" ? "week" : hz} fits the free time on your calendar.</p>` : ""}
    ${c.items.length ? section("What's asked", `<ul class="hq-list">${c.items.map((x) => `<li class="hq-row"><span class="rt"><b>${esc(x.title)}</b><span>${x.k === "goal" ? "Goal hours" : "Task estimate"} · ${h(x.minutes)}${x.due ? ` · by ${esc(shortDate(x.due))}` : ""}</span></span></li>`).join("")}</ul>`, { ico: "list" }) : `<section class="card">${empty({ ico: "hourglass", title: "Nothing is asked yet", text: "Give tasks an estimate or goals hours a week, and capacity compares them with your free time." })}</section>`}`;
}

/* ── schedule proposals ── */
function candidates(ctx, d) {
  const tasks = d.tasks.filter((x) => !x.archived && x.status === "open" && x.type !== "idea" && x.estimateMin && !x.scheduledFor).map((x) => ({ id: `task:${x.id}`, title: x.title, minutes: x.estimateMin, due: x.due || null, where: "work", pri: { high: 0, medium: 1, low: 2 }[x.priority] ?? 1, src: "Task estimate" }));
  const goals = d.goals.filter((g) => !g.archived && ["active", "planned"].includes(g.status || "active") && g.hoursPerWeek > 0).map((g) => ({ id: `goal:${g.id}`, title: `${g.title} session`, minutes: Math.min(180, Math.max(30, Math.round((g.hoursPerWeek * 60) / 3 / 15) * 15)), due: null, where: "personal", pri: { high: 0, medium: 1, low: 2 }[g.priority] ?? 1, src: `A third of ${g.hoursPerWeek} h a week` }));
  return [...tasks, ...goals];
}
function scheduleView(ctx, d) {
  const all = candidates(ctx, d);
  const ui = (H.ui.orx ||= { picked: null, props: null });
  const picked = new Set(ui.picked || all.slice(0, 6).map((x) => x.id));
  const items = all.filter((x) => picked.has(x.id));
  const props = ui.props;
  return `<div class="orx-sch">
    <section class="card orx-pick"><div class="cardhead"><h2 data-ico="list">What to fit in</h2></div>
      ${all.length ? `<ul class="orx-items">${all.map((x) => `<li><label><input type="checkbox" data-act-change="orx-pick" value="${esc(x.id)}"${picked.has(x.id) ? " checked" : ""}><span><b>${esc(x.title)}</b><small>${h(x.minutes)} · ${esc(x.src)}${x.due ? ` · by ${esc(shortDate(x.due))}` : ""}</small></span></label></li>`).join("")}</ul>
        <button type="button" class="btn primary" data-act="orx-propose"${items.length ? "" : " disabled"}>${icon("spark")}<span>Show ways it could fit</span></button>` : empty({ ico: "list", title: "Nothing flexible to place", text: "Tasks with an estimate and goals with hours a week appear here." })}
    </section>
    ${props ? `<div class="orx-props">${props.map((pr) => `<section class="card orx-prop">
        <div class="cardhead"><h2>${esc(pr.label)}</h2></div>
        <p class="orx-meta">${plural(pr.blocks.length, "block")} placed${pr.unplaced.length ? ` · <b class="neg">${pr.unplaced.length} don't fit</b>` : ""}${pr.busiest ? ` · busiest ${esc(shortDate(pr.busiest.date))} (${h(pr.busiest.minutes)})` : ""}</p>
        <ol class="orx-blocks">${pr.blocks.map((b) => `<li><time>${esc(relDays(b.date, ctx.today))}, ${esc(timeText(hhmm(b.s)))}–${esc(timeText(hhmm(b.f)))}</time><span>${esc(b.title)}${b.prep ? ` <small>incl. ${b.prep} min prep</small>` : ""}</span></li>`).join("")}</ol>
        ${pr.unplaced.length ? `<ul class="orx-un">${pr.unplaced.map((u) => `<li>${esc(u.title)}: ${esc(u.why)}</li>`).join("")}</ul>` : ""}
        <button type="button" class="btn${pr.id === "balanced" ? " primary" : ""}" data-act="orx-apply" data-p="${pr.id}"${pr.blocks.length ? "" : " disabled"}>${icon("check")}<span>Apply this</span></button>
      </section>`).join("")}</div>
      <p class="hint small">Applying adds planned blocks to your Ash HQ calendar only; your other calendars aren't changed. Each block can be moved or deleted like any event.</p>` : ""}
  </div>`;
}
R.acts["orx-pick"] = (el) => {
  const ctx = H.ctx(), all = candidates(ctx, orchData(ctx));
  const ui = (H.ui.orx ||= { picked: null, props: null });
  const set = new Set(ui.picked || all.slice(0, 6).map((x) => x.id));
  if (el.checked) set.add(el.value); else set.delete(el.value);
  ui.picked = [...set]; ui.props = null;
  H.render();
  return false;
};
R.acts["orx-propose"] = () => {
  const ctx = H.ctx(), d = orchData(ctx), all = candidates(ctx, d);
  const ui = (H.ui.orx ||= { picked: null, props: null });
  const set = new Set(ui.picked || all.slice(0, 6).map((x) => x.id));
  ui.props = proposeSchedules(all.filter((x) => set.has(x.id)), d, { days: 7 });
  H.render();
  return false;
};
R.acts["orx-apply"] = (el) => {
  const ui = H.ui.orx, pr = ui?.props?.find((x) => x.id === el.dataset.p);
  if (!pr) return false;
  if (!confirm(`Add ${plural(pr.blocks.length, "planned block")} to your Ash HQ calendar? Other calendars aren't changed.`)) return false;
  const made = [];
  for (const b of pr.blocks) {
    const rec = saveRecord("event", { id: newId("ev"), title: b.title, start: b.date, startTime: hhmm(b.s), end: b.date, endTime: hhmm(b.f), category: "Planned", notes: `Planned by the Orchestrator (${pr.label.toLowerCase()})${b.prep ? `, including ${b.prep} min to prepare` : ""}.`, status: "tentative", links: [{ k: b.itemId.split(":")[0], id: b.itemId.split(":")[1], rel: "planned for" }] }, { silent: true, quiet: true });
    if (rec) made.push(rec.id);
  }
  ui.props = null;
  H.render();
  H.toast(`${plural(made.length, "block")} added as tentative`, { label: "Undo", run: () => { for (const id of made) deleteRecord("event", id); } });
  return false;
};
R.acts["orx-hold"] = (el) => {
  const s = Number(el.dataset.s), date = el.dataset.d;
  const rec = saveRecord("event", { id: newId("ev"), title: "Catch-up (held)", start: date, startTime: hhmm(s), end: date, endTime: hhmm(s + 120), category: "Social", status: "tentative", notes: "Held by you from a suggestion. Nobody has been invited." }, { silent: true });
  if (rec) H.toast(`Evening held on ${shortDate(date)} as tentative. Nobody was invited.`, { label: "Undo", run: () => deleteRecord("event", rec.id) });
  return false;
};
document.addEventListener("change", (e) => { if (e.target.name === "orx-h") H.setRouteParams({ t: "capacity", h: e.target.value }); });
