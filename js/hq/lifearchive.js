/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the life archive (pure, tested in test/s10archive.test.js).
   One timeline from what's already recorded: experiences you lived (done,
   memories), trips you finished, moments with people you marked as a
   highlight, and goals you completed. Revisit by year, person, place or
   theme. A bucket list of what you'd still like to do. Places are only the
   words you typed; nothing is located or tracked. Journals and health
   records are never part of it.
   ────────────────────────────────────────────────────────────────────────── */
export const THEME = { adventure: "Adventure", restaurant: "Restaurant", concert: "Concert", event: "Event", celebration: "Celebration", achievement: "Achievement", friendship: "Friendship", travel: "Travel", milestone: "Milestone", first: "A first", other: "Other" };

/** Every entry: { id, kind, date, end, title, theme, people: [ids], place, tags, favorite, highlight, href, rec } newest first. */
export function archiveEntries({ experiences = [], trips = [], interactions = [], goals = [] } = {}, today = "9999-12-31") {
  const out = [];
  for (const e of experiences) {
    if (e.archived || !(e.status === "done" || e.kind === "memory") || !e.date || e.date > today) continue;
    out.push({ id: e.id, kind: "experience", date: e.date, end: e.endDate || null, title: e.title, theme: e.category || (e.kind === "memory" ? "other" : e.kind === "date" ? "friendship" : e.kind === "place" ? "travel" : "adventure"), people: e.people || [], place: e.place || "", tags: e.tags || [], favorite: !!e.favorite, highlight: !!e.highlight, rec: e });
  }
  for (const t of trips) {
    if (t.archived || t.status === "cancelled" || !t.start || (t.end || t.start) > today) continue;
    out.push({ id: t.id, kind: "trip", date: t.start, end: t.end || null, title: t.name, theme: "travel", people: (t.with || []).filter((x) => x !== "me"), place: t.destination || (t.destinations || []).map((d) => d.name).join(", "), tags: t.tags || [], favorite: t.wouldReturn === "yes", highlight: (t.highlights || []).some((h) => (h.rating || 0) >= 5), href: `#/trip?id=${encodeURIComponent(t.id)}&tab=memories`, rec: t });
  }
  for (const i of interactions) {
    if (i.archived || !i.highlight || i.private || !i.date || i.date > today) continue;
    out.push({ id: i.id, kind: "moment", date: i.date, end: null, title: i.title || "Time together", theme: "friendship", people: i.people || [], place: i.place || "", tags: [], favorite: false, highlight: true, rec: i });
  }
  for (const g of goals) {
    const done = g.completedOn || (g.status === "completed" ? (g.updatedAt || "").slice(0, 10) : null);
    if (g.archived || !done || done > today) continue;
    out.push({ id: g.id, kind: "goal", date: done, end: null, title: `Reached: ${g.title}`, theme: "achievement", people: [], place: "", tags: g.tags || [], favorite: false, highlight: false, href: "#/goals", rec: g });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}
/** Narrow by year, person, place words, theme or tag. */
export function filterArchive(entries, { year = "", person = "", place = "", theme = "", tag = "" } = {}) {
  const p = place.toLowerCase().trim();
  return entries.filter((e) => (!year || e.date.startsWith(year)) && (!person || e.people.includes(person)) && (!p || e.place.toLowerCase().includes(p)) && (!theme || e.theme === theme) && (!tag || e.tags.includes(tag)));
}
/** Years with something in them, newest first: [{ year, n, highlights }]. */
export function archiveYears(entries) {
  const by = new Map();
  for (const e of entries) { const y = e.date.slice(0, 4); const x = by.get(y) || { year: y, n: 0, highlights: 0 }; x.n += 1; if (e.highlight || e.favorite) x.highlights += 1; by.set(y, x); }
  return [...by.values()].sort((a, b) => b.year.localeCompare(a.year));
}
/** A year's highlights: flagged ones first; if none are flagged, nothing is picked for you. */
export const yearHighlights = (entries, year) => entries.filter((e) => e.date.startsWith(year) && (e.highlight || e.favorite));
/** Who appears most in a set of entries (counts only, never a ranking of people): [{ id, n }]. */
export function peopleIn(entries) {
  const by = new Map();
  for (const e of entries) for (const p of e.people) by.set(p, (by.get(p) || 0) + 1);
  return [...by.entries()].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n);
}
/** The bucket list: what you'd still like to do (someday or planned), planned ones with a date first. */
export function bucketList(experiences = []) {
  return experiences.filter((e) => !e.archived && e.status !== "done" && (e.kind === "bucket" || e.kind === "idea" || e.status === "someday" || e.status === "planned"))
    .sort((a, b) => (a.status === "planned" ? 0 : 1) - (b.status === "planned" ? 0 : 1) || String(a.date || "9999").localeCompare(String(b.date || "9999")) || a.title.localeCompare(b.title));
}
