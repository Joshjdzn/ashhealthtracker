/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10 §28 (built in Sprint 11): life modes (pure, tested in
   test/s11modes.test.js; the server reads it for notifications).
   A mode is a lens you switch on yourself: Work, Travel, Gym, Social,
   Vacation, Evening, Shopping, Learning or Review. It reorders the
   Overview's departments, puts its quick actions first, and sets which
   notifications come through now; the rest wait for the digest (nothing
   is dropped). Navigation never changes and nothing is hidden. Ash HQ may
   suggest a mode from your own records (an active trip, a gym session on
   the calendar, evening hours), but it never switches one on by itself.
   ────────────────────────────────────────────────────────────────────────── */

/** notify: "all" (everything as usual), "important" (important and critical now; info waits for the digest), "critical" (only critical now). */
export const MODES = {
  work: { label: "Work", icon: "briefcase", accent: "time", notify: "important", focus: ["time", "overview", "wealth"], quick: ["task", "timer", "event", "capture-note"], blurb: "Calendar and tasks first; personal notes wait" },
  travel: { label: "Travel", icon: "plane", accent: "travel", notify: "important", focus: ["travel", "wealth", "overview"], quick: ["expense", "trip", "scan", "log-water"], blurb: "Today's plans, bookings and trip spending" },
  gym: { label: "Gym", icon: "dumbbell", accent: "health", notify: "critical", focus: ["health", "goals"], quick: ["log-workout", "log-water", "log-food"], blurb: "Logging first; everything else waits" },
  social: { label: "Social", icon: "users", accent: "people", notify: "important", focus: ["people", "lifestyle", "overview"], quick: ["expense", "event", "journal"], blurb: "People, plans and shared costs" },
  vacation: { label: "Vacation", icon: "sun", accent: "travel", notify: "critical", focus: ["travel", "lifestyle", "health"], quick: ["expense", "journal", "log-water"], blurb: "Only what can't wait gets through" },
  evening: { label: "Evening", icon: "moon", accent: "mind", notify: "important", focus: ["mind", "health", "lifestyle"], quick: ["journal", "meditate", "read", "log-day"], blurb: "Wind down: reflection and tomorrow's plan" },
  shopping: { label: "Shopping", icon: "cart", accent: "lifestyle", notify: "important", focus: ["lifestyle", "wealth"], quick: ["shopping", "expense", "scan"], blurb: "The list, budgets and receipts" },
  learning: { label: "Learning", icon: "graduation", accent: "mind", notify: "critical", focus: ["mind", "goals"], quick: ["capture-note", "timer", "read"], blurb: "Study and notes, fewer interruptions" },
  review: { label: "Review", icon: "review", accent: "goals", notify: "all", focus: ["goals", "wealth", "time", "overview"], quick: ["task", "capture-note", "expense"], blurb: "Weekly review: goals, money and the week ahead" },
};
export const NOTIFY_LABEL = { all: "Everything as usual", important: "Important and urgent now, the rest in the digest", critical: "Only urgent now, the rest in the digest" };

/** The active mode, with your changes on top of its defaults, or null (none, or its end date has passed). */
export function activeMode(hq, today) {
  const m = hq?.modes;
  if (!m?.active || !MODES[m.active]) return null;
  if (m.until && today && m.until < today) return null;
  const custom = m.custom?.[m.active] || {};
  return { id: m.active, ...MODES[m.active], ...Object.fromEntries(Object.entries(custom).filter(([, v]) => v != null && (!Array.isArray(v) || v.length))), since: m.since || null, until: m.until || null };
}

/** Whether a notification of this priority comes through now in a mode; otherwise it waits for the digest. */
export function notifyNow(mode, priority) {
  const level = mode?.notify || "all";
  if (priority === "critical" || level === "all") return true;
  if (level === "important") return priority === "important" || priority === "reminder";
  return false;
}

/** Departments in the order a mode puts them (its focus first, the rest as they were). */
export function orderFor(mode, order) {
  if (!mode) return order;
  const f = mode.focus || [];
  return [...f.filter((d) => order.includes(d)), ...order.filter((d) => !f.includes(d))];
}

/** Quick action ids with the mode's first (no duplicates). */
export function quickFor(mode, ids) {
  if (!mode) return ids;
  return [...new Set([...(mode.quick || []), ...ids])];
}

/**
 * Modes your records suggest right now, with the reason (never switched on for you):
 *   on a trip (travel, or vacation for a leisure trip) · a gym/workout event now · weekday working hours (work) ·
 *   late evening (evening) · your weekly review day (review).
 * Dismissed suggestions (hq.modes.dismissed: { id: day }) don't come back that day.
 * in: { trips, events, today, minutes (of the local day), weekday (0–6), workDays, workStart, workEnd, reviewDay }
 */
export function suggestModes(hq, { trips = [], events = [], today, minutes = 0, weekday = 1, workDays = [1, 2, 3, 4, 5], workStart = "09:00", workEnd = "17:30", reviewDay = 0 } = {}) {
  const out = [];
  const dismissed = hq?.modes?.dismissed || {};
  const hm = (s) => { const [h, m] = String(s).split(":").map(Number); return h * 60 + (m || 0); };
  const trip = trips.find((t) => !t.archived && t.status !== "cancelled" && t.start && t.start <= today && (t.end || t.start) >= today);
  if (trip) out.push({ id: ["leisure", "romantic", "adventure", "family"].includes(trip.purpose) ? "vacation" : "travel", why: `You're on ${trip.name}` });
  const gym = events.find((e) => !e.allDay && e.start === today && e.startTime && /\b(gym|workout|training|climb|run|yoga|pilates|swim|lift)/i.test(`${e.title} ${e.category || ""}`) && hm(e.startTime) - 30 <= minutes && hm(e.endTime || e.startTime) >= minutes);
  if (gym) out.push({ id: "gym", why: `${gym.title} is on now` });
  if (!trip && workDays.includes(weekday) && minutes >= hm(workStart) && minutes < hm(workEnd)) out.push({ id: "work", why: "It's your working hours" });
  if (minutes >= 20 * 60 + 30 || minutes < 60) out.push({ id: "evening", why: "It's late evening" });
  if (weekday === reviewDay && minutes >= 16 * 60 && minutes < 21 * 60) out.push({ id: "review", why: "It's your weekly review day" });
  const active = hq?.modes?.active;
  const seen = new Set();
  return out.filter((x) => x.id !== active && dismissed[x.id] !== today && !seen.has(x.id) && seen.add(x.id));
}
