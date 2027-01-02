/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Knowledge, the second brain (pure; tested in
   test/s10knowledge.test.js). Notes connect three ways: [[wiki links]] in
   their text, the notes you chose as related, and shared tags or topics.
   Backlinks are worked out, never stored, so they can't drift. The graph is
   a deterministic force layout (same notes, same picture). Practice quizzes
   are built from your own cards (no AI): the right answer and three others
   from the same topic. Progress by subject adds up what you recorded:
   study minutes, cards you know, steps done; nothing is graded.
   ────────────────────────────────────────────────────────────────────────── */

export const KIND_LABEL = { note: "Note", takeaway: "Takeaway", question: "Question", resource: "Resource", idea: "Idea", insight: "Insight", concept: "Concept", vocabulary: "Word", belief: "Belief", article: "Article", book: "Book", course: "Course", podcast: "Podcast", video: "Video", link: "Link", research: "Research", card: "Flashcard" };
export const KIND_ICO = { note: "file", takeaway: "bulb", question: "question", resource: "link", idea: "sparkles", insight: "bulb", concept: "brain", vocabulary: "quote", belief: "compass", article: "file", book: "book", course: "graduation", podcast: "mic", video: "film", link: "link", research: "flask", card: "layers" };

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
/** [[Title]] and [[Title|shown text]] in a text → the titles. */
export function wikiLinks(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/\[\[([^\]|]{1,200})(?:\|[^\]]{0,200})?\]\]/g)) out.push(m[1].trim());
  return [...new Set(out)];
}

/** Links out of a note: wiki links resolved by title, plus chosen related notes. → Set of note ids */
export function linksOut(note, byTitle) {
  const ids = new Set(note.related || []);
  for (const t of wikiLinks(`${note.body || ""}\n${note.summary || ""}`)) { const n = byTitle.get(norm(t)); if (n && n.id !== note.id) ids.add(n.id); }
  ids.delete(note.id);
  return ids;
}
export const titleIndex = (notes) => new Map(notes.map((n) => [norm(n.title), n]));

/** Backlinks: notes that link to this one (by wiki link or as related). → [note] */
export function backlinks(note, notes) {
  const byTitle = titleIndex(notes);
  return notes.filter((n) => n.id !== note.id && linksOut(n, byTitle).has(note.id));
}
/** Titles in a note's text that don't match any note yet (so you can create them). */
export function unresolved(note, notes) {
  const byTitle = titleIndex(notes);
  return wikiLinks(`${note.body || ""}\n${note.summary || ""}`).filter((t) => !byTitle.has(norm(t)));
}

/** Notes, filtered: words in title/summary/body/tags/source, kind, tag, topic, collection. */
export function searchNotes(notes, { q = "", kind = "", tag = "", topic = "", collection = "" } = {}) {
  const words = norm(q).split(" ").filter(Boolean);
  return notes.filter((n) => !n.archived && (!kind || n.kind === kind) && (!tag || (n.tags || []).includes(tag)) && (!topic || n.topicId === topic) && (!collection || n.collection === collection)
    && words.every((w) => norm(`${n.title} ${n.summary || ""} ${n.body || ""} ${(n.tags || []).join(" ")} ${n.cite || ""} ${n.author || ""}`).includes(w)));
}

/** Collections and tags with counts, for the Knowledge home. */
export function groupsOf(notes) {
  const coll = new Map(), tags = new Map();
  for (const n of notes) {
    if (n.archived) continue;
    if (n.collection) coll.set(n.collection, (coll.get(n.collection) || 0) + 1);
    for (const t of n.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
  }
  const sort = (m) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, n }));
  return { collections: sort(coll), tags: sort(tags) };
}

/**
 * The knowledge graph: nodes (notes, and topics as hubs) and edges (links, related, same topic). Deterministic
 * layout: topics on a circle, notes placed near their topic, then a fixed number of relaxation steps.
 * → { nodes: [{ id, label, kind, x, y, r, topic }], edges: [{ a, b, kind }] }
 */
export function graph(notes, topics = [], { w = 900, h = 600, steps = 200, focus = null } = {}) {
  const live = notes.filter((n) => !n.archived);
  const byTitle = titleIndex(live);
  const tops = topics.filter((t) => live.some((n) => n.topicId === t.id));
  const nodes = [], idx = new Map();
  const cx = w / 2, cy = h / 2;
  tops.forEach((t, i) => { const a = (i / Math.max(1, tops.length)) * Math.PI * 2 - Math.PI / 2; const node = { id: `t:${t.id}`, label: t.name, kind: "topic", x: cx + Math.cos(a) * w * 0.28, y: cy + Math.sin(a) * h * 0.28, r: 14, fixed: false }; idx.set(node.id, nodes.length); nodes.push(node); });
  // a pseudo-random but fixed start position from the id
  const seed = (s) => { let h2 = 2166136261; for (const c of String(s)) h2 = Math.imul(h2 ^ c.charCodeAt(0), 16777619) >>> 0; return h2 / 4294967296; };
  for (const n of live) {
    const hub = n.topicId && idx.has(`t:${n.topicId}`) ? nodes[idx.get(`t:${n.topicId}`)] : { x: cx, y: cy };
    const a = seed(n.id) * Math.PI * 2, d = 40 + seed(`${n.id}d`) * 70;
    idx.set(n.id, nodes.length);
    nodes.push({ id: n.id, label: n.title, kind: n.kind || "note", x: hub.x + Math.cos(a) * d, y: hub.y + Math.sin(a) * d, r: 7, topic: n.topicId || null });
  }
  const edges = [], seen = new Set();
  const add = (a, b, kind) => { const k = [a, b].sort().join("|"); if (a === b || seen.has(k) || !idx.has(a) || !idx.has(b)) return; seen.add(k); edges.push({ a, b, kind }); };
  for (const n of live) {
    for (const id of linksOut(n, byTitle)) add(n.id, id, "link");
    if (n.topicId) add(n.id, `t:${n.topicId}`, "topic");
  }
  // degree makes well-connected notes a little bigger
  const deg = new Map();
  for (const e of edges) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }
  for (const nd of nodes) if (nd.kind !== "topic") nd.r = Math.min(14, 6 + (deg.get(nd.id) || 0) * 1.2);
  // Fruchterman–Reingold: every pair repels (k²/d), edges attract (d²/k), and a gravity scaled to the node count keeps
  // unlinked notes on the canvas instead of pinned to its edge. Deterministic: fixed start positions, no randomness.
  const n = Math.max(1, nodes.length), pad = 28;
  const k = Math.sqrt(((w - 2 * pad) * (h - 2 * pad)) / n) * 0.62;
  const R = Math.min(w, h) * 0.38, grav = (0.3 * n * k * k) / (R * R); // a linear pull that balances the repulsion at about radius R
  let temp = Math.min(w, h) / 8;
  const cool = temp / (steps + 1);
  for (let s = 0; s < steps; s++) {
    const f = nodes.map(() => [0, 0]);
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      let dx = a.x - b.x, dy = a.y - b.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 0.5) { dx = 0.5 + (i % 3) * 0.2; dy = 0.5 - (j % 3) * 0.2; d = Math.sqrt(dx * dx + dy * dy); }
      const rep = (k * k) / d / d; // unit vector × k²/d
      f[i][0] += dx * rep; f[i][1] += dy * rep; f[j][0] -= dx * rep; f[j][1] -= dy * rep;
    }
    for (const e of edges) {
      const i = idx.get(e.a), j = idx.get(e.b), a = nodes[i], b = nodes[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const att = (d / k) * (e.kind === "topic" ? 1.2 : 1); // unit vector × d²/k
      f[i][0] += dx * att; f[i][1] += dy * att; f[j][0] -= dx * att; f[j][1] -= dy * att;
    }
    nodes.forEach((nd, i) => {
      f[i][0] += (cx - nd.x) * grav; f[i][1] += (cy - nd.y) * grav * (w / h); // a little stronger vertically: the canvas is wider than tall
      const mv = Math.sqrt(f[i][0] ** 2 + f[i][1] ** 2) || 1, step = Math.min(mv, temp);
      nd.x = Math.min(w - pad, Math.max(pad, nd.x + (f[i][0] / mv) * step));
      nd.y = Math.min(h - pad, Math.max(pad, nd.y + (f[i][1] / mv) * step));
    });
    temp = Math.max(0.5, temp - cool);
  }
  for (const nd of nodes) { nd.x = Math.round(nd.x); nd.y = Math.round(nd.y); }
  if (focus) { const near = new Set([focus, ...edges.filter((e) => e.a === focus || e.b === focus).flatMap((e) => [e.a, e.b])]); for (const nd of nodes) nd.dim = !near.has(nd.id); }
  return { nodes, edges };
}

/**
 * A practice quiz from your cards (notes with review on, or kind "card"): for each question, the right answer (its
 * text) and up to three others from the same topic (then anywhere). Deterministic for a given seed.
 * → [{ id, q, options: [text], answer: index }]
 */
export function quiz(notes, { topic = null, n = 8, seed = 1 } = {}) {
  const cards = notes.filter((x) => !x.archived && (x.review || x.kind === "card" || x.kind === "vocabulary" || x.kind === "concept") && x.body && x.body.trim());
  const pool = topic ? cards.filter((c) => c.topicId === topic) : cards;
  let s = seed >>> 0 || 1;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const shuffle = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  const ans = (c) => String(c.body).trim().split("\n")[0].slice(0, 160);
  const out = [];
  for (const c of shuffle(pool).slice(0, n)) {
    const same = shuffle(cards.filter((x) => x.id !== c.id && x.topicId === c.topicId && ans(x) !== ans(c)));
    const other = shuffle(cards.filter((x) => x.id !== c.id && x.topicId !== c.topicId && ans(x) !== ans(c)));
    const wrong = [...new Set([...same, ...other].map(ans))].slice(0, 3);
    if (!wrong.length) continue; // a question needs at least one other answer to choose from
    const options = shuffle([ans(c), ...wrong]);
    out.push({ id: c.id, q: c.title, options, answer: options.indexOf(ans(c)) });
  }
  return out;
}

/** Progress by subject, from what you recorded. → [{ topic, minutes, sessions, cards, known, steps, stepsDone, last }] */
export function progressBySubject(topics, notes, studies, today) {
  return topics.filter((t) => !t.archived).map((t) => {
    const ss = studies.filter((x) => x.topicId === t.id && x.date <= today);
    const cards = notes.filter((n) => n.topicId === t.id && (n.review || n.kind === "card"));
    const known = cards.filter((n) => (n.reps || 0) >= 2 && (n.interval || 0) >= 7).length;
    return { topic: t, minutes: ss.reduce((a, x) => a + (x.minutes || 0), 0), sessions: ss.length, cards: cards.length, known, steps: (t.steps || []).length, stepsDone: (t.steps || []).filter((x) => x.done).length, last: ss.map((x) => x.date).sort().at(-1) || null, notes: notes.filter((n) => n.topicId === t.id).length };
  }).sort((a, b) => String(b.last || "").localeCompare(String(a.last || "")) || a.topic.name.localeCompare(b.topic.name));
}

/** Minutes studied per week for the last n weeks (a skill timeline). → [{ week, minutes }] oldest first */
export function studyWeeks(studies, today, n = 12, topicId = null) {
  const monday = (k) => { const d = new Date(`${k}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const start = monday(today);
  const weeks = Array.from({ length: n }, (_, i) => { const d = new Date(`${start}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - (n - 1 - i) * 7); return d.toISOString().slice(0, 10); });
  const by = new Map(weeks.map((w) => [w, 0]));
  for (const s of studies) if ((!topicId || s.topicId === topicId) && s.date <= today) { const w = monday(s.date); if (by.has(w)) by.set(w, by.get(w) + (s.minutes || 0)); }
  return weeks.map((w) => ({ week: w, minutes: by.get(w) }));
}

/** What to revisit: topics whose revisit date has come, and cards due for review. */
export function revisit(topics, notes, today) {
  return { topics: topics.filter((t) => t.revisitOn && t.revisitOn <= today && t.status !== "done"), cards: notes.filter((n) => n.review && n.due && n.due <= today).length };
}
