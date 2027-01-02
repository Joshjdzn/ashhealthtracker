/* ──────────────────────────────────────────────────────────────────────────
   The Briefing page (#/briefing): this morning, this evening, this week —
   from what's recorded (briefing.js). A section that isn't connected says
   so instead of showing a zero; every observation says what it's based on.
   The command center's "Briefing" widget shows the one for the time of day.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header } from "./kit.js";
import { R, H, list, byId } from "./registry.js";
import { hqOf } from "./records.js";
import { morningBriefing, eveningReview, weeklyReview } from "./briefing.js";
import { sourcesFor } from "./bridge.js";
import { dayKey, dayMinutes } from "./recur.js";
import { frame } from "./widgets.js";
import { chiefSections } from "./chiefofstaff.js";
import { orchData } from "./orchestrateview.js";
import { saveHQ } from "./registry.js";
import { inboxCache } from "./inboxview.js";
import { sleepMinutes } from "../metrics.js";
import { plannedFor } from "../training.js";
import { stepsNow } from "../stepsview.js";

/** Everything the briefings read, gathered once per draw. */
export function briefData(ctx) {
  const st = ctx.state, hq = hqOf(st);
  const mail = inboxCache.summary && inboxCache.summary.accounts?.length ? inboxCache.summary : null;
  return {
    today: ctx.today, nowMin: dayMinutes(), hq, src: sourcesFor(ctx), days: ctx.days, g: ctx.g, mail,
    events: list(st, "event"), tasks: list(st, "task"), habits: list(st, "habit"), goals: list(st, "goal"), bills: list(st, "bill"),
    renewals: list(st, "renewal"), txns: list(st, "txn"), accounts: list(st, "account"), trips: list(st, "trip"), reservations: list(st, "reservation"), bridged: list(st, "bridged"), docs: list(st, "doc"), loans: list(st, "loan"), entries: list(st, "timeentry"), captures: list(st, "capture"),
    plan: byId(st, "plan", `d-${ctx.today}`), sleepOf: (day) => (day ? sleepMinutes(day) : null), trainingToday: plannedFor(ctx.g?.plan, ctx.today),
    stepTarget: (() => { try { return stepsNow(ctx).target; } catch { return null; } })(), dayOf: (iso) => dayKey(iso),
  };
}

const STATUS = { ok: "", empty: "Nothing to note", unavailable: "Not available" };
export function sections(list, { compact = false } = {}) {
  return list.map((s) => `<section class="bf-s st-${s.status}">
    <h3>${esc(s.title)}${s.status !== "ok" ? ` <span class="bf-st">${STATUS[s.status]}</span>` : ""}</h3>
    ${s.items.length ? `<ul>${s.items.slice(0, compact ? 3 : 8).map((i) => `<li>${i.href ? `<a href="${esc(i.href)}">${esc(i.text)}</a>` : esc(i.text)}${i.tag ? ` <em class="bf-tag">${esc(i.tag)}</em>` : ""}${i.basis ? ` <small>· ${esc(i.basis)}</small>` : ""}</li>`).join("")}</ul>` : ""}
    ${s.note && !compact ? `<p class="bf-note">${esc(s.note)}</p>` : s.note && s.status !== "ok" ? `<p class="bf-note">${esc(s.note)}</p>` : ""}
  </section>`).join("");
}

const KINDS = { morning: ["Morning briefing", morningBriefing, "sun"], evening: ["Evening review", eveningReview, "moon"], week: ["The week", weeklyReview, "review"] };
const timeKind = () => (dayMinutes() >= (hqOf(H.state()).briefing?.evening ?? 16) * 60 ? "evening" : "morning");
/** Which department each section comes from: a department you switched off, or left out of briefings, isn't shown. */
const SEC_DEPT = { schedule: "time", conflicts: "time", soon: "time", priorities: "time", reminders: "time", done: "time", left: "time", tomorrow: "time", time: "time", next: "time", health: "health", activity: "health", money: "wealth", moneydates: "wealth", travel: "travel", habits: "goals", goals: "goals" };
const shownSecs = (ctx, secs) => { const hq = hqOf(ctx.state); return secs.filter((s) => { const d = SEC_DEPT[s.id]; return !d || (hq.departments?.[d] !== false && hq.briefing?.depts?.[d] !== false); }); };

R.pages.briefing = {
  title: "Briefing",
  render: (ctx) => {
    const kind = KINDS[ctx.params?.k] ? ctx.params.k : timeKind();
    const [title, fn] = KINDS[kind];
    const data = briefData(ctx);
    // Sprint 11: the chief of staff's sections first (only those with something to say), then the day's briefing
    let chief = [];
    try { chief = chiefSections(kind, { ...orchData(ctx), nowMin: data.nowMin }); } catch (err) { console.warn("chief of staff", err); }
    const hqb = hqOf(ctx.state).briefing;
    const secs = [...chief, ...shownSecs(ctx, fn(data))].slice(0, hqb.detail === "short" && ctx.params?.all !== "1" ? 8 : 40);
    const off = Object.entries(hqOf(ctx.state).briefing?.depts || {}).filter(([, v]) => v === false).map(([k]) => k);
    return `${header(ctx, { title, sub: "Built from what's recorded here. Sections that aren't connected say so; nothing missing is shown as zero, and each observation says what it's based on." })}
      <div class="seg bf-tabs" role="tablist">${Object.entries(KINDS).map(([k, [l]]) => `<button type="button" role="tab" data-act="bf-kind" data-v="${k}" aria-pressed="${k === kind}">${esc(l)}</button>`).join("")}</div>
      <div class="bf-grid">${sections(secs)}</div>
      ${!data.mail ? `<p class="hint small">${icon("mail")} Email sections appear once Gmail is connected (Get connected).</p>` : ""}
      ${off.length ? `<p class="hint small">Departments left out of briefings: ${off.map(esc).join(", ")} (Personalize).</p>` : ""}
      ${hqb.detail === "short" && ctx.params?.all !== "1" ? `<p class="hint small"><a href="#/briefing?k=${kind}&all=1">Show every section</a></p>` : ""}
      ${deliveryCard(hqb)}`;
  },
};
R.acts["bf-kind"] = (el) => { H.setRouteParams({ k: el.dataset.v }); return false; };

/* ── delivery: when briefings arrive as notifications (off until you switch them on) ── */
const WDN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function deliveryCard(b) {
  const row = (k, label, time, extra = "") => `<div class="bfd-row"><label class="kx-tog sm"><input type="checkbox" role="switch" data-bfd="${k}"${b.deliver[k] ? " checked" : ""}><i></i><span><b>${label}</b></span></label>${extra}<input type="time" data-bfd-at="${k}" value="${esc(time)}" aria-label="${label} time"></div>`;
  return `<details class="card bfd"${Object.values(b.deliver).some(Boolean) ? "" : ""}><summary>${icon("bell")} Delivery <small>${Object.entries(b.deliver).filter(([, v]) => v).map(([k]) => k).join(", ") || "off"}</small></summary>
    <p class="hint small">A short notification at the time you choose, through your notification settings (quiet hours, digests, life modes). It shows counts only, never names or amounts; the full briefing opens here.</p>
    ${row("morning", "Morning briefing", b.morningAt)}${row("evening", "Tomorrow at a glance (evening)", b.eveningAt)}${row("weekly", "Week ahead", b.weeklyAt, `<select data-bfd-day aria-label="Day of the week">${WDN.map((d, i) => `<option value="${i}"${i === b.weeklyDay ? " selected" : ""}>${d}</option>`).join("")}</select>`)}
    <div class="bfd-row"><span class="kxf-l">Detail on this page</span><select data-bfd-detail><option value="short"${b.detail === "short" ? " selected" : ""}>Short: the most relevant</option><option value="full"${b.detail === "full" ? " selected" : ""}>Full: every section</option></select></div>
    <p class="hint small"><a href="#/notifications">Notification settings</a> · <a href="#/personalize">Departments in briefings</a></p></details>`;
}
document.addEventListener("change", (e) => {
  const t = e.target; if (!t.closest?.(".bfd")) return;
  const hq = hqOf(H.state()), b = structuredClone(hq.briefing);
  if (t.dataset.bfd) b.deliver[t.dataset.bfd] = t.checked;
  else if (t.dataset.bfdAt) b[t.dataset.bfdAt === "weekly" ? "weeklyAt" : `${t.dataset.bfdAt}At`] = t.value;
  else if (t.matches("[data-bfd-day]")) b.weeklyDay = Number(t.value);
  else if (t.matches("[data-bfd-detail]")) b.detail = t.value;
  else return;
  saveHQ({ ...hq, briefing: b });
});

R.widgets.brief = {
  label: "Briefing", dept: "overview", ico: "brief", sizes: [2, 3, 4],
  render: (ctx, w) => {
    const kind = timeKind();
    const [title, fn] = KINDS[kind];
    const secs = shownSecs(ctx, fn(briefData(ctx))).filter((s) => s.status === "ok");
    const body = secs.length ? `<div class="bf-grid compact${w >= 3 ? " cols" : ""}">${sections(secs.slice(0, w >= 3 ? 6 : 3), { compact: true })}</div>`
      : `<p class="w-empty">${icon("brief")}<span>Nothing to brief yet. As your calendar, tasks and health data fill in, this summarises the ${kind === "morning" ? "day ahead" : "day behind you"}.</span></p>`;
    return frame("brief", w, { label: title, ico: KINDS[kind][2], href: `#/briefing?k=${kind}`, body });
  },
};
