/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Knowledge pages. #/knowledge (search, collections, kinds,
   recent notes, progress by subject, what to revisit), #/note?id= (one note:
   source, summary, text with [[links]], related notes, backlinks, history),
   #/kgraph (the interactive graph), and the practice quiz and study-session
   editors used from here and from Study & review (#/learning).
   Sourced knowledge and AI drafts are kept apart (aiDraft is labelled).
   Logic lives in knowledge.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, relDays, shortDate, dur } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hue, tiles, toggle } from "./ix.js";
import { KIND_LABEL, KIND_ICO, searchNotes, groupsOf, backlinks, unresolved, linksOut, titleIndex, graph, quiz, progressBySubject, studyWeeks, revisit } from "./knowledge.js";
import { dueForReview } from "./mind.js";

const noteHref = (n) => `#/note?id=${encodeURIComponent(n.id)}`;
/** Text with [[links]] turned into links to notes (or "create" links), everything else escaped, line breaks kept. */
function linked(text, notes) {
  const byTitle = titleIndex(notes);
  return esc(text || "").replace(/\[\[([^\]|]{1,200})(?:\|([^\]]{0,200}))?\]\]/g, (_, t, shown) => {
    const n = byTitle.get(t.trim().toLowerCase().replace(/\s+/g, " "));
    return n ? `<a class="kn-wl" href="${noteHref(n)}">${shown || t}</a>` : `<button type="button" class="kn-wl is-new" data-act="kn-create" data-title="${t}" title="Create this note">${shown || t}</button>`;
  }).replace(/\n/g, "<br>");
}

function noteCard(n, st) {
  const topic = n.topicId ? byId(st, "topic", n.topicId) : null;
  return `<a class="kn-card k-${esc(n.kind || "note")}" href="${noteHref(n)}" data-flip="kn:${esc(n.id)}" style="--h:${hue(topic?.id || n.kind || "note")}">
    <span class="kn-ck">${icon(KIND_ICO[n.kind] || "file")}${esc(KIND_LABEL[n.kind] || "Note")}${n.review ? ` · ${icon("layers")}card` : ""}${n.aiDraft ? " · AI draft" : ""}</span>
    <b>${esc(n.title)}</b>${n.summary || n.body ? `<p>${esc(String(n.summary || n.body).replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, "$1").slice(0, 150))}</p>` : ""}
    <small>${esc([topic?.name, n.collection, (n.tags || []).slice(0, 3).map((t) => `#${t}`).join(" ")].filter(Boolean).join(" · "))}</small>
  </a>`;
}

/* ══ #/knowledge ════════════════════════════════════════════════════════ */
R.pages.knowledge = {
  title: "Knowledge",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const notes = list(st, "note"), topics = list(st, "topic"), studies = list(st, "study");
    const p = ctx.params || {};
    const shown = searchNotes(notes, { q: p.q || "", kind: p.kind || "", tag: p.tag || "", topic: p.topic || "", collection: p.col || "" }).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    const g = groupsOf(notes), due = dueForReview(notes, k), rv = revisit(topics, notes, k);
    const prog = progressBySubject(topics, notes, studies, k).slice(0, 6);
    const kinds = [...new Set(notes.filter((n) => !n.archived).map((n) => n.kind || "note"))];
    const chip = (key, val, label) => `<button type="button" class="srcchip${(p[key] || "") === val ? " on" : ""}" aria-pressed="${(p[key] || "") === val}" data-act="kn-f" data-k="${key}" data-v="${esc(val)}">${esc(label)}</button>`;
    return `${header(ctx, { title: "Knowledge", sub: "Notes, sources, ideas and what you're learning, connected. Links between notes work out their own backlinks.", actions: `<button type="button" class="btn" data-act="kn-study">${icon("clock")}<span>Log study</span></button><button type="button" class="btn primary" data-act="kn-new">${icon("plus")}<span>New note</span></button>` })}
      <section class="kn-hero">
        <form class="kn-capture" data-form="kn-capture"><span class="kx-sv wide">${icon("sparkles")}<input name="title" maxlength="300" placeholder="Capture an idea, a quote, a question… (Enter saves it)" aria-label="Capture a note"></span></form>
        <div class="kn-stats">
          <a href="#/learning"><b>${due.length}</b><span>${due.length === 1 ? "card" : "cards"} to review</span></a>
          <a href="#/kgraph"><b>${notes.filter((n) => !n.archived).length}</b><span>notes</span></a>
          <a href="#/learning"><b>${topics.filter((t) => t.status === "active").length}</b><span>active subjects</span></a>
          <button type="button" data-act="kn-quiz"><b>${icon("play")}</b><span>Practice quiz</span></button>
        </div>
      </section>
      <div class="kn-filters"><form class="kn-search" data-form="kn-search" role="search"><span class="kx-sv">${icon("search")}<input name="q" type="search" value="${esc(p.q || "")}" placeholder="Search notes" aria-label="Search notes"></span></form>
        <div class="prs-chips" role="group" aria-label="Kind">${chip("kind", "", "All")}${kinds.map((x) => chip("kind", x, KIND_LABEL[x] || x)).join("")}</div></div>
      <div class="kn-cols">
        <div>${shown.length ? `<div class="kn-grid" data-flip-list>${shown.slice(0, 60).map((n) => noteCard(n, st)).join("")}</div>${shown.length > 60 ? `<p class="hint small">Showing 60 of ${shown.length}. Search to narrow it down.</p>` : ""}`
          : section("", empty({ ico: "brain", title: notes.length ? "Nothing matches" : "Your second brain starts here", text: notes.length ? "Try another word or clear the filters." : "Capture ideas, sources, concepts and questions. Link notes with [[double brackets]] and they connect themselves.", action: `<button type="button" class="btn primary" data-act="kn-new">New note</button>` }))}</div>
        <div role="complementary" class="kn-side">
          ${rv.topics.length || due.length ? section("Revisit", `<ul class="prs-list">${due.length ? `<li><a href="#/learning">${icon("layers")}<span><b>${plural(due.length, "card")} ready for review</b><small>a few minutes</small></span></a></li>` : ""}${rv.topics.map((t) => `<li><button type="button" class="prs-ixr" data-act="learn-topic" data-t="${esc(t.id)}">${icon("repeat")}<span><b>${esc(t.name)}</b><small>you wanted to revisit ${esc(relDays(t.revisitOn, k))}</small></span></button></li>`).join("")}</ul>`, { ico: "repeat" }) : ""}
          ${prog.length ? section("Progress by subject", `<ul class="kn-prog">${prog.map((x) => `<li style="--h:${hue(x.topic.id)}"><b>${esc(x.topic.name)}</b><span>${[x.minutes ? dur(x.minutes) : "", x.cards ? `${x.known}/${x.cards} cards known` : "", x.steps ? `${x.stepsDone}/${x.steps} steps` : "", x.notes ? plural(x.notes, "note") : ""].filter(Boolean).join(" · ") || "just started"}</span>${x.steps ? `<i class="kn-bar"><i style="--w:${Math.round((x.stepsDone / x.steps) * 100)}%" data-fill></i></i>` : ""}</li>`).join("")}</ul><p class="hint small">From what you recorded. Nothing is graded.</p>`, { ico: "graduation" }) : ""}
          ${g.collections.length ? section("Collections", `<div class="prs-chips">${g.collections.map((c) => chip("col", c.name, `${c.name} · ${c.n}`)).join("")}</div>`, { ico: "folder" }) : ""}
          ${g.tags.length ? section("Tags", `<div class="prs-chips">${g.tags.slice(0, 24).map((t) => chip("tag", t.name, `#${t.name}`)).join("")}</div>`, { ico: "tag" }) : ""}
        </div>
      </div>`;
  },
};
R.forms["kn-search"] = (f) => { const p = { ...(H.ctx().params || {}) }; const q = f.elements.q.value.trim(); if (q) p.q = q; else delete p.q; H.setRouteParams(p); return false; };
R.acts["kn-f"] = (el) => { const p = { ...(H.ctx().params || {}) }; if (el.dataset.v && p[el.dataset.k] !== el.dataset.v) p[el.dataset.k] = el.dataset.v; else delete p[el.dataset.k]; H.setRouteParams(p); return false; };
R.forms["kn-capture"] = (f) => { const title = f.elements.title.value.trim(); if (!title) return false; const rec = saveRecord("note", { title, kind: /\?\s*$/.test(title) ? "question" : "idea" }); if (rec) { f.elements.title.value = ""; H.toast("Captured", { label: "Open", run: () => { location.hash = noteHref(rec); } }); } return false; };
R.acts["kn-new"] = () => { H.openPanel({ kind: "kn-edit", rec: { kind: "note", title: "" } }); return false; };
R.acts["kn-create"] = (el) => { const rec = saveRecord("note", { title: el.dataset.title, kind: "note" }); if (rec) location.hash = noteHref(rec); return false; };

/* ══ #/note?id= ═════════════════════════════════════════════════════════ */
R.pages.note = {
  title: "Note",
  render: (ctx) => {
    const st = ctx.state, notes = list(st, "note");
    const n = byId(st, "note", ctx.params?.id || "");
    if (!n) return `${header(ctx, { title: "Note" })}${section("", empty({ ico: "file", title: "Not found", text: "This note may have been removed.", action: `<a class="btn" href="#/knowledge">Back to Knowledge</a>` }))}`;
    const topic = n.topicId ? byId(st, "topic", n.topicId) : null;
    const out = [...linksOut(n, titleIndex(notes))].map((id) => byId(st, "note", id)).filter(Boolean);
    const back = backlinks(n, notes), missing = unresolved(n, notes);
    const hist = (n.hist || []).slice(-8).reverse();
    return `${header(ctx, { title: "", eyebrow: "Note" })}
      <article class="kn-note" style="--h:${hue(topic?.id || n.kind || "note")}">
        <header class="kn-nh"><span class="kn-ck">${icon(KIND_ICO[n.kind] || "file")}${esc(KIND_LABEL[n.kind] || "Note")}${topic ? ` · <a href="#/learning?t=${encodeURIComponent(topic.id)}">${esc(topic.name)}</a>` : ""}${n.collection ? ` · ${esc(n.collection)}` : ""}</span>
          <h1>${esc(n.title)}</h1>
          ${n.author || n.cite || n.url ? `<p class="kn-src">${icon("quote")}<span>${esc([n.author, n.cite].filter(Boolean).join(", "))}${n.url ? ` <a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${icon("external")}link</a>` : ""}</span></p>` : ""}
          <div class="prs-acts"><button type="button" class="btn sm primary" data-act="kn-edit" data-id="${esc(n.id)}">${icon("edit")}<span>Edit</span></button><button type="button" class="btn sm ghost" data-act="kn-card" data-id="${esc(n.id)}" aria-pressed="${!!n.review}">${icon("layers")}<span>${n.review ? "In review" : "Make it a flashcard"}</span></button></div>
        </header>
        ${n.aiDraft ? `<p class="kn-ai">${icon("spark")} Drafted with Ask Ash: a suggestion, not a source. Check it before relying on it.</p>` : ""}
        ${n.summary ? `<section class="kn-sum"><h2>Summary</h2><p>${linked(n.summary, notes)}</p></section>` : ""}
        ${n.kind === "belief" && n.stance ? `<section class="kn-sum"><h2>Where you stand</h2><p>${linked(n.stance, notes)}</p></section>` : ""}
        ${n.body ? `<section class="kn-body">${linked(n.body, notes)}</section>` : `<p class="hint">No text yet.</p>`}
        ${(n.tags || []).length ? `<div class="prs-chipl kn-tags">${n.tags.map((t) => `<a class="srcchip" href="#/knowledge?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join("")}</div>` : ""}
      </article>
      <div class="prs-2">
        ${section("Links to", out.length || missing.length ? `<ul class="prs-list">${out.map((x) => `<li><a href="${noteHref(x)}">${icon(KIND_ICO[x.kind] || "file")}<span><b>${esc(x.title)}</b><small>${esc(KIND_LABEL[x.kind] || "Note")}</small></span></a></li>`).join("")}${missing.map((t) => `<li><button type="button" class="prs-ixr" data-act="kn-create" data-title="${esc(t)}">${icon("plus")}<span><b>${esc(t)}</b><small>Not a note yet: create it</small></span></button></li>`).join("")}</ul>` : `<p class="hint small">Link notes with [[Title]] in the text, or choose related notes when editing.</p>`, { ico: "link" })}
        ${section("Linked from", back.length ? `<ul class="prs-list">${back.map((x) => `<li><a href="${noteHref(x)}">${icon(KIND_ICO[x.kind] || "file")}<span><b>${esc(x.title)}</b><small>${esc(KIND_LABEL[x.kind] || "Note")}</small></span></a></li>`).join("")}</ul>` : `<p class="hint small">No other note links here yet.</p>`, { ico: "network" })}
        ${hist.length ? section("History", `<ul class="kn-hist">${hist.map((h) => `<li><span>${esc(String(h.at || "").slice(0, 10))}</span>${esc((h.f || []).join(", ") || "saved")}${h.by && h.by !== "you" ? ` · ${esc(h.by)}` : ""}</li>`).join("")}</ul><p class="hint small">What changed and when. For beliefs, your earlier stances are kept here as you revise them.</p>`, { ico: "history" }) : ""}
      </div>`;
  },
};
R.acts["kn-card"] = (el) => { const n = byId(H.state(), "note", el.dataset.id); if (n) { saveRecord("note", { ...n, review: !n.review, due: !n.review ? H.ctx().today : n.due }, { silent: true }); H.toast(n.review ? "Taken out of review" : "Added to your review cards"); H.render(); } return false; };
R.acts["kn-edit"] = (el) => { const n = byId(H.state(), "note", el.dataset.id); if (n) H.openPanel({ kind: "kn-edit", rec: structuredClone(n) }); return false; };
R.panels["kn-edit"] = (ctx, d) => {
  const n = d.rec, st = ctx.state;
  const topics = list(st, "topic"), others = list(st, "note").filter((x) => x.id !== n.id && !x.archived).sort((a, b) => a.title.localeCompare(b.title)).slice(0, 300);
  const kinds = ["note", "idea", "insight", "concept", "question", "takeaway", "vocabulary", "belief", "card", "article", "book", "course", "podcast", "video", "link", "research", "resource"];
  return `<form class="rse kn-editf" data-form="kn-edit" data-id="${esc(n.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">Knowledge</div><h2>${n.id ? "Edit note" : "New note"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="kxf wide"><span class="kxf-l">Title${n.kind === "card" ? " (the question)" : ""}</span><span class="kx-sv wide"><input name="title" required maxlength="300" value="${esc(n.title || "")}" data-focus></span></label>
    ${tiles({ name: "kind", value: n.kind || "note", compact: true, options: kinds.map((v) => ({ v, label: KIND_LABEL[v], ico: KIND_ICO[v] })), label: "Kind" })}
    <label class="kxf wide"><span class="kxf-l">Text <small>([[Another note]] links it)</small></span><span class="kx-sv wide"><textarea name="body" rows="8" maxlength="40000">${esc(n.body || "")}</textarea></span></label>
    <div class="kx-grid">
      <label class="kxf"><span class="kxf-l">Subject</span><span class="kx-sv"><select name="topicId"><option value="">—</option>${topics.map((t) => `<option value="${esc(t.id)}"${n.topicId === t.id ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></span></label>
      <label class="kxf"><span class="kxf-l">Collection</span><span class="kx-sv"><input name="collection" maxlength="80" value="${esc(n.collection || "")}" list="kn-cols"><datalist id="kn-cols">${groupsOf(list(st, "note")).collections.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></span></label>
      <label class="kxf wide"><span class="kxf-l">Tags</span><span class="kx-sv wide"><input name="tags" value="${esc((n.tags || []).join(", "))}" placeholder="Separate with commas"></span></label>
    </div>
    ${toggle({ name: "review", checked: !!n.review, label: "Help me remember this", hint: "Adds it to spaced review. For a flashcard, the title is the question and the text is the answer." })}
    <details class="kx-more"${n.summary || n.cite || n.author || n.url || n.stance || (n.related || []).length ? " open" : ""}><summary><span>Source, summary and connections</span>${icon("chevd")}</summary><div class="kx-more-b">
      <div class="kx-grid"><label class="kxf"><span class="kxf-l">Author</span><span class="kx-sv"><input name="author" maxlength="200" value="${esc(n.author || "")}"></span></label><label class="kxf"><span class="kxf-l">Source</span><span class="kx-sv"><input name="cite" maxlength="300" value="${esc(n.cite || "")}" placeholder="Book, article, lecture…"></span></label><label class="kxf wide"><span class="kxf-l">Link</span><span class="kx-sv wide"><input name="url" type="url" value="${esc(n.url || "")}"></span></label></div>
      <label class="kxf wide"><span class="kxf-l">Summary</span><span class="kx-sv wide"><textarea name="summary" rows="3" maxlength="4000">${esc(n.summary || "")}</textarea></span></label>
      <label class="kxf wide"><span class="kxf-l">For a belief or viewpoint: where you stand now</span><span class="kx-sv wide"><textarea name="stance" rows="2" maxlength="4000">${esc(n.stance || "")}</textarea></span></label>
      <label class="kxf wide"><span class="kxf-l">Related notes</span><span class="kx-sv wide"><select name="related" multiple size="6">${others.map((x) => `<option value="${esc(x.id)}"${(n.related || []).includes(x.id) ? " selected" : ""}>${esc(x.title)}</option>`).join("")}</select></span></label>
      <label class="kxf"><span class="kxf-l">How well you know it</span><span class="kx-sv"><input name="confidence" type="range" min="0" max="100" step="10" value="${esc(n.confidence ?? 50)}" aria-label="Confidence"></span></label>
    </div></details>
    <footer class="rse-f"><button class="btn primary">${n.id ? "Save" : "Add note"}</button>${n.id ? `<button type="button" class="btn ghost danger" data-act="kn-del" data-id="${esc(n.id)}">Delete</button>` : ""}</footer>
  </form>`;
};
R.forms["kn-edit"] = (f) => {
  const prev = f.dataset.id ? byId(H.state(), "note", f.dataset.id) : {};
  const e = f.elements;
  const rec = saveRecord("note", { ...prev, title: e.title.value.trim(), kind: f.querySelector('[name="kind"]:checked')?.value || "note", body: e.body.value || undefined, topicId: e.topicId.value || undefined, collection: e.collection.value.trim() || undefined, tags: e.tags.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean), author: e.author.value.trim() || undefined, cite: e.cite.value.trim() || undefined, url: e.url.value.trim() || undefined, summary: e.summary.value || undefined, stance: e.stance.value || undefined, related: [...e.related.selectedOptions].map((o) => o.value), confidence: Number(e.confidence.value), review: e.review.checked, due: e.review.checked ? prev?.due || H.ctx().today : prev?.due });
  if (!rec) return false;
  H.closePanel();
  if (!f.dataset.id) location.hash = noteHref(rec); else H.toast("Saved");
  return false;
};
R.acts["kn-del"] = (el) => { H.closePanel(); H.runAct("hq-del", { kind: "note", id: el.dataset.id }); return false; };

/* ══ #/kgraph ═══════════════════════════════════════════════════════════ */
R.pages.kgraph = {
  title: "Knowledge graph",
  render: (ctx) => {
    const st = ctx.state, notes = list(st, "note"), topics = list(st, "topic");
    if (!notes.filter((n) => !n.archived).length) return `${header(ctx, { title: "Knowledge graph" })}${section("", empty({ ico: "network", title: "Nothing to draw yet", text: "Add notes and link them with [[double brackets]], related notes or a subject.", action: `<button type="button" class="btn primary" data-act="kn-new">New note</button>` }))}`;
    const focus = ctx.params?.f || null;
    const g = graph(notes, topics, { focus });
    const pos = new Map(g.nodes.map((n) => [n.id, n]));
    return `${header(ctx, { title: "Knowledge graph", sub: "Every note and subject, with the links between them. Select one to see what it connects to; select it again to open it." })}
      <div class="kn-gwrap"><svg class="kn-graph" viewBox="0 0 900 600" role="img" aria-label="Knowledge graph">
        ${g.edges.map((e) => { const a = pos.get(e.a), b = pos.get(e.b); return `<line class="kg-e k-${e.kind}${a.dim || b.dim ? " dim" : ""}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`; }).join("")}
        ${g.nodes.map((n) => `<g class="kg-n k-${esc(n.kind)}${n.dim ? " dim" : ""}${focus === n.id ? " on" : ""}" data-act="kg-pick" data-id="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.label)}"><circle cx="${n.x}" cy="${n.y}" r="${n.r}" style="--h:${hue(n.topic || n.id.replace(/^t:/, ""))}"/>${n.kind === "topic" || n.r >= 9 || focus ? `<text x="${n.x}" y="${n.y + n.r + 13}" text-anchor="middle">${esc(n.label.length > 26 ? `${n.label.slice(0, 24)}…` : n.label)}</text>` : ""}<title>${esc(n.label)}</title></g>`).join("")}
      </svg></div>
      ${focus ? `<p class="kn-gfoot">${focus.startsWith("t:") ? `<a class="btn sm" href="#/learning?t=${encodeURIComponent(focus.slice(2))}">Open the subject</a>` : `<a class="btn sm primary" href="#/note?id=${encodeURIComponent(focus)}">Open the note</a>`} <button type="button" class="btn sm ghost" data-act="kg-pick" data-id="">Show everything</button></p>` : ""}`;
  },
};
R.acts["kg-pick"] = (el) => {
  const id = el.dataset.id, cur = H.ctx().params?.f;
  if (id && cur === id) { location.hash = id.startsWith("t:") ? `#/learning?t=${encodeURIComponent(id.slice(2))}` : `#/note?id=${encodeURIComponent(id)}`; return false; }
  H.setRouteParams(id ? { f: id } : {}); return false;
};

/* ── practice quiz (from your own cards; no AI) ── */
R.acts["kn-quiz"] = (el) => {
  const q = quiz(list(H.state(), "note"), { topic: el.dataset.t || null, n: 8, seed: Date.now() % 100000 });
  if (!q.length) { H.toast("Add a few flashcards (with the answer in their text) to make a quiz"); return false; }
  H.openPanel({ kind: "kn-quiz", q, i: 0, picked: null, right: 0 });
  return false;
};
R.panels["kn-quiz"] = (ctx, p) => {
  if (p.i >= p.q.length) return `<div class="qk rev"><header><div><div class="eyebrow">Practice quiz</div><h2>${p.right} of ${p.q.length}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header><p>Practice only: nothing is recorded as a grade. Cards you missed come back in your reviews as usual.</p><div class="med-acts"><button type="button" class="btn primary" data-close>Done</button></div></div>`;
  const x = p.q[p.i];
  return `<div class="qk rev kn-quiz"><header><div><div class="eyebrow">Question ${p.i + 1} of ${p.q.length}</div><h2>${esc(x.q)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <ul class="kn-opts">${x.options.map((o, i) => `<li><button type="button" class="kn-opt${p.picked != null ? (i === x.answer ? " right" : i === p.picked ? " wrong" : "") : ""}" data-act="kq-pick" data-i="${i}"${p.picked != null ? " disabled" : ""}>${esc(o)}</button></li>`).join("")}</ul>
    ${p.picked != null ? `<div class="med-acts"><button type="button" class="btn primary" data-act="kq-next" data-focus>${p.i + 1 < p.q.length ? "Next" : "Finish"}</button></div>` : ""}</div>`;
};
R.acts["kq-pick"] = (el) => { const p = H.panel(); if (p?.kind !== "kn-quiz" || p.picked != null) return false; p.picked = Number(el.dataset.i); if (p.picked === p.q[p.i].answer) p.right += 1; H.refreshPanel(); return false; };
R.acts["kq-next"] = () => { const p = H.panel(); if (p?.kind !== "kn-quiz") return false; p.i += 1; p.picked = null; H.refreshPanel(); return false; };

/* ── study sessions ── */
R.acts["kn-study"] = (el) => { H.openPanel({ kind: "kn-study", rec: { date: H.ctx().today, minutes: 30, topicId: el.dataset.t || "" } }); return false; };
R.panels["kn-study"] = (ctx, d) => {
  const r = d.rec, topics = list(ctx.state, "topic");
  return `<form class="rse" data-form="kn-study"><header class="rse-h"><div><div class="eyebrow">Learning</div><h2>Log a study session</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="kx-grid"><label class="kxf"><span class="kxf-l">When</span><span class="kx-sv"><input type="date" name="date" value="${esc(r.date)}" required></span></label>
      <label class="kxf"><span class="kxf-l">Minutes</span><span class="kx-sv"><input type="number" name="minutes" min="1" max="1440" inputmode="numeric" value="${esc(r.minutes)}" required></span></label>
      <label class="kxf wide"><span class="kxf-l">Subject</span><span class="kx-sv wide"><select name="topicId"><option value="">—</option>${topics.map((t) => `<option value="${esc(t.id)}"${r.topicId === t.id ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></span></label>
      <label class="kxf wide"><span class="kxf-l">What you worked on</span><span class="kx-sv wide"><input name="what" maxlength="300"></span></label></div>
    <label class="kxf wide"><span class="kxf-l">How it went (your words)</span><span class="kx-sv wide"><textarea name="notes" rows="3" maxlength="4000"></textarea></span></label>
    <footer class="rse-f"><button class="btn primary">Log it</button></footer></form>`;
};
R.forms["kn-study"] = (f) => { const e = f.elements; const rec = saveRecord("study", { date: e.date.value, minutes: Number(e.minutes.value), topicId: e.topicId.value || undefined, what: e.what.value.trim() || undefined, notes: e.notes.value || undefined }); if (rec) { H.closePanel(); H.toast(`Logged ${dur(rec.minutes)}`); } return false; };

/* a skill timeline, drawn into Study & review's topic view */
export function studyChart(st, today, topicId = null) {
  const w = studyWeeks(list(st, "study"), today, 12, topicId);
  const max = Math.max(30, ...w.map((x) => x.minutes));
  if (!w.some((x) => x.minutes)) return "";
  return `<div class="kn-weeks" role="img" aria-label="Minutes studied per week, last 12 weeks">${w.map((x) => `<span style="--v:${(x.minutes / max).toFixed(3)}" data-tip="${esc(`Week of ${shortDate(x.week)}: ${x.minutes ? dur(x.minutes) : "none"}`)}" tabindex="0"><i></i></span>`).join("")}</div>`;
}

R.quick.push({ id: "capture-note", label: "New note", icon: "brain", dept: "mind", act: "kn-new", words: "knowledge note idea concept second brain" }, { id: "study", label: "Log study", icon: "graduation", dept: "mind", act: "kn-study", words: "learning study session course" });
