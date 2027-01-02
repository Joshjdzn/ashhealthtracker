/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: one decision (#/decision?id=) with its matrix, and Reflections
   (#/reflect) in Mind: moods in your words, values and boundaries, and the
   lessons you've written down anywhere.
   The matrix sums your own 1–5 scores by the weights you set, with measured
   and felt criteria also shown apart, and says how much the leader leans on
   any one criterion. It never decides and never acts. Logic in decide.js.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays, chip } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hue } from "./ix.js";
import { matrix, sensitivity, lessonsAcross, moodTimeline } from "./decide.js";
import { addDays } from "./recur.js";

const mutate = (id, fn, msg) => { const d = byId(H.state(), "decision", id); if (!d) return; if (saveRecord("decision", fn(structuredClone(d)), { silent: true }) && msg) H.toast(msg); };

R.pages.decision = {
  title: "Decision",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, d = byId(st, "decision", ctx.params?.id || "");
    if (!d) return `${header(ctx, { title: "Decision" })}${section("", empty({ ico: "decision", title: "Not found", action: `<a class="btn" href="#/decisions">All decisions</a>` }))}`;
    const m = matrix(d), sens = sensitivity(d).filter((x) => x.changes);
    const opts = d.options || [], crits = d.criteria || [];
    const score = (o, c) => (d.scores || []).find((s) => s.option === o && s.criterion === c)?.score ?? "";
    const maxT = 5;
    const note = (o) => (d.optionNotes || []).find((n) => n.option === o) || {};
    return `${header(ctx, { title: "", eyebrow: "Decision" })}
      <section class="card dm-hero"><div><span class="dm-st">${d.status === "reviewed" ? chip("Reviewed", "ok") : d.deadline ? chip(`Decide ${relDays(d.deadline, k)}`, d.deadline < k ? "warn" : "calm") : chip("Open", "calm")}</span><h1>${esc(d.title)}</h1>${d.context ? `<p>${esc(d.context)}</p>` : ""}${d.chosen ? `<p class="dm-ch"><em>Chose</em> ${esc(d.chosen)}</p>` : ""}</div>
        <button type="button" class="btn" data-act="hq-edit" data-kind="decision" data-id="${esc(d.id)}">${icon("edit")}<span>Edit</span></button></section>
      ${opts.length < 2 ? section("", `<p class="hint">Add at least two options (Edit) to weigh them side by side.</p>`) : `
      ${section("Weigh the options", `<div class="dm-scroll"><table class="dm-t"><thead><tr><th>Criterion</th><th>Weight</th>${opts.map((o) => `<th>${esc(o)}</th>`).join("")}</tr></thead><tbody>
        ${crits.map((c, i) => `<tr><th scope="row"><span class="dm-cn">${esc(c.name)}</span><small>${c.kind === "objective" ? "measured" : "felt"}</small><button type="button" class="dm-x" data-act="dm-cdel" data-i="${i}" aria-label="Remove ${esc(c.name)}">×</button></th>
          <td><select data-act-change="dm-w" data-i="${i}" aria-label="Weight of ${esc(c.name)}">${[1, 2, 3, 4, 5].map((w) => `<option value="${w}"${(c.weight || 1) === w ? " selected" : ""}>${w}</option>`).join("")}</select></td>
          ${opts.map((o) => `<td><select class="dm-s s${score(o, c.name) || 0}" data-act-change="dm-s" data-o="${esc(o)}" data-c="${esc(c.name)}" aria-label="${esc(`${o}: ${c.name}`)}"><option value="">—</option>${[1, 2, 3, 4, 5].map((v) => `<option value="${v}"${score(o, c.name) === v ? " selected" : ""}>${v}</option>`).join("")}</select></td>`).join("")}</tr>`).join("")}
        </tbody></table></div>
        <form class="dm-add" data-form="dm-crit"><input name="name" maxlength="120" required placeholder="A criterion, e.g. Cost, Time, How it feels" aria-label="New criterion"><select name="kind" aria-label="Kind"><option value="subjective">Felt</option><option value="objective">Measured</option></select><select name="weight" aria-label="Weight">${[1, 2, 3, 4, 5].map((w) => `<option value="${w}"${w === 3 ? " selected" : ""}>Weight ${w}</option>`).join("")}</select><button class="btn sm">${icon("plus")}<span>Add</span></button></form>
        <p class="hint small">Score each option 1 (poor) to 5 (great) on each criterion, by your own judgement. Empty means not scored: it isn't counted as zero.</p>`, { ico: "scale" })}
      ${crits.length ? section("Your scores, summed", `<ul class="dm-res">${m.options.map((o) => `<li class="${o.option === m.leader ? "lead" : ""}" style="--h:${hue(o.option)}"><b>${esc(o.option)}</b><span class="dm-bar"><i style="--w:${o.total != null ? (o.total / maxT) * 100 : 0}%"></i></span><em>${o.total != null ? o.total.toFixed(2) : "—"}</em><small>${[o.objective != null ? `measured ${o.objective.toFixed(1)}` : "", o.subjective != null ? `felt ${o.subjective.toFixed(1)}` : "", o.missing ? `${o.missing} not scored` : ""].filter(Boolean).join(" · ")}</small></li>`).join("")}</ul>
        <p class="hint small">${m.tie ? "A tie on your scores." : m.leader ? `${esc(m.leader)} scores highest on your own weights.` : "Score a few cells to see the sums."} ${sens.length ? sens.map((x) => `Without “${esc(x.criterion)}”, ${x.leader ? esc(x.leader) : "no option"} would lead.`).join(" ") : m.leader ? "No single criterion changes the leader." : ""} This is a summary of your judgement, not a recommendation: the decision, and acting on it, are yours.</p>`, { ico: "chart" }) : ""}
      <div class="tw-cols">${opts.map((o) => { const n = note(o); return section(o, `<form class="dm-note" data-form="dm-note" data-o="${esc(o)}"><label><span>For</span><textarea name="pros" rows="2" maxlength="1000">${esc(n.pros || "")}</textarea></label><label><span>Against</span><textarea name="cons" rows="2" maxlength="1000">${esc(n.cons || "")}</textarea></label><label><span>Cost</span><input name="cost" maxlength="120" value="${esc(n.cost || "")}"></label><button class="btn xs">Save</button></form>`, { ico: "list" }); }).join("")}</div>`}
      <div class="tw-cols">
        ${section("What's uncertain", `<form class="dm-note" data-form="dm-unc"><textarea name="u" rows="3" maxlength="4000" aria-label="What's uncertain">${esc(d.uncertainty || "")}</textarea><label><span>Decide by</span><input type="date" name="deadline" value="${esc(d.deadline || "")}"></label><button class="btn xs">Save</button></form>`, { ico: "question" })}
        ${section("Sources", `${(d.sources || []).length ? `<ul class="dm-src">${d.sources.map((x, i) => `<li>${/^https:\/\//.test(x) ? `<a href="${esc(x)}" target="_blank" rel="noopener noreferrer nofollow">${esc(x.replace(/^https:\/\//, "").slice(0, 60))}</a>` : esc(x)}<button type="button" class="dm-x" data-act="dm-srcdel" data-i="${i}" aria-label="Remove">×</button></li>`).join("")}</ul>` : ""}<form class="dm-add" data-form="dm-src"><input name="s" maxlength="500" placeholder="A link or where you read it" aria-label="Add a source"><button class="btn sm">Add</button></form>`, { ico: "link" })}
      </div>`;
  },
};
const curId = () => H.ctx().params?.id;
R.forms["dm-crit"] = (f) => { const name = f.elements.name.value.trim(); if (!name) return false; mutate(curId(), (d) => { if ((d.criteria || []).some((c) => c.name.toLowerCase() === name.toLowerCase())) { H.toast("That criterion is already there"); return d; } d.criteria = [...(d.criteria || []), { name, kind: f.elements.kind.value, weight: Number(f.elements.weight.value) }]; return d; }); return false; };
R.acts["dm-cdel"] = (el) => { mutate(curId(), (d) => { const c = d.criteria[Number(el.dataset.i)]; d.criteria = d.criteria.filter((_, i) => i !== Number(el.dataset.i)); d.scores = (d.scores || []).filter((s) => s.criterion !== c?.name); return d; }); return false; };
R.acts["dm-w"] = (el) => { mutate(curId(), (d) => { d.criteria[Number(el.dataset.i)].weight = Number(el.value); return d; }); return false; };
R.acts["dm-s"] = (el) => { mutate(curId(), (d) => { const rest = (d.scores || []).filter((s) => !(s.option === el.dataset.o && s.criterion === el.dataset.c)); d.scores = el.value ? [...rest, { option: el.dataset.o, criterion: el.dataset.c, score: Number(el.value) }] : rest; return d; }); return false; };
R.forms["dm-note"] = (f) => { mutate(curId(), (d) => { const rest = (d.optionNotes || []).filter((n) => n.option !== f.dataset.o); d.optionNotes = [...rest, { option: f.dataset.o, pros: f.elements.pros.value.trim() || undefined, cons: f.elements.cons.value.trim() || undefined, cost: f.elements.cost.value.trim() || undefined }]; return d; }, "Saved"); return false; };
R.forms["dm-unc"] = (f) => { mutate(curId(), (d) => ({ ...d, uncertainty: f.elements.u.value.trim() || undefined, deadline: f.elements.deadline.value || undefined }), "Saved"); return false; };
R.forms["dm-src"] = (f) => { const v = f.elements.s.value.trim(); if (!v) return false; mutate(curId(), (d) => ({ ...d, sources: [...(d.sources || []), v] })); return false; };
R.acts["dm-srcdel"] = (el) => { mutate(curId(), (d) => ({ ...d, sources: (d.sources || []).filter((_, i) => i !== Number(el.dataset.i)) })); return false; };

/* ══ #/reflect ══════════════════════════════════════════════════════════ */
const PKIND = { value: "Values", boundary: "Boundaries", rule: "Rules I live by", lesson: "Lessons" };
R.pages.reflect = {
  title: "Reflections",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const moods = moodTimeline(list(st, "journal"), addDays(k, -89), k);
    const principles = list(st, "principle");
    const lessons = lessonsAcross({ decisions: list(st, "decision"), goals: list(st, "goal", { archived: true }), trips: list(st, "trip"), principles });
    const words = {}; for (const m of moods) words[m.mood.toLowerCase()] = (words[m.mood.toLowerCase()] || 0) + 1;
    return `${header(ctx, { title: "Reflections", sub: "Moods in your own words, what you stand for, and what you've learned. Nothing here is scored or diagnosed." })}
      ${section("Moods, last 90 days", moods.length ? `<div class="rf-moods">${moods.map((m) => `<span class="rf-m" style="--h:${hue(m.mood.toLowerCase())}" title="${esc(shortDate(m.date))}"><small>${esc(shortDate(m.date))}</small>${esc(m.mood)}</span>`).join("")}</div><p class="hint small">The words you used most: ${Object.entries(words).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w, n]) => `${esc(w)} (${n})`).join(", ")}. Colours only tell words apart; none means better or worse.</p>` : `<p class="hint small">Add a mood word to a journal entry and it appears here.</p>`, { ico: "heart", action: `<a class="btn sm" href="#/journal">${icon("plus")}<span>Journal</span></a>` })}
      <div class="tw-cols">
        ${["value", "boundary", "rule"].map((kind) => section(PKIND[kind], `${principles.filter((p) => p.kind === kind).length ? `<ul class="mdr-list">${principles.filter((p) => p.kind === kind).map((p) => `<li><button type="button" class="mdr-row" data-act="hq-edit" data-kind="principle" data-id="${esc(p.id)}"><span><b>${esc(p.text)}</b>${p.why ? `<small>${esc(p.why.slice(0, 140))}</small>` : ""}</span></button></li>`).join("")}</ul>` : `<p class="hint small">${kind === "value" ? "What matters most to you, in a few words." : kind === "boundary" ? "Lines you hold, for yourself." : "Short rules that help you decide."}</p>`}
          <form class="dm-add" data-form="rf-add" data-k="${kind}"><input name="t" maxlength="300" required placeholder="${kind === "value" ? "e.g. Time with the people I love" : kind === "boundary" ? "e.g. No work email after 8 PM" : "e.g. Sleep on big purchases"}" aria-label="Add to ${esc(PKIND[kind])}"><button class="btn sm">Add</button></form>`, { ico: kind === "value" ? "compass" : kind === "boundary" ? "shield" : "list" })).join("")}
      </div>
      ${section("Lessons", lessons.length ? `<ul class="rf-les">${lessons.slice(0, 30).map((x) => `<li><p>${esc(x.text)}</p><small>${esc(x.from)}${x.date ? ` · ${esc(String(x.date).slice(0, 10))}` : ""}</small></li>`).join("")}</ul>` : `<p class="hint small">Lessons you write in decisions, goals and trips gather here.</p>`, { ico: "bulb", action: `<form class="dm-add" data-form="rf-add" data-k="lesson"><input name="t" maxlength="300" required placeholder="A lesson of your own" aria-label="Add a lesson"><button class="btn sm">Add</button></form>` })}
      <p class="hint small">${icon("lock")} Values, boundaries and lessons are private records: kept off off-site copies unless you allow them, and never sent to Ask Ash.</p>`;
  },
};
R.forms["rf-add"] = (f) => { const text = f.elements.t.value.trim(); if (!text) return false; if (saveRecord("principle", { kind: f.dataset.k, text, date: H.ctx().today }, { silent: true })) { f.elements.t.value = ""; H.toast("Added"); } return false; };
