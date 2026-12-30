/* ──────────────────────────────────────────────────────────────────────────
   Plain words → a calendar event, and a captured line → where it belongs.
   Deterministic (no AI, no network): the common shapes of a scheduling
   phrase are read exactly, and anything unsure is said, so the page can
   show its reading before saving instead of guessing quietly.

     parseEvent("Gym tomorrow at 2 PM", today)
     parseEvent("Dinner Friday at 7 PM", today)
     parseEvent("Call every Sunday at 11 AM", today)
     parseEvent("Focus time Wednesday from 10 AM to noon", today)
   → { title, date, startTime, endTime, allDay, recur, focus, ambiguous: [why…], found: [what was read] }

   classifyCapture(text, today) → { kind, why, fields } — kind is one of
   event, task, shopping, note, goal, journal, trip, admin, idea.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, weekdayOf, parseKey, keyOf, isKey } from "./recur.js";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_RE = "(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)";
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const dayIdx = (s) => DAYS.findIndex((d) => d.startsWith(s.toLowerCase().slice(0, 3)));
const monIdx = (s) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3)));
/** 14:30 → "2:30 PM", for messages. */
export const t12 = (m) => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`; };
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const TIME = "(noon|midnight|\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?)";

/** "2", "2pm", "2:30 PM", "14:00", "noon" → { min, meridiem: true|false } or null. */
export function readTime(s) {
  const t = String(s || "").trim().toLowerCase().replace(/\./g, "");
  if (t === "noon") return { min: 720, meridiem: true };
  if (t === "midnight") return { min: 0, meridiem: true };
  const m = t.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]); const mm = Number(m[2] || 0);
  if (h > 23 || mm > 59) return null;
  if (m[3]) { if (h > 12 || h === 0) return null; if (m[3] === "pm" && h < 12) h += 12; if (m[3] === "am" && h === 12) h = 0; return { min: h * 60 + mm, meridiem: true }; }
  return { min: h * 60 + mm, meridiem: h >= 13 || h === 0 }; // 14:00 can only be afternoon; 9:30 could be either
}
/** A bare hour with no am/pm: 1–6 is read as PM and 7–11 as AM, and either is flagged as a guess. */
function settle(t) {
  if (!t || t.meridiem) return { min: t?.min, guessed: false };
  const h = Math.floor(t.min / 60);
  if (h >= 1 && h <= 6) return { min: t.min + 720, guessed: true }; // "at 3" means 3 PM far more often
  if (h === 12) return { min: t.min, guessed: false };
  return { min: t.min, guessed: h <= 11 }; // 7–11: morning, but unsure
}
/** The coming day with that weekday (today counts). */
const nextWeekday = (today, d) => addDays(today, (d - weekdayOf(today) + 7) % 7);

/**
 * Read a scheduling phrase. `today` is the day you're living (YYYY-MM-DD); `nowMin` (minutes into it)
 * makes "Friday" mean next week when it's Friday evening already and the time has passed.
 */
export function parseEvent(text, today, { nowMin = null, defaultMin = 60 } = {}) {
  let s = ` ${String(text || "").replace(/\s+/g, " ").trim()} `;
  const found = [], ambiguous = [];
  const cut = (re) => { const m = s.match(re); if (m) s = s.replace(m[0], " "); return m; };
  let date = null, recur = null, start = null, end = null, allDay = false, durMin = null;

  // repeats
  let m;
  if ((m = cut(new RegExp(`\\b(?:every|each)\\s+((?:${DAY_RE}(?:\\s*(?:,|and|&)\\s*)?)+)\\b`, "i")))) {
    const days = [...m[1].matchAll(new RegExp(DAY_RE, "gi"))].map((x) => dayIdx(x[0]));
    recur = { freq: "weekly", days: [...new Set(days)].sort() };
    found.push(`every ${recur.days.map((d) => DAYS[d][0].toUpperCase() + DAYS[d].slice(1, 3)).join(", ")}`);
  } else if ((m = cut(/\b(every\s*day|daily)\b/i))) { recur = { freq: "daily" }; found.push("every day"); }
  else if ((m = cut(/\b(every\s+weekday|weekdays)\b/i))) { recur = { freq: "weekdays", days: [1, 2, 3, 4, 5] }; found.push("every weekday"); }
  else if ((m = cut(/\b(every\s+week|weekly)\b/i))) { recur = { freq: "weekly" }; found.push("every week"); }
  else if ((m = cut(/\b(every\s+month|monthly)\b/i))) { recur = { freq: "monthly" }; found.push("every month"); }

  // times: a range first, then a single time, then a length
  if ((m = cut(new RegExp(`\\b(?:from\\s+)?${TIME}\\s*(?:-|–|to|until|till)\\s*${TIME}`, "i")))) {
    const a = readTime(m[1]), b = readTime(m[2]);
    if (a && b) {
      // "10 to 12", "10am to noon", "2-4pm": a bare start takes the end's half of the day when that fits
      let am = a.min, bm = b.min;
      if (!a.meridiem && b.meridiem && b.min >= 720 && a.min + 720 < b.min) am = a.min + 720;
      if (!a.meridiem && !b.meridiem) { const sa = settle(a), sb = settle(b); am = sa.min; bm = sb.min; if (bm <= am) bm += 720; if (sa.guessed) ambiguous.push(`${t12(am)}–${t12(bm % 1440)} assumed: morning or afternoon?`); }
      start = am; end = bm === 0 ? 1439 : bm; // an end before the start runs past midnight (eventFromParse)
      found.push(`${t12(start)}–${t12(end)}`);
    }
  }
  if (start == null && (m = cut(new RegExp(`\\b(?:at|@)\\s*${TIME}\\b`, "i")) || (m = cut(/\b(noon|midnight|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))(?=\s|$)/i)))) {
    const t = readTime(m[1]);
    if (t) { const st = settle(t); start = st.min; if (st.guessed) ambiguous.push(`${t12(start)} assumed: AM or PM?`); found.push(t12(start)); }
  }
  if ((m = cut(/\bfor\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minutes)\b/i))) {
    durMin = Math.round(Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1));
    found.push(`${durMin} min`);
  }
  if (start == null && /\btonight\b/i.test(s)) { cut(/\btonight\b/i); start = 19 * 60; date = today; ambiguous.push("tonight: 7 PM assumed"); found.push("tonight"); }

  // dates
  if (!date) {
    if ((m = cut(/\btoday\b/i))) { date = today; found.push("today"); }
    else if ((m = cut(/\b(tomorrow|tmrw|tmr)\b/i))) { date = addDays(today, 1); found.push("tomorrow"); }
    else if ((m = cut(/\bday after tomorrow\b/i))) { date = addDays(today, 2); found.push("the day after tomorrow"); }
    else if ((m = cut(/\bin\s+(\d{1,3})\s+(day|days|week|weeks)\b/i))) { date = addDays(today, Number(m[1]) * (/^w/i.test(m[2]) ? 7 : 1)); found.push(`in ${m[1]} ${m[2]}`); }
    else if ((m = cut(new RegExp(`\\b(next|this|on)?\\s*${DAY_RE}\\b`, "i")))) {
      const d = dayIdx(m[2]);
      let k = nextWeekday(today, d);
      if (k === today && (/^next$/i.test(m[1] || "") || (start != null && nowMin != null && start <= nowMin))) k = addDays(k, 7);
      else if (/^next$/i.test(m[1] || "")) ambiguous.push(`“next ${DAYS[d]}” read as the coming one`);
      date = k; found.push(`${DAYS[d][0].toUpperCase()}${DAYS[d].slice(1)} ${parseKey(k).getDate()}`);
    } else if ((m = cut(new RegExp(`\\b(?:on\\s+)?${MON_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "i"))) || (m = cut(new RegExp(`\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON_RE}\\b`, "i")))) {
      const monFirst = isNaN(Number(m[1]));
      const mon = monIdx(monFirst ? m[1] : m[2]), day = Number(monFirst ? m[2] : m[1]);
      date = upcomingDate(today, mon, day);
      if (date) found.push(date);
    } else if ((m = cut(/\b(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
      const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
      date = y ? keyOrNull(y, Number(m[1]) - 1, Number(m[2])) : upcomingDate(today, Number(m[1]) - 1, Number(m[2]));
      if (date) found.push(date); // month/day, as written in the US
    }
  }
  if (!date && recur?.days?.length) date = nextWeekday(today, recur.days.find((d) => d >= weekdayOf(today)) ?? recur.days[0]);
  if (!date) { date = today; if (start != null || recur) ambiguous.push("no day given: today assumed"); else ambiguous.push("no day or time given"); }
  if (start == null) allDay = true;
  if (start != null && end == null) end = Math.min(1439, start + (durMin || defaultMin));
  const focus = /\b(focus|deep work|heads? down)\b/i.test(text);
  // what's left is the title: drop joining words left at the edges
  let title = s.replace(/\s+/g, " ").replace(/\b(at|on|from|to|for|this|next|the|a|an)\s*$/i, "").replace(/^\s*(at|on|from|to|for)\b/i, "").replace(/\s+([,.;:!?])/g, "$1").trim().replace(/[,;:-]+$/, "").trim();
  if (!title) { title = focus ? "Focus time" : "Event"; ambiguous.push("no title"); }
  title = title[0].toUpperCase() + title.slice(1);
  return { title, date, startTime: start == null ? null : hhmm(start), endTime: end == null ? null : hhmm(end), allDay, recur, focus, ambiguous, found };
}
function keyOrNull(y, mon, day) { const d = new Date(y, mon, day, 12); return d.getMonth() === mon && d.getDate() === day ? keyOf(d) : null; }
/** The next time a month and day comes round (this year, or next year if it's passed). */
function upcomingDate(today, mon, day) {
  const y = Number(today.slice(0, 4));
  const k = keyOrNull(y, mon, day);
  if (!k) return null;
  return k >= today ? k : keyOrNull(y + 1, mon, day);
}

/** An event record from a reading (what Calendar's quick entry and capture save). */
export function eventFromParse(p) {
  const rec = { title: p.title, start: p.date, allDay: !!p.allDay };
  if (!p.allDay) { rec.startTime = p.startTime; rec.endTime = p.endTime; if (p.endTime < p.startTime) rec.end = addDays(p.date, 1); }
  if (p.recur) rec.recur = p.recur;
  if (p.focus) rec.category = "strategic";
  return rec;
}

/* ── capture ───────────────────────────────────────────────────────────── */

export const CAPTURE_KINDS = {
  event: { label: "Calendar event", ico: "calendar", dept: "time" },
  task: { label: "Reminder or task", ico: "tasks", dept: "time" },
  shopping: { label: "Shopping list", ico: "box", dept: "lifestyle" },
  note: { label: "Note", ico: "bulb", dept: "mind" },
  idea: { label: "Idea", ico: "spark", dept: "time" },
  goal: { label: "Goal", ico: "goals", dept: "goals" },
  journal: { label: "Journal", ico: "journal", dept: "mind" },
  trip: { label: "Travel idea", ico: "plane", dept: "lifestyle" },
  admin: { label: "Personal admin", ico: "file", dept: "lifestyle" },
};
const PREFIX = { e: "event", t: "task", r: "task", s: "shopping", n: "note", i: "idea", g: "goal", j: "journal", trip: "trip", travel: "trip", a: "admin" };
const has = (re, s) => re.test(s);

/**
 * Where a captured line probably belongs, and why (shown with the suggestion). An explicit
 * prefix ("e: dinner Friday 7pm", "s: oat milk") always wins; otherwise the clearest signal does.
 * `fields` carries what was read (a date and time for an event or a due date for a task).
 */
export function classifyCapture(text, today) {
  const raw = String(text || "").trim();
  const pre = raw.match(/^([a-z]{1,6})\s*:\s*(.+)$/i);
  if (pre && PREFIX[pre[1].toLowerCase()]) return withFields(PREFIX[pre[1].toLowerCase()], pre[2].trim(), today, `You wrote “${pre[1]}:”`);
  const s = raw.toLowerCase();
  const ev = parseEvent(raw, today);
  const timed = ev.startTime != null || ev.recur;
  const dated = ev.found.some((f) => !/^\d+ min$/.test(f));
  if (has(/^(buy|get|pick up|grab|we need|need to buy|out of|restock)\b/, s) || has(/\b(groceries|grocery|shopping list)\b/, s)) return withFields("shopping", raw.replace(/^(buy|get|pick up|grab|we need|need to buy|out of|restock)\s+/i, ""), today, "Starts like a shopping item");
  if (has(/^(remind me( to)?|don'?t forget( to)?|todo|to do|remember to)\b/, s)) return withFields("task", raw.replace(/^(remind me( to)?|don'?t forget( to)?|todo|to do|remember to)\s*:?\s*/i, ""), today, "Asks to be reminded");
  if (has(/\b(renew|passport|licen[cs]e|insurance|tax(es)?|registration|warranty|bill|pay the|invoice|bank|dmv|doctor'?s? form|paperwork)\b/, s) && !timed) return withFields("admin", raw, today, "Sounds like personal admin");
  if (has(/\b(trip to|travel to|visit|vacation|holiday in|weekend in|fly to|flight to|road trip)\b/, s) && !timed) return withFields("trip", raw, today, "Sounds like a place to go");
  if (timed && (dated || ev.startTime) && !has(/^(i |i'm |felt |feeling )/, s)) return withFields("event", raw, today, `Has a ${ev.startTime ? "time" : "repeat"}${dated ? " and a day" : ""}`, ev);
  if (has(/^(goal|i want to|i'd like to|aim to|by the end of (the )?(year|month)|this year i)\b/, s)) return withFields("goal", raw.replace(/^goal\s*:?\s*/i, ""), today, "Sounds like something to work toward");
  if (has(/^(today i|i feel|i'm feeling|feeling|grateful|i'm grateful|dear diary|reflection)\b/, s)) return withFields("journal", raw, today, "Reads like a reflection");
  if (has(/^(idea|what if|maybe|could)\b/, s)) return withFields("idea", raw.replace(/^idea\s*:?\s*/i, ""), today, "Reads like an idea");
  if (dated) return withFields("task", raw, today, "Has a day: a reminder for then", ev);
  if (has(/^(call|email|text|book|schedule|fix|clean|finish|send|reply|cancel|return|order|check|ask)\b/, s)) return withFields("task", raw, today, "Starts with something to do");
  return withFields("note", raw, today, "No clear signal: kept as a note");
}

function withFields(kind, text, today, why, ev = null) {
  const fields = { title: text };
  if (kind === "event") {
    const p = ev && ev.title !== "Event" ? ev : parseEvent(text, today);
    Object.assign(fields, eventFromParse(p), { ambiguous: p.ambiguous, found: p.found });
  } else if (kind === "task") {
    const p = parseEvent(text, today);
    const dated = p.found.some((f) => !/^\d+ min$/.test(f) && !/^\d{1,2}(:\d\d)? [AP]M/.test(f));
    fields.title = p.ambiguous.includes("no title") || !dated ? text : p.title;
    if (dated && isKey(p.date)) fields.due = p.date;
    if (p.startTime && dated) fields.dueTime = p.startTime;
  }
  return { kind, why, fields };
}
