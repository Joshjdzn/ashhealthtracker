/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §7: Procedures (#/procedures) in Time.
   Suggested procedures (from trips, appointments, renewals, birthdays, the
   end of the month), what's running with its progress and next steps, and
   the library: seventeen templates and your own. A run opens as a
   workspace: steps by stage with real dates, prerequisites that hold a step
   until they're done, optional and not-applicable steps shown as such,
   documents to have ready and link, notes, pause, resume, finish, and
   earlier runs of the same procedure. The builder edits stages and steps
   with exact numbers. Logic in sops.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays } from "./kit.js";
import { R, H, list, byId, saveRecord, deleteRecord } from "./registry.js";
import { newId } from "./records.js";
import { SOP_TEMPLATES, CATEGORY, startRun, runState, tickStep, suggestSops } from "./sops.js";
import { weekdayOf } from "./recur.js";

const CAT_ICO = { travel: "plane", finance: "wallet", health: "steth", home: "home", admin: "file", people: "users", goals: "flag", other: "list" };
const tplOf = (id) => SOP_TEMPLATES.find((x) => x.id === id) || null;
/** A procedure from a record or a template id ("tpl:intl-travel"), in one shape. */
function sopOf(st, ref) {
  if (!ref) return null;
  if (ref.startsWith("tpl:")) { const t = tplOf(ref.slice(4)); return t ? { ...t, builtin: true } : null; }
  const r = byId(st, "sop", ref);
  return r ? { ...r, recordId: r.id, stages: r.stages?.length ? r.stages : ["Steps"], steps: (r.steps || []).map((x, i) => ({ ...x, id: x.id || `s${i + 1}` })) } : null;
}
const ring = (pct) => `<span class="sop-ring" style="--p:${pct}" role="img" aria-label="${pct}% done"><b>${pct}%</b></span>`;

R.pages.procedures = {
  title: "Procedures",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, p = ctx.params || {};
    if (p.run) return runView(ctx, p.run);
    const runs = list(st, "soprun");
    const active = runs.filter((r) => r.status === "active" || r.status === "paused").sort((a, b) => String(a.anchor).localeCompare(String(b.anchor)));
    const mine = list(st, "sop");
    const sug = suggestSops({ today: k, trips: list(st, "trip"), appointments: list(st, "appointment"), renewals: list(st, "renewal"), people: list(st, "person"), runs, weekday: weekdayOf(k) });
    const card = (s, ref) => `<li class="sop-t" style="--h:${({ travel: 200, finance: 45, health: 0, home: 140, admin: 260, people: 330, goals: 90 })[s.category] ?? 220}"><span class="sop-ti">${icon(CAT_ICO[s.category] || "list")}</span><span class="sop-tb"><b>${esc(s.title)}</b><small>${plural((s.steps || []).length, "step")} · before and after the ${esc((s.anchor || "date").toLowerCase())}</small></span>
      <span class="sop-ta"><button type="button" class="btn sm" data-act="sop-start" data-ref="${esc(ref)}">Start</button><button type="button" class="linkbtn" data-act="sop-edit" data-ref="${esc(ref)}">${ref.startsWith("tpl:") ? "Copy and edit" : "Edit"}</button></span></li>`;
    return `${header(ctx, { title: "Procedures", sub: "Step-by-step routines for the things you do now and then: trips, reviews, renewals, moves. Start one and the dates work themselves out.", actions: `<button type="button" class="btn primary" data-act="sop-edit" data-ref="new">${icon("plus")}<span>New procedure</span></button>` })}
      ${sug.length ? `<section class="card sop-sug"><div class="cardhead"><h2 data-ico="spark">Suggested now</h2></div><ul class="hq-list">${sug.map((x) => `<li class="hq-row"><span class="rt"><b>${esc(tplOf(x.tpl)?.title)}</b><span>${esc(x.why)}</span></span><button type="button" class="btn sm primary" data-act="sop-start" data-ref="tpl:${x.tpl}" data-anchor="${x.anchor}" data-link="${x.link ? esc(`${x.link.k}:${x.link.id}`) : ""}">Start</button></li>`).join("")}</ul></section>` : ""}
      ${active.length ? `<section class="sop-active">${active.map((r) => { const s = runState(r, k); return `<a class="card sop-run${r.status === "paused" ? " paused" : ""}" href="#/procedures?run=${encodeURIComponent(r.id)}">${ring(s.pct)}<span class="sop-rb"><b>${esc(r.title)}</b><small>${esc(r.anchorLabel || "Date")}: ${esc(shortDate(r.anchor))} · ${s.done} of ${s.total} done${s.overdue.length ? ` · <em>${s.overdue.length} overdue</em>` : ""}${r.status === "paused" ? " · paused" : ""}</small>${s.ready[0] ? `<span class="sop-next">Next: ${esc(s.ready[0].title)}</span>` : ""}</span></a>`; }).join("")}</section>` : ""}
      ${mine.length ? section("Your procedures", `<ul class="sop-lib">${mine.map((s) => card({ ...s, steps: s.steps || [] }, s.id)).join("")}</ul>`, { ico: "list" }) : ""}
      ${Object.entries(CATEGORY).map(([c, label]) => { const ts = SOP_TEMPLATES.filter((x) => x.category === c); return ts.length ? section(label, `<ul class="sop-lib">${ts.map((t) => card(t, `tpl:${t.id}`)).join("")}</ul>`, { ico: CAT_ICO[c] }) : ""; }).join("")}
      ${runs.filter((r) => r.status === "done").length ? `<p class="hint small">${plural(runs.filter((r) => r.status === "done").length, "finished run")} kept: open a procedure's run to see earlier ones.</p>` : ""}`;
  },
};

function runView(ctx, id) {
  const st = ctx.state, k = ctx.today, r = byId(st, "soprun", id);
  if (!r) return `${header(ctx, { title: "Procedures" })}${empty({ ico: "list", title: "That run isn't here", action: `<a class="btn" href="#/procedures">All procedures</a>` })}`;
  const s = runState(r, k);
  const blocked = new Map(s.blocked.map((x) => [x.stepId, x.waits]));
  const stages = [...new Set(r.steps.map((x) => x.stage))];
  const docs = list(st, "doc");
  const earlier = list(st, "soprun").filter((x) => x.id !== r.id && ((r.tpl && x.tpl === r.tpl) || (r.sopId && x.sopId === r.sopId))).sort((a, b) => String(b.anchor).localeCompare(String(a.anchor)));
  return `${header(ctx, { title: r.title, sub: `${esc(r.anchorLabel || "Date")}: ${esc(shortDate(r.anchor))} (${esc(relDays(r.anchor, k))})`, actions: `<a class="btn ghost" href="#/procedures">${icon("back")}<span>All procedures</span></a>` })}
    <section class="card sop-head">${ring(s.pct)}<div><b>${s.done} of ${s.total} steps done</b><small>${[s.optional ? `${s.optional} optional` : "", s.skipped ? `${s.skipped} not applicable` : "", s.minutesLeft ? `about ${Math.round(s.minutesLeft / 6) / 10} h left by your estimates` : "", s.overdue.length ? `${s.overdue.length} overdue` : ""].filter(Boolean).join(" · ")}</small></div>
      <span class="sop-ha">${r.status === "active" ? `<button type="button" class="btn sm ghost" data-act="sop-status" data-id="${esc(r.id)}" data-s="paused">Pause</button>` : r.status === "paused" ? `<button type="button" class="btn sm" data-act="sop-status" data-id="${esc(r.id)}" data-s="active">Resume</button>` : ""}${r.status !== "done" ? `<button type="button" class="btn sm ghost danger" data-act="sop-status" data-id="${esc(r.id)}" data-s="cancelled">Stop</button>` : `<span class="sop-done">${icon("check")} Finished ${esc(shortDate(r.completed || k))}</span>`}</span></section>
    <div class="sop-stages">${stages.map((stg) => `<section class="card"><div class="cardhead"><h2 data-ico="list">${esc(stg || "Steps")}</h2></div><ol class="sop-steps">${r.steps.filter((x) => x.stage === stg).map((x) => {
      const w = blocked.get(x.stepId);
      return `<li class="sop-st${x.done ? " done" : ""}${x.skipped ? " skip" : ""}${w ? " blocked" : ""}${!x.done && !x.skipped && x.due < k && !x.optional ? " late" : ""}">
        <button type="button" class="sop-box" data-act="sop-tick" data-id="${esc(r.id)}" data-s="${esc(x.stepId)}" aria-pressed="${!!x.done}" ${x.skipped || (w && !x.done) ? "disabled" : ""} aria-label="${x.done ? "Mark not done" : "Mark done"}: ${esc(x.title)}">${x.done ? icon("check") : ""}</button>
        <div class="sop-sb"><b>${esc(x.title)}</b><small>${[x.skipped ? x.skipWhy : x.done ? `done ${shortDate(x.doneOn)}` : relDays(x.due, k), x.minutes ? `~${x.minutes} min` : "", x.optional ? "optional" : "", w ? `waits for ${w.join(", ")}` : ""].filter(Boolean).map(esc).join(" · ")}</small>
          ${(x.docs || []).length ? `<div class="sop-docs">${icon("file")} Have ready: ${x.docs.map(esc).join(", ")}${(x.docIds || []).length ? ` · linked: ${x.docIds.map((d) => esc(byId(st, "doc", d)?.title || "a document")).join(", ")}` : ""}${docs.length && !x.skipped ? ` <select data-act-change="sop-doc" data-id="${esc(r.id)}" data-s="${esc(x.stepId)}" aria-label="Link a document"><option value="">Link a document…</option>${docs.map((d) => `<option value="${esc(d.id)}">${esc(d.title)}</option>`).join("")}</select>` : ""}</div>` : ""}</div>
      </li>`; }).join("")}</ol></section>`).join("")}</div>
    <section class="card"><label class="field"><span>Notes</span><textarea rows="3" maxlength="2000" data-sop-notes="${esc(r.id)}">${esc(r.notes || "")}</textarea></label></section>
    ${earlier.length ? section("Earlier runs", `<ul class="hq-list">${earlier.slice(0, 8).map((x) => { const s2 = runState(x, k); return `<li class="hq-row"><a class="rt" href="#/procedures?run=${encodeURIComponent(x.id)}"><b>${esc(shortDate(x.anchor))}</b><span>${esc(x.status)} · ${s2.done} of ${s2.total}</span></a></li>`; }).join("")}</ul>`, { ico: "history" }) : ""}`;
}

/* ── starting ── */
R.panels["sop-start"] = (ctx, p) => {
  const s = sopOf(ctx.state, p.ref);
  if (!s) return "";
  const conds = [...new Set(s.steps.map((x) => x.when).filter(Boolean))];
  const trips = list(ctx.state, "trip").filter((t) => t.status !== "cancelled" && t.start && t.start >= ctx.today);
  return `<form class="qk rev" data-form="sop-go" data-ref="${esc(p.ref)}"><header><div><div class="eyebrow">Start a procedure</div><h2>${esc(s.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="hq-fields"><label class="field"><span>${esc(s.anchor || "Date")}</span><input type="date" name="anchor" value="${esc(p.anchor || ctx.today)}" required></label>
      ${s.category === "travel" && trips.length ? `<label class="field"><span>For a trip</span><select name="link"><option value="">None</option>${trips.map((t) => `<option value="trip:${esc(t.id)}"${p.link === `trip:${t.id}` ? " selected" : ""} data-start="${esc(t.start)}">${esc(t.name)} (${esc(shortDate(t.start))})</option>`).join("")}</select></label>` : p.link ? `<input type="hidden" name="link" value="${esc(p.link)}">` : ""}
      ${conds.length ? `<fieldset class="field"><legend>Applies to you</legend>${conds.map((c) => `<label class="em-med"><input type="checkbox" name="cond" value="${esc(c)}">${esc(c[0].toUpperCase() + c.slice(1))}</label>`).join("")}</fieldset>` : ""}</div>
    <p class="hint small">${plural(s.steps.length, "step")}; each date is worked out from the ${esc((s.anchor || "date").toLowerCase())}. Steps that don't apply are marked, not hidden.</p>
    <div class="med-acts"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">${icon("check")}<span>Start</span></button></div></form>`;
};
R.acts["sop-start"] = (el) => { H.openPanel({ kind: "sop-start", ref: el.dataset.ref, anchor: el.dataset.anchor || "", link: el.dataset.link || "" }); return false; };
R.forms["sop-go"] = (f) => {
  const st = H.state(), s = sopOf(st, f.dataset.ref), today = H.ctx().today;
  if (!s) return false;
  const anchor = f.elements.anchor.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) { H.toast("Pick a date"); return false; }
  const lk = f.elements.link?.value || "";
  const link = lk ? { k: lk.split(":")[0], id: lk.split(":").slice(1).join(":"), rel: "for" } : null;
  const run = startRun(s, anchor, { conditions: [...f.querySelectorAll('input[name="cond"]:checked')].map((x) => x.value), today, link });
  const rec = saveRecord("soprun", { id: newId("sr"), ...run });
  if (rec) { H.closePanel(); location.hash = `#/procedures?run=${encodeURIComponent(rec.id)}`; }
  return false;
};

/* ── running ── */
R.acts["sop-tick"] = (el) => {
  const r = byId(H.state(), "soprun", el.dataset.id); if (!r) return false;
  const step = r.steps.find((x) => x.stepId === el.dataset.s);
  const next = tickStep(r, el.dataset.s, H.ctx().today, !step?.done);
  if (next.error) { H.toast(next.error); return false; }
  saveRecord("soprun", next, { silent: true });
  if (next.status === "done" && r.status !== "done") H.toast("Procedure finished");
  return false;
};
R.acts["sop-status"] = (el) => {
  const r = byId(H.state(), "soprun", el.dataset.id); if (!r) return false;
  if (el.dataset.s === "cancelled" && !confirm("Stop this run? It's kept in the history, marked stopped.")) return false;
  saveRecord("soprun", { ...r, status: el.dataset.s }, { silent: true });
  return false;
};
R.acts["sop-doc"] = (el) => {
  const r = byId(H.state(), "soprun", el.dataset.id); if (!r || !el.value) return false;
  saveRecord("soprun", { ...r, steps: r.steps.map((x) => (x.stepId === el.dataset.s ? { ...x, docIds: [...new Set([...(x.docIds || []), el.value])] } : x)) }, { silent: true });
  return false;
};
document.addEventListener("change", (e) => {
  const id = e.target.dataset?.sopNotes; if (!id) return;
  const r = byId(H.state(), "soprun", id); if (r) saveRecord("soprun", { ...r, notes: e.target.value }, { silent: true, quiet: true });
});

/* ── the builder ── */
R.panels["sop-edit"] = (ctx, p) => {
  const s = p.draft;
  const stageOpts = (v) => s.stages.map((x, i) => `<option value="${i}"${Number(v) === i ? " selected" : ""}>${esc(x)}</option>`).join("");
  return `<form class="qk rev sop-ed" data-form="sop-save"><header><div><div class="eyebrow">${p.id ? "Edit procedure" : "New procedure"}</div><h2>${esc(s.title || "Untitled")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="hq-fields"><label class="field"><span>Name</span><input name="title" value="${esc(s.title)}" required maxlength="160"></label>
      <label class="field"><span>Dates are counted from</span><input name="anchor" value="${esc(s.anchor || "")}" placeholder="Departure, Appointment, Start…" maxlength="60"></label>
      <label class="field"><span>Category</span><select name="category">${Object.entries({ ...CATEGORY, other: "Other" }).map(([v, l]) => `<option value="${v}"${s.category === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="field"><span>Stages</span><input name="stages" value="${esc(s.stages.join(", "))}" placeholder="Before, On the day, After"></label></div>
    <ol class="sop-rows">${s.steps.map((x, i) => `<li><span class="sop-n">${i + 1}</span><input name="st.${i}.title" value="${esc(x.title)}" placeholder="What to do" aria-label="Step ${i + 1}">
        <label><span>Stage</span><select name="st.${i}.stage">${stageOpts(x.stage)}</select></label>
        <label><span>Days from date</span><input type="number" name="st.${i}.offset" value="${esc(x.offset ?? 0)}" min="-730" max="730" step="1"></label>
        <label><span>Minutes</span><input type="number" name="st.${i}.minutes" value="${esc(x.minutes ?? "")}" min="0" max="1440" step="5"></label>
        <label><span>Only when</span><input name="st.${i}.when" value="${esc(x.when || "")}" placeholder="e.g. pets" maxlength="40"></label>
        <label><span>After step</span><input name="st.${i}.needs" value="${esc((x.needs || []).map((n) => Number(String(n).slice(1))).join(", "))}" placeholder="e.g. 1, 2" inputmode="numeric"></label>
        <label><span>Have ready</span><input name="st.${i}.docs" value="${esc((x.docs || []).join(", "))}" placeholder="Passport, ticket"></label>
        <label class="sop-opt"><input type="checkbox" name="st.${i}.optional"${x.optional ? " checked" : ""}>Optional</label>
        <button type="button" class="kx-x" data-act="sop-rm" data-i="${i}" aria-label="Remove step ${i + 1}">${icon("x")}</button></li>`).join("")}</ol>
    <button type="button" class="btn sm" data-act="sop-add">${icon("plus")}<span>Add a step</span></button>
    <label class="field"><span>Done when</span><input name="criteria" value="${esc(s.criteria || "")}" maxlength="500" placeholder="What finished looks like"></label>
    <div class="med-acts">${p.id ? `<button type="button" class="btn ghost danger" data-act="sop-del" data-id="${esc(p.id)}">Delete</button>` : ""}<button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">${icon("check")}<span>Save</span></button></div></form>`;
};
function readEditor(f, draft) {
  const v = (n) => f.elements[n]?.value ?? "";
  const stages = v("stages").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10);
  const steps = [];
  for (let i = 0; f.elements[`st.${i}.title`]; i++) steps.push({ id: draft.steps[i]?.id || `s${i + 1}`, title: v(`st.${i}.title`).trim(), stage: Number(v(`st.${i}.stage`)) || 0, offset: Math.round(Number(v(`st.${i}.offset`)) || 0), minutes: v(`st.${i}.minutes`) === "" ? null : Math.round(Number(v(`st.${i}.minutes`))), when: v(`st.${i}.when`).trim().toLowerCase(), needs: v(`st.${i}.needs`).split(/[,\s]+/).map(Number).filter((n) => n >= 1 && n <= 80 && n !== i + 1).map((n) => `s${n}`), docs: v(`st.${i}.docs`).split(",").map((x) => x.trim()).filter(Boolean), optional: !!f.elements[`st.${i}.optional`]?.checked });
  return { ...draft, title: v("title").trim(), anchor: v("anchor").trim(), category: v("category"), stages: stages.length ? stages : ["Steps"], steps, criteria: v("criteria").trim() };
}
R.acts["sop-edit"] = (el) => {
  const st = H.state(), ref = el.dataset.ref;
  let draft, id = null;
  if (ref === "new") draft = { title: "", anchor: "Start", category: "other", stages: ["Before", "After"], steps: [{ id: "s1", title: "", stage: 0, offset: 0, minutes: 15 }] };
  else if (ref.startsWith("tpl:")) { const t = tplOf(ref.slice(4)); draft = { ...structuredClone(t), tpl: t.id, title: `${t.title} (mine)` }; delete draft.id; }
  else { const r = byId(st, "sop", ref); if (!r) return false; draft = structuredClone(r); id = r.id; }
  H.openPanel({ kind: "sop-edit", draft, id });
  return false;
};
R.acts["sop-add"] = () => { const p = H.panel(); const f = document.querySelector("#paneldlg form.sop-ed"); if (!p || !f) return false; p.draft = readEditor(f, p.draft); p.draft.steps.push({ id: `s${p.draft.steps.length + 1}`, title: "", stage: 0, offset: 0, minutes: 15 }); H.refreshPanel(); return false; };
R.acts["sop-rm"] = (el) => { const p = H.panel(); const f = document.querySelector("#paneldlg form.sop-ed"); if (!p || !f) return false; p.draft = readEditor(f, p.draft); p.draft.steps.splice(Number(el.dataset.i), 1); H.refreshPanel(); return false; };
R.forms["sop-save"] = (f) => {
  const p = H.panel(); if (!p) return false;
  const d = readEditor(f, p.draft);
  d.steps = d.steps.filter((x) => x.title);
  if (!d.title || !d.steps.length) { H.toast("A name and at least one step"); return false; }
  const rec = saveRecord("sop", { ...d, id: p.id || newId("so") });
  if (rec) { H.closePanel(); H.toast("Procedure saved"); }
  return false;
};
R.acts["sop-del"] = (el) => { if (!confirm("Delete this procedure? Runs already started are kept.")) return false; deleteRecord("sop", el.dataset.id); H.closePanel(); return false; };
R.quick.push({ id: "sop", label: "Start a procedure", icon: "list", dept: "time", act: "nav-procedures", words: "sop procedure checklist routine travel prep review renewal moving" });
R.acts["nav-procedures"] = () => { location.hash = "#/procedures"; return false; };
