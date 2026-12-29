/* ──────────────────────────────────────────────────────────────────────────
   Mind arithmetic: journaling (never scored), mindfulness minutes, spaced
   review of what you've learned, decisions waiting for review.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, daysBetween } from "./recur.js";

export const journalOn = (journals, k) => (journals || []).filter((j) => !j.archived && j.date === k);
/** Days with at least one entry in the last n days — a count, not a grade. */
export function journalDays(journals, today, n = 30) {
  const from = addDays(today, -(n - 1));
  return new Set((journals || []).filter((j) => !j.archived && !j.draft && j.date >= from && j.date <= today).map((j) => j.date)).size;
}
/**
 * A little Markdown, safely: the text is escaped first, then # headings,
 * **bold**, *italic*, `code`, > quotes and - / 1. lists become HTML. No links,
 * images or raw HTML, so nothing in an entry can load or run anything.
 */
export function miniMarkdown(text) {
  const escp = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const inline = (v) => escp(v).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  const out = [];
  let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of String(text || "").split("\n")) {
    const h = /^(#{1,3})\s+(.*)$/.exec(line), ul = /^\s*[-*]\s+(.*)$/.exec(line), ol = /^\s*\d+[.)]\s+(.*)$/.exec(line), q = /^>\s?(.*)$/.exec(line);
    if (ul || ol) { const t = ul ? "ul" : "ol"; if (list !== t) { close(); out.push(`<${t}>`); list = t; } out.push(`<li>${inline((ul || ol)[1])}</li>`); continue; }
    close();
    if (h) out.push(`<h${h[1].length + 2}>${inline(h[2])}</h${h[1].length + 2}>`);
    else if (q) out.push(`<blockquote>${inline(q[1])}</blockquote>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  close();
  return out.join("");
}

/** Every tag used in the journal, most used first: [[tag, count]]. */
export function journalTags(journals) {
  const n = {};
  for (const j of journals || []) for (const t of j.tags || []) n[t] = (n[t] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function searchJournal(journals, q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return journals;
  return journals.filter((j) => {
    const hay = `${j.title || ""} ${j.body || ""} ${(j.answers || []).map((a) => `${a.prompt} ${a.answer || ""}`).join(" ")} ${(j.tags || []).join(" ")} ${j.mood || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Mindfulness minutes and sessions between a and b. */
export function mindfulTotals(sessions, a, b) {
  const in_ = (sessions || []).filter((s) => !s.archived && s.date >= a && s.date <= b);
  return { minutes: in_.reduce((n, s) => n + (s.minutes || 0), 0), n: in_.length, days: new Set(in_.map((s) => s.date)).size };
}

/* ── spaced review (a light SM-2) ──────────────────────────────────────── */

export const dueForReview = (notes, today) => (notes || []).filter((n) => !n.archived && n.review && (!n.due || n.due <= today)).sort((a, b) => (a.due || "").localeCompare(b.due || ""));

/**
 * After a review: grade "again" (forgot), "hard", "good" or "easy" → the
 * note's next interval, ease and due date. Starts at 1 day, then 3, then
 * grows by the ease (2.5 to begin).
 */
export function reviewed(note, grade, today) {
  let ease = note.ease || 2.5, reps = note.reps || 0, interval = note.interval || 0;
  if (grade === "again") { reps = 0; interval = 1; ease = Math.max(1.3, ease - 0.2); }
  else {
    reps += 1;
    if (reps === 1) interval = grade === "easy" ? 3 : 1;
    else if (reps === 2) interval = grade === "easy" ? 6 : 3;
    else interval = Math.round(interval * (grade === "hard" ? 1.2 : grade === "easy" ? ease * 1.3 : ease));
    ease = Math.min(3, Math.max(1.3, ease + (grade === "easy" ? 0.15 : grade === "hard" ? -0.15 : 0)));
  }
  interval = Math.max(1, Math.min(3650, interval));
  return { ...note, ease: Math.round(ease * 100) / 100, reps, interval, due: addDays(today, interval) };
}

/** Decisions whose review date has come. */
export const decisionsToReview = (decisions, today) => (decisions || []).filter((d) => !d.archived && d.status === "open" && d.reviewOn && d.reviewOn <= today);

export { daysBetween };
