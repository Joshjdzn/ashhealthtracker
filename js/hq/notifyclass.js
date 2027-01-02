/* Ash HQ: notification classes (Sprint 11 §17.1). Pure and shared by the server and the page.

   Every notification falls into one of seven classes, worked out from its
   priority, category and type, so the Notifications page can group them
   and say where each came from. Classes don't change delivery: quiet
   hours, digests, life modes and daily limits still decide that. */

export const NOTIFY_CLASSES = {
  immediate: { label: "Needs you now", order: 0 },
  deadline: { label: "Deadlines coming up", order: 1 },
  prep: { label: "Preparation", order: 2 },
  routine: { label: "Routine reminders", order: 3 },
  action: { label: "Suggested actions", order: 4 },
  info: { label: "For your information", order: 5 },
  optional: { label: "Optional suggestions", order: 6 },
};
const SOURCE = { system: "Ash HQ", travel: "Travel", money: "Money", automation: "Autopilot", nutrition: "Food", weight: "Weight", fitness: "Fitness", recovery: "Recovery", insights: "Insights", achievements: "Achievements", phases: "Phases", hq: "Ash HQ" };

/** The class of one notification: { priority, category, type }. */
export function classOf(n = {}) {
  const t = String(n.type || ""), c = String(n.category || "");
  if (n.priority === "critical" || /^security\./.test(t)) return "immediate";
  if (/(due|deadline|bill|renewal|expir|payment|trial|return|overdue)/i.test(t)) return "deadline";
  if (/(prep|trip|flight|checkin|check-in|appointment|readiness|packing|briefing)/i.test(t)) return "prep";
  if (n.priority === "reminder" || /(habit|routine|chore|reminder|catchup|water|log)/i.test(t)) return "routine";
  if (c === "automation" || /(autopilot|proposal|suggest|review)/i.test(t)) return "action";
  if (c === "insights" || /(insight|pattern|recommend|idea)/i.test(t)) return "optional";
  return "info";
}
/** Where it came from, in words (the category, then the part of the type before the dot). */
export function sourceOf(n = {}) {
  const base = SOURCE[n.category] || (n.category ? n.category[0].toUpperCase() + n.category.slice(1) : "Ash HQ");
  const part = String(n.type || "").split(".")[0];
  return part && part !== n.category && !["hq", "data"].includes(part) ? `${base} · ${part}` : base;
}
/** Items grouped by class in a fixed order; within a class, repeats of the same type on the same day fold into one with a count. */
export function groupByClass(items = []) {
  const by = {};
  for (const i of items) {
    const cls = i.cls || classOf(i);
    const g = (by[cls] ||= { cls, label: NOTIFY_CLASSES[cls].label, items: [] });
    const day = String(i.createdAt || "").slice(0, 10);
    const same = i.type && g.items.find((x) => x.type === i.type && String(x.createdAt || "").slice(0, 10) === day);
    if (same) { same.more = (same.more || 0) + 1; same.folded = [...(same.folded || []), i.id]; } else g.items.push({ ...i });
  }
  return Object.values(by).sort((a, b) => NOTIFY_CLASSES[a.cls].order - NOTIFY_CLASSES[b.cls].order);
}
