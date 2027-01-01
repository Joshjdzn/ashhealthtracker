/* ──────────────────────────────────────────────────────────────────────────
   Sprint 09: alerts from what Autopilot finds (pure; tested in
   test/s9notify.test.js). Autopilot runs on the server every half hour and
   after syncs; this turns the findings that matter soon into notifications:
   flight check-in, travel documents, trip preparation, things landing while
   you're away, bookings in email, late or due loan payments, trials ending,
   price rises, likely repayments, Apple Health going quiet, and one quiet
   "waiting for your review" line.

   Not overwhelming you:
   - only findings due now or soon (a few "later" ones are left for the app);
   - three or more in one category become one combined notification;
   - the notifier's own rules still apply: categories can be off or a daily
     or weekly digest, quiet hours, a daily limit, and the same thing is
     never sent twice (key + content);
   - discreet mode hides what it's about (travel and money are private groups).
   ────────────────────────────────────────────────────────────────────────── */

/** Which findings become alerts: [category, priority]. Anything not listed stays in the app only. */
export const AP_ALERT = {
  checkin: ["travel", "important"], traveldocs: ["travel", "important"], prep: ["travel", "info"], away: ["travel", "info"], bookings: ["travel", "info"],
  loanpay: ["money", "info"], renewal: ["money", "important"], pricechange: ["money", "info"], loanmatch: ["money", "info"],
  healthsync: ["system", "important"],
};
const GENERIC = { travel: ["A travel reminder", "Open Ash HQ to see it."], money: ["A money reminder", "Open Ash HQ to see it."], system: ["Something needs a look", "Open Ash HQ to see it."] };
const CAT_NAME = { travel: "travel", money: "money", system: "connection" };

/**
 * → [emit payloads] for the notifier. visible: Autopilot's proposals (after dismissals/snoozes); review: how many
 * offer a change waiting for approval; day: the owner's date; discreet: hide contents.
 */
export function apAlerts({ visible = [], review = 0, day, discreet = false, departments = {} } = {}) {
  const picked = visible.filter((p) => AP_ALERT[p.det] && p.level !== "off" && (p.when === "now" || p.when === "soon" || p.det === "pricechange") && departments[p.dept] !== false);
  const by = new Map();
  for (const p of picked) { const [cat] = AP_ALERT[p.det]; (by.get(cat) || by.set(cat, []).get(cat)).push(p); }
  const out = [];
  for (const [cat, ps] of by) {
    const top = ps.some((p) => (p.det === "loanpay" ? /late/.test(p.key) : AP_ALERT[p.det][1] === "important")) ? "important" : "info";
    if (ps.length >= 3) {
      const [gt, gb] = GENERIC[cat];
      out.push({ type: "ap.summary", category: cat, priority: top, key: `ap:sum:${cat}:${day}`, fp: ps.map((p) => p.key).sort().join("|"), minGapH: 6,
        title: discreet ? gt : `${ps.length} ${CAT_NAME[cat]} things need a look`, body: discreet ? gb : ps.slice(0, 3).map((p) => p.title).join(" · ").slice(0, 400), link: "#/autopilot" });
      continue;
    }
    for (const p of ps) {
      const pri = p.det === "loanpay" && /late/.test(p.key) ? "important" : AP_ALERT[p.det][1];
      const [gt, gb] = GENERIC[cat];
      out.push({ type: `ap.${p.det}`, category: cat, priority: pri, key: `ap:${p.key}`, fp: p.key, minGapH: 12,
        title: discreet ? gt : p.title, body: discreet ? gb : String(p.why || "").slice(0, 400), link: p.primary?.href || "#/autopilot" });
    }
  }
  if (review > 0) out.push({ type: "ap.review", category: "automation", priority: "info", key: `ap:review:${day}`, fp: String(review), minGapH: 20,
    title: `${review} Autopilot suggestion${review === 1 ? "" : "s"} wait${review === 1 ? "s" : ""} for your review`, body: "Nothing is changed until you approve it.", link: "#/autopilot" });
  return out;
}

/** A background job that keeps failing: one alert per distinct error. */
export function jobFailureAlert(job, state) {
  if (!state || (state.failures || 0) < 3) return null;
  return { type: "job.failing", category: "automation", priority: "important", key: `job:fail:${job.id}`, fp: String(state.lastError || "error").slice(0, 120), minGapH: 12,
    title: `${job.label || job.id} keeps failing in the background`, body: `${state.failures} attempts in a row (${String(state.lastError || "").slice(0, 160)}). Nothing half-done was saved; it keeps retrying.`, link: "#/autopilot" };
}
