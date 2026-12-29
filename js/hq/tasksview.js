/* ──────────────────────────────────────────────────────────────────────────
   Time → Tasks. Capture fast, sort later: a task with no date waits in the
   inbox; ideas never go overdue; repeating tasks roll on when done.
   Estimates are labelled as estimates; nothing here guesses your time.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, empty, chip, dur, timeText, shortDate, relDays, plural, WD, WD_LONG, MO } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord } from "./registry.js";
import { taskBuckets } from "./time.js";
import { addDays, parseKey, weekdayOf, ruleText, isKey } from "./recur.js";

const LISTS = [["today", "Today"], ["upcoming", "Upcoming"], ["inbox", "Inbox"], ["ideas", "Ideas"], ["done", "Done"], ["archived", "Archived"]];
const PRI = { urgent: ["Urgent", "bad"], high: ["High", "warn"], medium: ["Medium", ""], low: ["Low", "calm"] };
const LEV = { delegate: "Delegate", automate: "Automate", eliminate: "Eliminate", simplify: "Simplify", batch: "Batch" };

function row(t, today, { done = false } = {}) {
  const subs = t.subtasks || [];
  const subDone = subs.filter((s) => s.done).length;
  const meta = [];
  if (done) meta.push(t.completedAt ? `Done ${relDays(t.completedAt.slice(0, 10), today)}` : "Done");
  else if (t.due) {
    const late = t.due < today;
    meta.push(`<span class="${late ? "late" : ""}">${late ? `Overdue · was due ${relDays(t.due, today)}` : t.due === today ? "Today" : relDays(t.due, today)}${t.dueTime ? ` · ${timeText(t.dueTime)}` : ""}</span>`);
  }
  if (t.scheduledFor && !done) meta.push(`Block ${shortDate(t.scheduledFor.slice(0, 10))} ${timeText(t.scheduledFor.slice(11, 16))}`);
  if (t.estimateMin) meta.push(`<span class="est" title="Your estimate">~${dur(t.estimateMin)}</span>`);
  if (subs.length) meta.push(`${subDone}/${subs.length} subtasks`);
  if (t.category) meta.push(esc(t.category));
  if (t.recur) meta.push(`${icon("repeat")} ${esc(ruleText(t.recur, t.due))}`);
  const chips = [t.priority && PRI[t.priority] && !done ? chip(PRI[t.priority][0], PRI[t.priority][1]) : "", t.leverage ? chip(LEV[t.leverage], "calm") : ""].join("");
  return `<li class="trow${done ? " done" : ""}${t.type === "idea" ? " idea" : ""}">
    ${t.type === "idea" ? `<span class="tbulb">${icon("bulb")}</span>` : `<button type="button" class="rcheck${done ? " on" : ""}" data-act="task-done" data-id="${esc(t.id)}" aria-pressed="${done}" aria-label="${done ? "Mark not done" : `Mark ${esc(t.title)} done`}">${done ? icon("check") : ""}</button>`}
    <button type="button" class="tbody" data-act="hq-edit" data-kind="task" data-id="${esc(t.id)}">
      <b>${esc(t.title)}</b>${meta.length ? `<span class="tmeta">${meta.join("<i>·</i>")}</span>` : ""}
    </button>
    ${chips ? `<span class="tchips">${chips}</span>` : ""}
    ${t.archived ? `<button type="button" class="btn sm ghost" data-act="hq-archive" data-kind="task" data-id="${esc(t.id)}">Restore</button>` : t.type === "idea" ? `<button type="button" class="btn sm ghost" data-act="task-promote" data-id="${esc(t.id)}" title="Make it a task for today">Do it</button>` : ""}
  </li>`;
}

const listOf = (items, today, o) => `<ul class="tlist">${items.map((t) => row(t, today, o)).join("")}</ul>`;

function groupedByDue(items, today) {
  const groups = new Map();
  for (const t of items) {
    const k = t.due;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  return [...groups].map(([k, ts]) => {
    const p = parseKey(k);
    const label = k === addDays(today, 1) ? "Tomorrow" : `${WD_LONG[p.getDay()]}, ${MO[p.getMonth()]} ${p.getDate()}`;
    return `<section class="tgroup"><h3>${label}<span>${ts.length}</span></h3>${listOf(ts, today)}</section>`;
  }).join("");
}

function totals(ts) {
  const est = ts.reduce((n, t) => n + (t.estimateMin || 0), 0);
  const unest = ts.filter((t) => !t.estimateMin).length;
  return est ? `<span class="est">~${dur(est)} estimated${unest ? `, ${unest} without an estimate` : ""}</span>` : "";
}

R.pages.tasks = {
  title: "Tasks",
  render: (ctx) => {
    const today = ctx.today;
    const all = list(ctx.state, "task", { archived: true });
    const b = taskBuckets(all, today);
    const cur = LISTS.some(([id]) => id === ctx.params?.l) ? ctx.params.l : "today";
    const todayList = [...b.overdue, ...b.today.filter((t) => !b.overdue.includes(t))];
    const counts = { today: todayList.length, upcoming: b.upcoming.length, inbox: b.inbox.length, ideas: b.ideas.length, done: b.done.length, archived: b.archived.length };
    let body = "";
    if (cur === "today") {
      const doneToday = b.done.filter((t) => t.completedAt?.slice(0, 10) === today);
      body = todayList.length
        ? `<div class="tsum">${plural(todayList.length, "task")} for today${b.overdue.length ? ` · <span class="late">${b.overdue.length} overdue</span>` : ""} ${totals(todayList) ? `· ${totals(todayList)}` : ""}</div>${listOf(todayList, today)}`
        : empty({ ico: "check", title: doneToday.length ? "Today's list is clear" : "Nothing due today", text: b.inbox.length ? `${plural(b.inbox.length, "task")} in your inbox could use a date.` : "Add one above, or plan from your inbox." });
      if (doneToday.length) body += `<section class="tgroup"><h3>Done today<span>${doneToday.length}</span></h3>${listOf(doneToday, today, { done: true })}</section>`;
    } else if (cur === "upcoming") body = b.upcoming.length ? groupedByDue(b.upcoming, today) : empty({ ico: "calendar", title: "Nothing scheduled ahead", text: "Tasks with a future due date collect here, by day." });
    else if (cur === "inbox") body = b.inbox.length ? `<div class="tsum">No date yet: give each a day, or leave it here until it matters.</div>${listOf(b.inbox, today)}` : empty({ ico: "tasks", title: "Inbox zero", text: "Tasks you add without a date land here." });
    else if (cur === "ideas") body = b.ideas.length ? `<div class="tsum">Ideas aren't commitments: they never go overdue.</div>${listOf(b.ideas, today)}` : empty({ ico: "bulb", title: "No ideas parked", text: "Choose “Idea” as the kind when you add one." });
    else if (cur === "done") body = b.done.length ? listOf(b.done.slice(0, 60), today, { done: true }) + (b.done.length > 60 ? `<p class="hint small">Showing the latest 60 of ${b.done.length}.</p>` : "") : empty({ ico: "check", title: "Nothing completed yet" });
    else body = b.archived.length ? listOf(b.archived, today) : empty({ ico: "archive", title: "Nothing archived" });
    return `${header(ctx, { title: "Tasks", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="task">${icon("plus")}<span>New task</span></button>` })}
    <form class="tcap card" data-form="task-quick">
      ${icon("plus", "tcap-i")}
      <input name="title" placeholder="Add a task — press Enter" maxlength="300" autocomplete="off" aria-label="New task">
      <span class="inp"><select name="when" aria-label="When">
        <option value="">Inbox</option><option value="today"${cur === "today" ? " selected" : ""}>Today</option><option value="tomorrow">Tomorrow</option><option value="weekend">This weekend</option><option value="nextweek">Next week</option><option value="idea"${cur === "ideas" ? " selected" : ""}>Idea</option>
      </select></span>
      <button type="submit" class="btn">Add</button>
    </form>
    <nav class="tabs ttabs" aria-label="Task lists">${LISTS.map(([id, l]) => `<button type="button" class="tab${id === cur ? " on" : ""}" data-act="task-list" data-l="${id}" aria-pressed="${id === cur}">${l}${counts[id] ? `<em>${counts[id]}</em>` : ""}</button>`).join("")}</nav>
    <section class="card tcard">${body}</section>`;
  },
};

R.counts.tasknav = (ctx) => {
  const b = taskBuckets(list(ctx.state, "task"), ctx.today);
  return b.today.length + b.overdue.filter((t) => !b.today.includes(t)).length;
};

/* ── actions ───────────────────────────────────────────────────────────── */

function dueFor(when, today) {
  const wd = weekdayOf(today);
  if (when === "today") return today;
  if (when === "tomorrow") return addDays(today, 1);
  if (when === "weekend") return wd === 6 || wd === 0 ? today : addDays(today, 6 - wd);
  if (when === "nextweek") return addDays(today, ((8 - wd) % 7) || 7);
  return undefined;
}
R.forms["task-quick"] = (f) => {
  const title = f.elements.title.value.trim();
  if (!title) return;
  const when = f.elements.when.value;
  const today = H.ctx().today;
  saveRecord("task", { title, status: "open", type: when === "idea" ? "idea" : "task", priority: "none", due: when === "idea" ? undefined : dueFor(when, today) });
  f.elements.title.value = "";
  H.toast(when === "idea" ? "Idea parked" : `Added${when ? ` for ${f.elements.when.selectedOptions[0].text.toLowerCase()}` : " to your inbox"}`);
  setTimeout(() => document.querySelector('.tcap input[name="title"]')?.focus(), 0);
};
R.acts["task-list"] = (el) => { H.setRouteParams({ l: el.dataset.l }); return false; };
R.acts["task-promote"] = (el) => {
  const t = byId(H.state(), "task", el.dataset.id);
  if (!t) return false;
  patchRecord("task", t.id, { type: "task", due: H.ctx().today });
  H.toast("Moved to today");
  return false;
};

export { isKey, WD };
