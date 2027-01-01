/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the decision matrix and collected lessons (pure, tested in
   test/s10decide.test.js).
   - matrix: each option's weighted average of YOUR 1–5 scores, with the
     measurable (objective) and felt (subjective) criteria also shown apart.
     A missing score isn't zero: it's left out and counted as missing.
   - sensitivity: for each criterion, would the leader change without it?
     It shows how much the result leans on one thing; it never recommends.
   - lessonsAcross: lessons you wrote down anywhere (decisions, goals,
     trips, principles), in one list with where each came from.
   ────────────────────────────────────────────────────────────────────────── */
const avg = (pairs) => { const w = pairs.reduce((a, p) => a + p.w, 0); return w ? pairs.reduce((a, p) => a + p.w * p.s, 0) / w : null; };
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

/** → { options: [{ option, total, objective, subjective, missing, scored }], criteria, leader, tie } sorted by total. */
export function matrix(d, { drop = null } = {}) {
  const crits = (d.criteria || []).filter((c) => c.name && c.name !== drop);
  const scoreOf = (o, c) => (d.scores || []).find((s) => s.option === o && s.criterion === c)?.score ?? null;
  const options = (d.options || []).map((o) => {
    const pairs = crits.map((c) => ({ c, w: c.weight || 1, s: scoreOf(o, c.name) })).filter((p) => p.s != null);
    return { option: o, total: r2(avg(pairs)), objective: r2(avg(pairs.filter((p) => p.c.kind === "objective"))), subjective: r2(avg(pairs.filter((p) => p.c.kind !== "objective"))), scored: pairs.length, missing: crits.length - pairs.length };
  }).sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  const top = options.filter((o) => o.total != null);
  const tie = top.length > 1 && top[0].total === top[1].total;
  return { options, criteria: crits, leader: top.length && !tie ? top[0].option : null, tie };
}
/** For each criterion: the leader without it, and whether that's different. */
export function sensitivity(d) {
  const base = matrix(d).leader;
  return (d.criteria || []).map((c) => { const m = matrix(d, { drop: c.name }); return { criterion: c.name, leader: m.leader, changes: !!base && m.leader !== base }; });
}
/** Lessons from decisions, goals, trips and principles: [{ text, from, kind, id, date }] newest first. */
export function lessonsAcross({ decisions = [], goals = [], trips = [], principles = [] } = {}) {
  const out = [];
  for (const d of decisions) if (!d.archived && d.lessons?.trim()) out.push({ text: d.lessons, from: `Decision: ${d.title}`, kind: "decision", id: d.id, date: d.reviewOn || d.date || "" });
  for (const g of goals) if (!g.archived && (g.lessons || "").trim()) out.push({ text: g.lessons, from: `Goal: ${g.title}`, kind: "goal", id: g.id, date: g.completedOn || (g.updatedAt || "").slice(0, 10) });
  for (const t of trips) if (!t.archived && (t.lessons || "").trim()) out.push({ text: t.lessons, from: `Trip: ${t.name}`, kind: "trip", id: t.id, date: t.end || t.start || "" });
  for (const p of principles) if (!p.archived && p.kind === "lesson") out.push({ text: p.text + (p.why ? ` — ${p.why}` : ""), from: p.from || "Your own", kind: "principle", id: p.id, date: p.date || (p.createdAt || "").slice(0, 10) });
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
/** Moods you wrote in journal entries, by day (your words, never scored or coloured as good or bad). */
export function moodTimeline(journals = [], from, to) {
  return journals.filter((j) => !j.archived && !j.draft && j.mood && j.date >= from && j.date <= to).map((j) => ({ date: j.date, mood: j.mood })).sort((a, b) => a.date.localeCompare(b.date));
}
