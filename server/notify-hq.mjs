/* ──────────────────────────────────────────────────────────────────────────
   Ash HQ notifications: tasks, event reminders, bills, renewals, home tasks,
   birthdays and decisions due for review. They go through the same notifier
   as everything else (categories, quiet hours, digests, daily limit).

   Tasks and events marked private are never named. Private groups
   (finance, relationships, decisions) are discreet by
   default (Settings → Ash HQ → Privacy): the notification says something
   needs a look without naming it, because notifications show on lock
   screens and in browser pushes.
   ────────────────────────────────────────────────────────────────────────── */
import { cleanHQ } from "../js/hq/records.js";
import { eventsOn, taskBuckets } from "../js/hq/time.js";
import { renewalsSoon, datesSoon, choreSummary } from "../js/hq/lifestyle.js";
import { billsSoon } from "../js/hq/wealth.js";
import { decisionsToReview } from "../js/hq/mind.js";
import { addDays, daysBetween } from "../js/hq/recur.js";
import { briefNotice } from "../js/hq/chiefofstaff.js";
import { reportDue } from "../js/hq/analytics.js";

const HQ_KINDS = ["task", "event", "bill", "renewal", "chore", "person", "decision", "journal", "mindful", "trip"];

/** The HQ records and settings the rules need, loaded once per run. */
export async function loadHQ(store) {
  const [meta, ...lists] = await Promise.all([store.getMeta("hq"), ...HQ_KINDS.map((k) => store.listItems(k))]);
  const live = (l) => (l || []).filter((x) => x && !x.archived);
  return { hq: cleanHQ(meta), ...Object.fromEntries(HQ_KINDS.map((k, i) => [`${k}s`, live(lists[i])])) };
}

const when = (k, today) => { const n = daysBetween(today, k); return n === 0 ? "today" : n === 1 ? "tomorrow" : n < 0 ? `${-n} day${n === -1 ? "" : "s"} ago` : `in ${n} days`; };
const on = (x, dept) => x.hq.departments[dept] !== false;
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const clock = (m) => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${((h + 11) % 12) + 1}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`; };

export const HQ_RULES = [
  {
    // Sprint 11 §5: briefings delivered at the times you chose (off until you switch them on). Counts only: a
    // notification shows on a lock screen, so nothing is named; the full briefing opens in Ash HQ.
    id: "hq.briefing", category: "hq",
    run({ today, min, local, hqx }, n) {
      if (!hqx) return;
      const b = hqx.hq.briefing;
      const ctx = { today, events: hqx.events, tasks: hqx.tasks, bills: hqx.bills, trips: hqx.trips };
      const at = (t) => min >= hm(t) && min < hm(t) + 180;
      if (b.deliver.morning && at(b.morningAt)) { const x = briefNotice("morning", ctx); if (x) n.emit({ type: "hq.briefing", category: "hq", priority: "info", key: `hq:brief:m:${today}`, fp: "1", title: x.title, body: x.body, link: "#/briefing?k=morning" }); }
      if (b.deliver.evening && at(b.eveningAt)) { const x = briefNotice("evening", ctx); if (x) n.emit({ type: "hq.briefing", category: "hq", priority: "info", key: `hq:brief:e:${today}`, fp: "1", title: x.title, body: x.body, link: "#/briefing?k=evening" }); }
      if (b.deliver.weekly && local?.weekday === b.weeklyDay && at(b.weeklyAt)) { const x = briefNotice("week", ctx); if (x) n.emit({ type: "hq.briefing", category: "hq", priority: "info", key: `hq:brief:w:${today}`, fp: "1", title: x.title, body: x.body, link: "#/briefing?k=week" }); }
    },
  },
  {
    id: "hq.tasks", category: "hq",
    run({ today, min, hqx }, n) {
      if (!hqx || !on(hqx, "time")) return;
      const key = `hq:tasks:${today}`;
      const b = taskBuckets(hqx.tasks, today);
      const due = [...b.overdue, ...b.today.filter((t) => !b.overdue.includes(t))];
      if (!due.length) return n.cancel(key);
      if (min < hm("08:00")) return;
      n.emit({
        type: "hq.tasks", category: "hq", priority: "info", key, fp: due.map((t) => t.id).sort().join(","), minGapH: 3,
        title: `${due.length} task${due.length === 1 ? "" : "s"} for today${b.overdue.length ? ` (${b.overdue.length} overdue)` : ""}`,
        // tasks marked private are counted but never named (notifications show on lock screens)
        body: [...due.filter((t) => !t.private).slice(0, 3).map((t) => t.title), ...(due.some((t) => t.private) ? [`${due.filter((t) => t.private).length} private`] : [])].join(" · "), link: "#/tasks",
      });
    },
  },
  {
    id: "hq.events", category: "hq",
    run({ today, min, hqx }, n) {
      if (!hqx || !on(hqx, "time")) return;
      for (const o of eventsOn(hqx.events, today)) {
        const r = o.ev.remind;
        if (r == null || o.start == null || o.date !== today || o.allDay) continue;
        const key = `hq:ev:${o.ev.id}:${today}`;
        if (min >= o.finish) { n.cancel(key); continue; }
        if (min < o.start - r || min > o.start + 5) continue;
        const priv = o.ev.private === true; // a private event says when, never what or where
        n.emit({ type: "hq.event", category: "hq", priority: "reminder", key, fp: `${o.start}`, title: `${priv ? "Private event" : o.ev.title} at ${clock(o.start)}`, body: [priv ? "" : o.ev.location, r ? `in ${o.start - min > 0 ? o.start - min : 0} min` : ""].filter(Boolean).join(" · ") || "Starting now", link: "#/calendar?v=day" });
      }
    },
  },
  {
    id: "hq.bills", category: "hq",
    run({ today, hqx }, n) {
      if (!hqx || !on(hqx, "wealth")) return;
      const discreet = hqx.hq.privacy.discreet;
      for (const x of billsSoon(hqx.bills, today, 7)) {
        const key = `hq:bill:${x.b.id}:${x.due}`;
        if (x.b.autopay || x.inDays > (x.b.remindDays ?? 3)) continue;
        n.emit({ type: "hq.bill", category: "hq", priority: x.inDays <= 0 ? "important" : "info", key, fp: x.due,
          title: discreet ? "A bill is due soon" : `${x.b.name} due ${when(x.due, today)}`,
          body: discreet ? "Open Ash HQ to see which one." : x.b.amount ? `About ${Math.round(x.b.amount).toLocaleString("en-US")} ${hqx.hq.wealth.currency}` : "", link: "#/budget" });
      }
    },
  },
  {
    id: "hq.renewals", category: "hq",
    run({ today, hqx }, n) {
      if (!hqx || !on(hqx, "lifestyle")) return;
      for (const x of renewalsSoon(hqx.renewals, today, 60)) {
        if (x.remindFrom > today) continue;
        n.emit({ type: "hq.renewal", category: "hq", priority: x.inDays <= 3 ? "important" : "info", key: `hq:renew:${x.r.id}:${x.due}`, fp: x.due, minGapH: 72,
          title: `${x.r.title} ${x.inDays < 0 ? "was due" : "due"} ${when(x.due, today)}`, body: x.r.provider || "", link: "#/admin" });
      }
    },
  },
  {
    id: "hq.home", category: "hq",
    run({ today, min, hqx }, n) {
      if (!hqx || !on(hqx, "lifestyle")) return;
      const key = `hq:home:${today}`;
      const s = choreSummary(hqx.chores, today);
      if (!s.due.length) return n.cancel(key);
      if (min < hm("09:00")) return;
      n.emit({ type: "hq.home", category: "hq", priority: "reminder", key, fp: s.due.map((x) => x.c.id).sort().join(","), minGapH: 6,
        title: `${s.due.length} home task${s.due.length === 1 ? "" : "s"} due`, body: s.due.slice(0, 3).map((x) => x.c.title).join(" · "), link: "#/home" });
    },
  },
  {
    id: "hq.dates", category: "hq",
    run({ today, hqx }, n) {
      if (!hqx || !on(hqx, "lifestyle")) return;
      const discreet = hqx.hq.privacy.discreet;
      for (const x of datesSoon(hqx.persons, today, 3)) {
        n.emit({ type: "hq.date", category: "hq", priority: "info", key: `hq:date:${x.p.id}:${x.label}:${x.date}`, fp: x.date,
          title: discreet ? `A ${x.label.toLowerCase()} is coming up` : `${x.p.name}'s ${x.label.toLowerCase()} ${when(x.date, today)}`,
          body: discreet ? "Open People in Ash HQ." : x.p.gifts?.length ? `Gift ideas: ${x.p.gifts.slice(0, 2).join(", ")}` : "", link: "#/people" });
      }
    },
  },
  {
    id: "hq.decisions", category: "hq",
    run({ today, hqx }, n) {
      if (!hqx || !on(hqx, "mind")) return;
      const discreet = hqx.hq.privacy.discreet;
      for (const d of decisionsToReview(hqx.decisions, today)) {
        n.emit({ type: "hq.decision", category: "hq", priority: "info", key: `hq:dec:${d.id}`, fp: d.reviewOn, minGapH: 24 * 7,
          title: discreet ? "A decision is ready to look back on" : `Look back: ${d.title}`, body: "Its review date has come. What actually happened?", link: "#/decisions" });
      }
    },
  },
  {
    // Sprint 11 §20: a saved report set to repeat, when the week (Monday) or month (the 1st) it covers is over. The
    // link opens it for exactly that period, worked out then from your records; the notification carries no figures.
    id: "hq.reports", category: "hq",
    run({ today, min, hqx }, n) {
      if (!hqx || min < hm("08:00")) return;
      const discreet = hqx.hq.privacy.discreet;
      for (const r of hqx.hq.analytics.saved || []) {
        const due = r.every && reportDue(r.every, today);
        if (!due) continue;
        n.emit({ type: "hq.report", category: "hq", priority: "info", key: `hq:report:${r.id}:${today}`, fp: today,
          title: discreet ? `A ${r.every} report is ready` : `Your ${r.every} report: ${r.name}`,
          body: `${r.every === "weekly" ? "Last week" : "Last month"}, from your records.`, link: `#/analytics?r=${encodeURIComponent(r.id)}&k=custom&a=${due.a}&b=${due.b}` });
      }
    },
  },
  {
    // optional, set in Mind: a nudge at your chosen time if you haven't written today. Never names or quotes anything.
    id: "hq.journal", category: "hq",
    run({ today, min, hqx }, n) {
      const at = hqx?.hq.mind.reminder.journal;
      const key = `hq:journal:${today}`;
      if (!at || !on(hqx, "mind")) return;
      if (hqx.journals.some((j) => j.date === today && !j.draft)) return n.cancel(key);
      if (min < hm(at)) return;
      n.emit({ type: "hq.journal", category: "hq", priority: "info", key, fp: today, title: "A few minutes for your journal?", body: "Only if you'd like to.", link: "#/journal" });
    },
  },
  {
    id: "hq.meditate", category: "hq",
    run({ today, min, hqx }, n) {
      const at = hqx?.hq.mind.reminder.meditate;
      const key = `hq:meditate:${today}`;
      if (!at || !on(hqx, "mind")) return;
      if (hqx.mindfuls.some((m) => m.date === today)) return n.cancel(key);
      if (min < hm(at)) return;
      n.emit({ type: "hq.meditate", category: "hq", priority: "info", key, fp: today, title: "Time for a pause?", body: "A few minutes of meditation, if it suits you.", link: "#/mind" });
    },
  },
];

const hm = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
export { hhmm, addDays };
