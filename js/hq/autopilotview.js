/* ──────────────────────────────────────────────────────────────────────────
   Autopilot (#/autopilot). Sprint 08 built the engine (autopilot.js) and this
   page; Sprint 09 moved the doing to the server (server/jobs.mjs and
   server/autopilotsvc.mjs), so it works while every device is closed.

   This page shows what the engine found (computed here for speed, with the
   Inbox's bookings supplied by the server), each detector's level (Off,
   Observe, Propose, Auto), the server's engine state (last run, next run,
   pause, simulate, run now, dry run), and the history: every change with
   Undo, and every job run with its explanation.

   With your real data, applying a reviewed change and undoing go through the
   server, which writes the records and their history entry in one
   transaction. Sample data (sample mode, exploring) stays in this tab.
   ────────────────────────────────────────────────────────────────────────── */
import { R, H, list, byId, saveRecord, saveHQ, stamps } from "./registry.js";
import { hqOf, KINDS } from "./records.js";
import { proposals, DETECTORS, AP_DEPTS, levelOf, logOps, undoPatches, safeOps, opKey } from "./autopilot.js";
import { esc, icon, header, section, empty, money, shortDate, relDays, plural, timeText } from "./kit.js";

const KINDS_IN = ["txn", "bill", "trip", "reservation", "loan", "expense", "peer", "person", "doc", "task", "event", "account", "fgoal", "goal", "habit", "renewal", "purchase", "chore", "asset", "supply"];
const real = (st) => st && !st.demo && !st.explore;

/* ── what the server knows (engine state, job history, the Inbox's bookings) ── */
export const SRV = { status: null, runs: null, bookings: [], at: 0, loading: null, error: null };
export function loadServer({ force = false } = {}) {
  const st = H.state();
  if (!real(st)) return Promise.resolve(null);
  if (SRV.loading) return SRV.loading;
  if (!force && Date.now() - SRV.at < 60_000) return Promise.resolve(SRV);
  SRV.loading = Promise.all([
    H.api.automation().then((r) => { SRV.status = r; }),
    H.api.automationHistory().then((r) => { SRV.runs = r.runs; }),
    H.api.automationProposals().then((r) => { SRV.bookings = (r.mailBookings || []).map((p) => ({ key: p.key.replace(/^bookings:/, ""), title: p.title, sub: p.why, href: p.primary?.href })); }),
  ]).then(() => { SRV.at = Date.now(); SRV.error = null; memo = null; return SRV; })
    .catch((e) => { SRV.error = e.message; return SRV; })
    .finally(() => { SRV.loading = null; });
  return SRV.loading;
}

/** The engine's proposals for the records as they are (levels, Action Center dismissals and snoozes apply). */
let memo = null; // the records, settings and day the last answer was for (each save replaces the library object)
export function currentProposals(ctx, { all = false } = {}) {
  const st = ctx.state, hq = hqOf(st), cur = hq.wealth.currency;
  if (memo && memo.lib === st.library && memo.hq === st.hq && memo.today === ctx.today && memo.srv === SRV.at) return all ? memo.props : memo.visible;
  const notDupes = new Set(Object.keys(hq.actions.dismiss).filter((k) => k.startsWith("dupe:")).map((k) => k.slice(5)));
  const props = proposals({
    lists: Object.fromEntries(KINDS_IN.map((k) => [k, list(st, k)])), today: ctx.today, cur, rates: hq.wealth.fx || {},
    money: (n) => money(n, cur), date: shortDate, notDupes, hq, mailBookings: real(st) ? SRV.bookings : [],
    now: Date.now(), healthSync: real(st) && st.lastSync?.at ? { last: st.lastSync.at, source: st.lastSync.source } : null,
  });
  const k = ctx.today, a = hq.actions;
  const visible = props.filter((p) => !a.dismiss[`ap:${p.key}`] && !(a.snooze[`ap:${p.key}`] > k));
  memo = { lib: st.library, hq: st.hq, today: ctx.today, srv: SRV.at, props, visible };
  return all ? props : visible;
}

/** Records the server changed (applied or undone): take its copies, with their versions, without a reload. */
function adopt(items = [], log = null) {
  const s = H.state();
  const lib = { ...s.library };
  const logs = Array.isArray(log) ? log : log ? [log] : []; // a big batch comes back as several history entries
  for (const { kind, rec } of [...items, ...logs.map((l) => ({ kind: "autolog", rec: l }))]) {
    const key = `${kind}s`, cur = lib[key] || [];
    lib[key] = cur.some((r) => r.id === rec.id) ? cur.map((r) => (r.id === rec.id ? rec : r)) : [...cur, rec];
    if (rec.updatedAt) stamps.set(`${kind}:${rec.id}`, rec.updatedAt);
  }
  s.library = lib;
}

/* sample data only: the Sprint 08 way, in this tab (sample records are never sent) */
function applyLocal(det, ops, { title = "" } = {}) {
  const st = H.state();
  const entries = safeOps(ops).map((o) => ({ det, key: opKey(det, o), op: o }));
  const logged = logOps(entries, (k, id) => byId(st, k, id));
  if (!logged.length) return null;
  const by = new Map();
  for (const o of logged) { const k = `${o.kind}:${o.id}`; const e = by.get(k) || { kind: o.kind, id: o.id, patch: {} }; e.patch[o.field] = o.to === "" ? undefined : o.to; by.set(k, e); }
  for (const { kind, id, patch } of by.values()) { const rec = byId(H.state(), kind, id); if (rec) saveRecord(kind, { ...rec, ...patch }, { silent: true, quiet: true, by: "autopilot" }); }
  return saveRecord("autolog", { at: new Date().toISOString(), det, title: title || DETECTORS[det]?.label || det, auto: false, ops: logged }, { silent: true, quiet: true });
}
function undoLocal(id) {
  const st = H.state(), l = byId(st, "autolog", id);
  if (!l || l.undoneAt) return 0;
  const patches = undoPatches(l.ops, (k, rid) => byId(st, k, rid));
  for (const { kind, id: rid, patch } of patches) { const rec = byId(H.state(), kind, rid); if (rec) saveRecord(kind, { ...rec, ...patch }, { silent: true, quiet: true, by: "you" }); }
  saveRecord("autolog", { ...l, undoneAt: new Date().toISOString() }, { silent: true, quiet: true });
  return patches.length;
}

/** Apply a reviewed proposal (some of its changes, or, for duplicates, the pair you chose). Real data: on the server, atomically. */
async function apply(p, pick, { ops = null } = {}) {
  const st = H.state();
  if (!real(st)) { const l = applyLocal(p.det, ops || pick.map((i) => p.ops[i]).filter(Boolean), { title: p.title }); return l ? { n: l.ops.length, id: l.id, local: true } : { n: 0 }; }
  // the versions you reviewed: the server checks the write against them, so an edit made meanwhile isn't overwritten
  const revs = {};
  for (const o of ops || pick.map((i) => p.ops[i]).filter(Boolean)) { const rec = byId(st, o.kind, o.id); if (rec?.updatedAt) revs[`${o.kind}:${o.id}`] = rec.updatedAt; }
  const r = await H.api.automationApply(p.det, p.key, pick, ops, revs);
  adopt(r.items, r.logs || r.log);
  return { n: (r.logs || (r.log ? [r.log] : [])).reduce((a, l) => a + (l.ops?.length || 0), 0), id: r.log?.id, skipped: [...(r.skipped || []), ...(r.conflicts || [])] };
}
async function undo(id) {
  const st = H.state();
  if (!real(st) || String(id).startsWith("demo_")) return undoLocal(id);
  const r = await H.api.automationUndo(id);
  adopt(r.items, r.log);
  return r.restored;
}

/* ── the page ── */
const ago = (iso, today) => { if (!iso) return "never"; const d = String(iso).slice(0, 10); return d === today ? `today, ${timeText(new Date(iso).toTimeString().slice(0, 5))}` : relDays(d, today); };
const when = (ms, today) => (ms ? ago(new Date(ms).toISOString(), today) : "not scheduled");
const LEVEL_TXT = { off: ["Off", "Doesn't run"], observe: ["Observe", "Tells you what it noticed"], propose: ["Propose", "Offers a change for you to approve"], auto: ["Auto", "Makes the change itself (reversible)"] };

function propCard(p, { actions = true } = {}) {
  const d = DETECTORS[p.det] || {};
  const canApply = p.ops?.length && p.level !== "observe";
  return `<li class="ap-p" data-flip="ap:${esc(p.key)}" style="--ac:var(--a-${esc(p.dept)})">
    <span class="ap-i">${icon(p.ico)}</span>
    <div class="ap-b"><b>${esc(p.title)}</b><span>${esc(p.why)}</span>
      ${d.source || d.limits ? `<details class="ap-how"><summary>How Ash HQ knows</summary>${d.source ? `<p><b>From:</b> ${esc(d.source)}</p>` : ""}${d.limits ? `<p><b>Limits:</b> ${esc(d.limits)}</p>` : ""}</details>` : ""}</div>
    ${actions ? `<div class="ap-a">${canApply ? `<button type="button" class="btn sm primary" data-act="ap-review" data-key="${esc(p.key)}">Review ${p.ops.length > 1 ? `${p.ops.length} changes` : "the change"}</button>` : p.primary?.href ? `<a class="btn sm" href="${esc(p.primary.href)}">${esc(p.primary.label)}</a>` : p.primary?.act ? `<button type="button" class="btn sm" data-act="${esc(p.primary.act)}"${Object.entries(p.primary.data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}>${esc(p.primary.label)}</button>` : ""}
      <button type="button" class="btn sm ghost" data-act="ac-snooze" data-key="ap:${esc(p.key)}" data-days="7" title="Hide for a week">Not now</button></div>` : ""}
  </li>`;
}

function engineCard(ctx) {
  const st = ctx.state, hq = hqOf(st), a = hq.automation || {};
  if (!real(st)) return section("Background engine", `<p class="hint">With your own data, Autopilot runs on the server every half hour and after each sync, even with every device closed. Sample data only lives in this tab, so nothing runs in the background for it.</p>`, { ico: "bolt", id: "ap-engine" });
  const s = SRV.status, job = s?.jobs?.find((j) => j.id === "autopilot");
  const state = !s ? (SRV.error ? `<span class="ap-st bad">Couldn't reach the server: ${esc(SRV.error)}</span>` : `<span class="ap-st">Checking…</span>`)
    : a.paused ? `<span class="ap-st warn">${icon("pause")}Paused: nothing runs on its own</span>`
    : job?.failures ? `<span class="ap-st bad">${icon("shield")}Last run failed (${esc(job.lastError || "error")}); retrying ${esc(when(job.nextAt, ctx.today))}</span>`
    : `<span class="ap-st ok">${icon("check")}Running on the server${a.simulate ? " · simulating (changes nothing)" : ""}</span>`;
  const facts = job ? `<dl class="ap-facts">
      <div><dt>Last success</dt><dd>${esc(when(job.lastOkAt, ctx.today))}</dd></div>
      <div><dt>Next run</dt><dd>${esc(a.paused || job.paused ? "paused" : when(job.nextAt, ctx.today))}</dd></div>
      <div><dt>Also runs</dt><dd>after each sync</dd></div>
      <div><dt>Last result</dt><dd>${esc(job.lastSummary || "—")}</dd></div>
    </dl>` : "";
  return section("Background engine", `${state}${facts}
    <div class="ap-ctl">
      <button type="button" class="btn sm" data-act="ap-run" data-dry="1">${icon("spark")}<span>Dry run</span></button>
      <button type="button" class="btn sm" data-act="ap-run">${icon("play")}<span>Run now</span></button>
      <button type="button" class="btn sm ghost" data-act="ap-pause">${icon(a.paused ? "play" : "pause")}<span>${a.paused ? "Resume all" : "Pause all"}</span></button>
      <button type="button" class="btn sm ghost${a.simulate ? " on" : ""}" data-act="ap-simulate" aria-pressed="${!!a.simulate}">${icon("shield")}<span>${a.simulate ? "Stop simulating" : "Simulate"}</span></button>
    </div>
    <p class="hint small">Dry run and Simulate show what would change without changing anything. Only one server worker runs at a time; every change is saved together with its history, so there's never half a change.</p>`, { ico: "bolt", id: "ap-engine" });
}

function levelsCard(ctx) {
  const hq = hqOf(ctx.state);
  const groups = AP_DEPTS.map(([dept, label, ico]) => [dept, label, ico, Object.entries(DETECTORS).filter(([, d]) => d.dept === dept)]).filter((g) => g[3].length);
  return section("What Autopilot does, by department", `<div class="ap-depts">${groups.map(([dept, label, ico, dets]) => { const autos = dets.filter(([id]) => levelOf(hq, id) === "auto").length; return `<details class="ap-dept" style="--ac:var(--a-${esc(dept)}, var(--acc))"${autos ? " open" : ""}>
      <summary>${icon(ico)}<b>${esc(label)}</b><small>${plural(dets.length, "check")}${autos ? ` · ${autos} automatic` : ""}</small>${icon("chevd")}</summary>
      <ul>${dets.map(([id, d]) => { const lv = levelOf(hq, id); return `<li class="ap-det"><div><b>${esc(d.label)}</b><small>${esc(d.does)}</small></div>
        <div class="tabs hq-seg ap-lv" role="radiogroup" aria-label="${esc(d.label)}">${["off", "observe", "propose", "auto"].map((v) => { const dis = v === "auto" && !d.trustable; return `<button type="button" role="radio" aria-checked="${lv === v}" class="tab${lv === v ? " on" : ""}" data-act="ap-level" data-det="${esc(id)}" data-v="${v}"${dis ? ` disabled title="Only reversible organising of your own records can run by itself"` : ` title="${esc(LEVEL_TXT[v][1])}"`}>${LEVEL_TXT[v][0]}</button>`; }).join("")}</div></li>`; }).join("")}</ul>
    </details>`; }).join("")}</div>
    <p class="hint small"><b>Off</b> doesn't run. <b>Observe</b> tells you what it noticed. <b>Propose</b> offers a change for you to approve. <b>Auto</b> makes the change itself: only for reversible organising of your own records, never on unless you choose it, and each change can be undone.</p>`, { ico: "sliders", id: "ap-levels" });
}

function historyCard(ctx) {
  const st = ctx.state;
  const logs = list(st, "autolog", { archived: true }).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);
  const runs = real(st) ? (SRV.runs || []).slice(0, 20) : [];
  const changes = logs.length ? `<ul class="ap-log">${logs.map((l) => `<li class="${l.undoneAt ? "undone" : ""}">
      <details><summary><span class="ap-li">${icon(DETECTORS[l.det]?.ico || "bolt")}</span><span class="ap-lb"><b>${esc(l.title || l.det)}</b><small>${esc(ago(l.at, ctx.today))} · ${l.auto ? "by itself (you allowed it)" : "you applied it"} · ${plural((l.ops || []).length, "change")}${l.undoneAt ? " · undone" : ""}</small></span>${icon("chevd")}</summary>
        <ul class="ap-ops">${(l.ops || []).slice(0, 60).map((o) => { const rec = byId(st, o.kind, o.id); return `<li><span>${esc(rec?.merchant || rec?.title || rec?.name || KINDS[o.kind]?.label || o.kind)}${rec?.date ? ` · ${esc(shortDate(rec.date))}` : ""}</span><em>${esc(o.field === "billId" ? "linked to a bill" : o.field === "tripId" ? "linked to a trip" : o.field === "dupOf" ? "marked as a duplicate" : o.field)}: ${esc(o.from || "none")} → ${esc(o.field === "billId" ? byId(st, "bill", o.to)?.name || o.to : o.field === "tripId" ? byId(st, "trip", o.to)?.name || o.to : o.to || "none")}</em></li>`; }).join("")}</ul>
      </details>
      ${l.undoneAt ? `<span class="ap-undone">Undone</span>` : `<button type="button" class="btn sm" data-act="ap-undo" data-id="${esc(l.id)}">Undo</button>`}
    </li>`).join("")}</ul>` : `<p class="hint small">Nothing changed yet. Applied changes show here with what each field was before.</p>`;
  const runList = runs.length ? `<ul class="ap-runs">${runs.map((r) => `<li class="ap-run ${esc(r.status)}"><details><summary><span class="ap-rs">${esc({ ok: "Ran", dry: "Dry run", failed: "Failed", interrupted: "Interrupted" }[r.status] || r.status)}</span><span class="ap-lb"><b>${esc(r.summary || "")}</b><small>${esc(ago(new Date(r.finishedAt || r.startedAt).toISOString(), ctx.today))} · ${esc({ schedule: "on schedule", sync: "after a sync", manual: "you ran it", retry: "retry" }[r.trigger] || r.trigger)}${r.simulate ? " · simulated" : ""}</small></span>${icon("chevd")}</summary>
      ${(r.explain || []).length ? `<ul class="ap-why">${r.explain.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="hint small">No further detail.</p>`}</details></li>`).join("")}</ul>` : real(st) ? `<p class="hint small">No runs with results yet. Quiet runs (nothing to do) only update "Last success" above.</p>` : "";
  return section("History", `<h3 class="sub-h">Changes</h3>${changes}${real(st) ? `<h3 class="sub-h">Runs</h3>${runList}` : ""}`, { ico: "history", id: "ap-history" });
}

R.pages.autopilot = {
  title: "Autopilot",
  render: (ctx) => {
    const st = ctx.state;
    const props = currentProposals(ctx);
    const depts = [...new Set(props.map((p) => p.dept))];
    const f = ctx.params?.d && depts.includes(ctx.params.d) ? ctx.params.d : "";
    const shown = f ? props.filter((p) => p.dept === f) : props;
    const chips = depts.length > 1 ? `<div class="ap-chips" role="tablist">${[["", "All", props.length], ...AP_DEPTS.filter(([d]) => depts.includes(d)).map(([d, l]) => [d, l, props.filter((p) => p.dept === d).length])].map(([d, l, n]) => `<button type="button" role="tab" aria-selected="${f === d}" class="chip${f === d ? " on" : ""}" data-act="ap-filter" data-d="${esc(d)}">${esc(l)} <em>${n}</em></button>`).join("")}</div>` : "";
    return `${header(ctx, { title: "Autopilot", sub: "Ash HQ keeps looking across your records, even while every device is closed, and tells you the next step with its reason. Small changes inside Ash HQ can run by themselves once you allow them. Nothing is ever sent, bought, cancelled, booked, traded or moved." })}
      ${st.demo ? `<div class="banner sample" role="note"><span><b>Sample data.</b> Autopilot never changes sample records by itself; proposals here show what it would find.</span></div>` : ""}
      <div class="ap-grid">
        ${section(props.length ? `Suggestions · ${props.length}` : "Suggestions", `${chips}${shown.length ? `<ul class="ap-list" data-flip-list>${shown.map((p) => propCard(p)).join("")}</ul>` : empty({ ico: "check", title: "Nothing to suggest", text: "Suggestions appear when something in your records has a clear next step." })}`, { ico: "spark", id: "ap-sugg" })}
        <div class="ap-side">${engineCard(ctx)}</div>
      </div>
      ${levelsCard(ctx)}
      ${historyCard(ctx)}`;
  },
  // redraw only when fresh server data arrived (a cached answer would redraw, mount again, and loop)
  mount: () => { const before = SRV.at; loadServer().then(() => { if (SRV.at !== before && location.hash.startsWith("#/autopilot")) H.render(); }); },
};
R.counts = R.counts || {};
R.counts.apnav = (c) => { try { const n = currentProposals(c).length; return n ? String(n) : ""; } catch { return ""; } };

R.acts["ap-filter"] = (el) => { H.setRouteParams({ d: el.dataset.d || undefined }); return false; };

/* levels: Auto needs a separate, explicit yes (and the server asks you to confirm it's you) */
R.acts["ap-level"] = (el) => {
  const det = el.dataset.det, v = el.dataset.v, d = DETECTORS[det];
  if (!d) return false;
  const hq = hqOf(H.state());
  if (v === "auto") {
    if (!d.trustable) return false;
    const ok = window.confirm(`Let Autopilot "${d.label.toLowerCase()}" by itself?\n\n${d.does}\n\nIt runs on the server every half hour and after syncs, even while your devices are closed. Every change is listed in History and can be undone. You can turn this off at any time.`);
    if (!ok) return false;
  }
  const levels = { ...(hq.autopilot?.levels || {}), [det]: v };
  const trust = { ...(hq.autopilot?.trust || {}) };
  if (v !== "auto") delete trust[det];
  saveHQ({ ...hq, autopilot: { ...hq.autopilot, levels, trust } });
  H.toast(`${d.label}: ${LEVEL_TXT[v][0]}`);
  return false;
};

/* engine controls */
R.acts["ap-run"] = (el) => {
  if (!real(H.state())) { H.toast("Sample data only lives in this tab; nothing runs on the server for it."); return false; }
  const dry = !!el.dataset.dry;
  H.toast(dry ? "Working out what would change…" : "Running…");
  H.api.automationRun("autopilot", dry).then((r) => {
    H.toast(r.status === "failed" ? `Failed: ${r.summary}` : r.status === "busy" ? "Already running" : r.summary || "Done");
    if (!dry && r.changes) return H.refresh?.();
    return null;
  }).catch((e) => H.toast(e.message)).finally(() => loadServer({ force: true }).then(() => H.render()));
  return false;
};
R.acts["ap-pause"] = () => {
  const hq = hqOf(H.state()), a = hq.automation || {};
  saveHQ({ ...hq, automation: { ...a, paused: !a.paused } });
  H.toast(a.paused ? "Resumed: Autopilot runs on schedule again" : "Paused: nothing runs on its own until you resume");
  setTimeout(() => loadServer({ force: true }).then(() => H.render()), 600);
  return false;
};
R.acts["ap-simulate"] = () => {
  const hq = hqOf(H.state()), a = hq.automation || {};
  saveHQ({ ...hq, automation: { ...a, simulate: !a.simulate } });
  H.toast(a.simulate ? "Simulation off: allowed changes are made again" : "Simulating: automatic runs only record what they would do");
  return false;
};

/* review a proposal's changes, tick the ones you want, apply */
R.acts["ap-review"] = (el) => {
  const p = currentProposals(H.ctx(), { all: true }).find((x) => x.key === el.dataset.key);
  if (!p) { H.toast("That suggestion has changed; here's the latest"); return false; }
  H.openPanel({ kind: "apreview", key: p.key, wide: true });
  return false;
};
R.panels.apreview = (ctx, panel) => {
  const p = currentProposals(ctx, { all: true }).find((x) => x.key === panel.key);
  if (!p) return `<div class="panelbody"><p class="hint">That suggestion isn't there any more.</p><footer><button type="button" class="btn" data-close>Close</button></footer></div>`;
  const d = DETECTORS[p.det], lv = levelOf(hqOf(ctx.state), p.det);
  return `<form class="rse" data-form="ap-apply" data-key="${esc(p.key)}">
    <header class="rse-h"><div><div class="eyebrow">Autopilot · ${esc(d.label)}</div><h2>${esc(p.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">${esc(p.why)}</p>
    ${d.limits ? `<p class="hint small"><b>Limits:</b> ${esc(d.limits)}</p>` : ""}
    <ul class="ap-pick">${p.ops.map((o, i) => `<li><label class="chk"><input type="checkbox" name="op" value="${i}" checked><i></i><span>${esc(o.label || `${o.kind} ${o.id}`)}</span></label></li>`).join("")}</ul>
    ${d.trustable && lv !== "auto" ? `<p class="hint small">To let this run by itself, set it to <b>Auto</b> under "What Autopilot does" on this page. It asks you to confirm separately.</p>` : ""}
    <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Apply</button></footer>
  </form>`;
};
R.forms["ap-apply"] = (f) => {
  const p = currentProposals(H.ctx(), { all: true }).find((x) => x.key === f.dataset.key);
  if (!p) { H.closePanel(); return; }
  const pick = [...f.querySelectorAll('input[name="op"]:checked')].map((x) => Number(x.value));
  H.closePanel();
  if (!pick.length) { H.toast("Nothing to change"); return; }
  apply(p, pick).then((r) => {
    memo = null; H.render();
    if (r.n) H.toast(`Applied ${plural(r.n, "change")}${r.skipped?.length ? ` (${r.skipped.length} left as you have it)` : ""}`, { label: "Undo", run: () => undo(r.id).then(() => { memo = null; H.render(); H.toast("Undone"); }) });
    else H.toast(r.skipped?.length ? r.skipped[0].why : "Nothing to change");
  }).catch((e) => H.toast(e.message));
};
R.acts["ap-undo"] = (el) => { undo(el.dataset.id).then((n) => { memo = null; H.render(); H.toast(n ? `Undone (${plural(n, "record")} put back)` : "Nothing to undo: those records have changed since"); }).catch((e) => H.toast(e.message)); return false; };

/* possible duplicates: mark one as a copy (kept, not counted twice), or say they're both real */
R.acts["ap-dupes"] = () => { H.openPanel({ kind: "apdupes", wide: true }); return false; };
R.panels.apdupes = (ctx) => {
  const p = currentProposals(ctx, { all: true }).find((x) => x.det === "dupes");
  const st = ctx.state, cur = hqOf(st).wealth.currency;
  const pairs = (p?.key.slice(6).split(",") || []).map((s) => s.split("~").map((id) => byId(st, "txn", id))).filter(([a, b]) => a && b);
  const acct = (id) => byId(st, "account", id)?.name || "No account";
  return `<div class="panelbody rse">
    <header class="rse-h"><div><div class="eyebrow">Autopilot</div><h2>Possible duplicates</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">Same account, amount and merchant, a day apart at most. Marking one as a copy keeps it, but it isn't counted twice in spending. Nothing is deleted.</p>
    ${pairs.length ? `<ul class="ap-dupes">${pairs.map(([a, b]) => `<li><div class="ap-dp">${[a, b].map((t) => `<span><b>${esc(t.merchant || "Transaction")}</b><small>${esc(shortDate(t.date))} · ${esc(acct(t.accountId))}${t.importId ? " · imported" : ""}</small><em>${money(t.amount, cur)}</em></span>`).join("")}</div>
      <div class="ap-a"><button type="button" class="btn sm primary" data-act="ap-dupe" data-a="${esc(a.id)}" data-b="${esc(b.id)}">Mark the second as a copy</button><button type="button" class="btn sm ghost" data-act="ac-dismiss" data-key="dupe:${esc(a.id)}~${esc(b.id)}">Both are real</button></div></li>`).join("")}</ul>` : `<p class="hint">No possible duplicates right now.</p>`}
    <footer class="rse-f"><button type="button" class="btn" data-close>Done</button></footer></div>`;
};
R.acts["ap-dupe"] = (el) => {
  const p = currentProposals(H.ctx(), { all: true }).find((x) => x.det === "dupes");
  if (!p) { H.toast("That suggestion has changed"); return false; }
  const op = { kind: "txn", id: el.dataset.b, set: { dupOf: el.dataset.a } };
  apply({ ...p, title: "Marked a duplicate transaction" }, [], { ops: [op] }).then((r) => {
    memo = null; H.render();
    if (r.n) H.toast("Marked as a copy: kept, not counted twice", { label: "Undo", run: () => undo(r.id).then(() => { memo = null; H.render(); }) });
    else H.toast("Couldn't mark it: the suggestion has changed");
  }).catch((e) => H.toast(e.message));
  return false;
};
