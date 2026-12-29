/* ──────────────────────────────────────────────────────────────────────────
   Scheduling: when you're free, how sure Ash HQ is about it, and how heavy
   a week looks. Pure functions of records and dates (the page, the server
   and the tests share them). Nothing here books or moves anything.

   Every minute of a window is one of:
     busy     known: an event on a calendar Ash HQ can see (yours, a
              connected Google calendar, a subscription). Events you marked
              cancelled don't count; tentative ones do, and say so.
     held     inferred from your own settings: a protected or focus block in
              your week template, a travel day, or a day you marked off
     free     nothing known or inferred is there
   A guest's time is either known (their calendar's free/busy is shared with
   you) or unknown. Unknown is never shown as free.
   ────────────────────────────────────────────────────────────────────────── */
import { eventsOn, blocksOn } from "./time.js";
import { addDays, toMin, weekdayOf } from "./recur.js";

const RANK = { free: 0, held: 1, busy: 2 };
const guestsOf = (ev) => (ev.attendees || []).filter((a) => !a.self);
/** A meeting: an event with other people on it, or a video link. */
export const isMeeting = (ev) => guestsOf(ev).length > 0 || !!ev.video;

/**
 * Your availability on day k between win.s and win.f (minutes).
 * opts: { hqTime, plan, away (a travel day), buffer (minutes kept clear around events), heldKinds }
 * → [{ s, f, state, why }] covering the window, in order.
 */
export function dayAvailability(events, k, win, { hqTime = {}, plan = null, away = false, buffer = 0, heldKinds = ["protected", "focus"] } = {}) {
  const s0 = Math.max(0, win.s), f0 = Math.min(1440, win.f);
  if (f0 <= s0) return [];
  const n = f0 - s0;
  const state = new Array(n).fill("free"), why = new Array(n).fill("");
  const mark = (s, f, st, w) => {
    for (let m = Math.max(s0, s); m < Math.min(f0, f); m++) {
      const i = m - s0;
      if (RANK[st] > RANK[state[i]]) { state[i] = st; why[i] = w; }
    }
  };
  if (away) mark(s0, f0, "held", "Travelling");
  else if (plan?.off) mark(s0, f0, "held", "Day marked off");
  else for (const b of blocksOn(hqTime, k, plan)) if (heldKinds.includes(b.kind)) mark(b.s, b.f, "held", `${b.label} (${b.kind === "protected" ? "protected time" : "focus block"})`);
  for (const o of eventsOn(events, k)) {
    if (o.allDay || o.start == null || o.ev.status === "cancelled" || o.ev.transparent) continue;
    // an event that started yesterday and runs past midnight still fills the start of today
    const s = o.date === k ? o.start : 0, f = o.date === k ? o.finish : o.finish - 1440;
    if (f <= 0) continue;
    if (buffer) { mark(s - buffer, s, "held", `Buffer before “${o.ev.title}”`); mark(f, f + buffer, "held", `Buffer after “${o.ev.title}”`); }
    mark(s, f, "busy", `${o.ev.title}${o.ev.status === "tentative" ? " (tentative)" : ""}`);
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const last = out[out.length - 1];
    if (last && last.state === state[i] && last.why === why[i]) last.f = s0 + i + 1;
    else out.push({ s: s0 + i, f: s0 + i + 1, state: state[i], why: why[i] });
  }
  return out;
}

/** Busy instants (ISO start/end) → { [date]: [{ s, f }] } in this device's time, split at midnight. */
export function busyByDay(spans = []) {
  const out = {};
  for (const { start, end } of spans) {
    let a = new Date(start), b = new Date(end);
    if (!(b > a)) continue;
    for (let guard = 0; a < b && guard < 40; guard++) {
      const k = `${a.getFullYear()}-${String(a.getMonth() + 1).padStart(2, "0")}-${String(a.getDate()).padStart(2, "0")}`;
      const midnight = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1);
      const stop = b < midnight ? b : midnight;
      const s = a.getHours() * 60 + a.getMinutes();
      const f = stop === midnight ? 1440 : stop.getHours() * 60 + stop.getMinutes();
      (out[k] ||= []).push({ s, f });
      a = midnight;
    }
  }
  return out;
}

/**
 * Times that would work for something `duration` minutes long.
 * days: [date…]; win(k) → { s, f } or null (a day not to look at);
 * avail(k) → your segments (dayAvailability); people: [{ email, known, busy: { [date]: [{s,f}] } }];
 * allowFocus: offer times inside focus blocks (never protected time). step: minutes between candidates.
 * → [{ date, s, f, quality: "clear"|"unconfirmed", note, unknown: [emails] }] best first, a few a day.
 */
export function findSlots({ days, duration, win, avail, people = [], allowFocus = false, step = 15, perDay = 3, limit = 12, today = null, nowMin = null }) {
  const unknown = people.filter((p) => !p.known).map((p) => p.email);
  const known = people.filter((p) => p.known);
  const out = [];
  for (const k of days) {
    const w = win(k);
    if (!w) continue;
    const segs = avail(k);
    const ok = (m) => {
      const seg = segs.find((x) => m >= x.s && m < x.f);
      if (!seg) return false;
      if (seg.state === "free") return true;
      return allowFocus && seg.state === "held" && /focus block/.test(seg.why);
    };
    const inFocus = (s, f) => segs.some((x) => x.state === "held" && /focus block/.test(x.why) && x.s < f && x.f > s);
    const guestBusy = (s, f) => known.find((p) => (p.busy[k] || []).some((b) => b.s < f && b.f > s));
    let start = Math.ceil(w.s / step) * step;
    if (k === today && nowMin != null) start = Math.max(start, Math.ceil((nowMin + 15) / step) * step);
    const cands = [];
    for (let s = start; s + duration <= w.f; s += step) {
      let fits = true;
      for (let m = s; m < s + duration; m++) if (!ok(m)) { fits = false; break; }
      if (!fits || guestBusy(s, s + duration)) continue;
      const focus = inFocus(s, s + duration);
      cands.push({ date: k, s, f: s + duration, quality: unknown.length ? "unconfirmed" : "clear", unknown, focus,
        note: [focus ? "In a focus block" : "", unknown.length ? `${unknown.length === 1 ? unknown[0] : `${unknown.length} guests`}: calendar not shared, so not checked` : ""].filter(Boolean).join(" · ") });
    }
    // a few spread across the day: prefer on-the-hour starts and times outside focus blocks
    const score = (c) => (c.focus ? 100 : 0) + (c.s % 60 ? 10 : 0) + (c.s % 30 ? 5 : 0);
    const picked = [];
    for (const c of [...cands].sort((a, b) => score(a) - score(b) || a.s - b.s)) {
      if (picked.length >= perDay) break;
      if (picked.some((p) => Math.abs(p.s - c.s) < Math.max(90, duration))) continue;
      picked.push(c);
    }
    out.push(...picked.sort((a, b) => a.s - b.s));
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

/**
 * How heavy days a..b are: scheduled and meeting minutes, meetings outside working hours,
 * back-to-back runs and the longest open stretch inside working hours. All from the calendar:
 * planned time, never time spent.
 */
export function workload(events, a, b, hqTime = {}) {
  const ws = toMin(hqTime.workStart || "09:00"), we = toMin(hqTime.workEnd || "17:30");
  const workDays = hqTime.workDays || [1, 2, 3, 4, 5];
  const days = [];
  for (let k = a; k <= b; k = addDays(k, 1)) {
    const timed = eventsOn(events, k).filter((o) => !o.allDay && o.start != null && o.date === k && o.ev.status !== "cancelled" && !o.ev.transparent).sort((x, y) => x.start - y.start);
    const workday = workDays.includes(weekdayOf(k));
    let scheduled = 0, meetingMin = 0, meetings = 0, outside = 0, chains = 0, run = 1;
    for (let i = 0; i < timed.length; i++) {
      const o = timed[i], m = Math.min(1440, o.finish) - o.start;
      scheduled += m;
      if (isMeeting(o.ev)) {
        meetings += 1; meetingMin += m;
        if (!workday || o.start < ws || o.finish > we) outside += 1;
      }
      const next = timed[i + 1];
      if (next && next.start - o.finish < 5 && next.start >= o.start) run += 1;
      else { if (run >= 3) chains += 1; run = 1; }
    }
    let longest = 0;
    if (workday) {
      let cur = ws;
      for (const o of timed) { if (o.start > cur) longest = Math.max(longest, Math.min(o.start, we) - cur); cur = Math.max(cur, Math.min(o.finish, we)); }
      if (we > cur) longest = Math.max(longest, we - cur);
    }
    days.push({ date: k, workday, scheduled, meetings, meetingMin, outside, chains, longestFree: workday ? longest : null });
  }
  const sum = (f) => days.reduce((n, d) => n + d[f], 0);
  const busiest = days.reduce((m, d) => (d.meetingMin > (m?.meetingMin || 0) ? d : m), null);
  return { days, total: { scheduled: sum("scheduled"), meetings: sum("meetings"), meetingMin: sum("meetingMin"), outside: sum("outside"), chains: sum("chains") }, busiest };
}
