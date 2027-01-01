/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10 §28 (built in Sprint 11): life modes, the switcher.
   The sidebar's Modes button (and "Switch life mode" in quick add and ⌘K)
   opens a sheet of modes; pick one now, until tomorrow, or until you turn
   it off, and change what each does (which notifications come through,
   its quick actions, which departments come first). The Overview shows
   the active mode, or a suggestion from your records with its reason,
   which you can take or set aside for the day. Nothing is switched on for
   you, and navigation never changes. Logic in modes.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon } from "./kit.js";
import { R, H, list, saveHQ } from "./registry.js";
import { hqOf, DEPT_IDS } from "./records.js";
import { DEPARTMENTS } from "./depts.js";
import { segmented } from "./ix.js";
import { MODES, NOTIFY_LABEL, activeMode, suggestModes } from "./modes.js";
import { addDays, weekdayOf, dayMinutes } from "./recur.js";

const deptName = (id) => DEPARTMENTS.find((d) => d.id === id)?.name || id;
const saveModes = (patch) => { const hq = hqOf(H.state()); saveHQ({ ...hq, modes: { ...hq.modes, ...patch } }); };

function suggestions(ctx) {
  const st = ctx.state, hq = hqOf(st);
  if (hq.modes.suggest === false) return [];
  const now = new Date();
  return suggestModes(hq, { trips: list(st, "trip"), events: list(st, "event"), today: ctx.today, minutes: now.getHours() * 60 + now.getMinutes(), weekday: weekdayOf(ctx.today), workDays: hq.time.workDays, workStart: hq.time.workStart, workEnd: hq.time.workEnd, reviewDay: 0 });
}

R.panels.modes = (ctx, p) => {
  const hq = hqOf(ctx.state), cur = activeMode(hq, ctx.today), pick = p.pick || cur?.id || null;
  const m = pick ? { ...MODES[pick], ...(hq.modes.custom?.[pick] || {}) } : null;
  const sug = suggestions(ctx);
  return `<div class="qk rev mdx"><header><div><div class="eyebrow">Life modes</div><h2>${cur ? `${esc(cur.label)} mode is on` : "Switch a mode on"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint small">A mode changes what comes first and which notifications come through now. The rest wait in the digest, and your navigation stays the same.</p>
    ${sug.length && !cur ? `<p class="mdx-sug">${icon("spark")} ${sug.map((x) => `<button type="button" class="srcchip" data-act="mode-pick" data-m="${x.id}">${esc(MODES[x.id].label)} <small>${esc(x.why)}</small></button>`).join(" ")}</p>` : ""}
    <div class="mdx-tiles" role="radiogroup" aria-label="Modes">${Object.entries(MODES).map(([id, x]) => `<button type="button" class="mdx-t${pick === id ? " sel" : ""}${cur?.id === id ? " on" : ""}" role="radio" aria-checked="${pick === id}" data-act="mode-pick" data-m="${id}" style="--acc:var(--a-${x.accent})"><span class="mdx-i">${icon(x.icon)}</span><b>${esc(x.label)}</b><small>${esc(x.blurb)}</small></button>`).join("")}</div>
    ${m ? `<div class="mdx-cfg">
        <h3>${esc(m.label)}</h3>
        ${segmented({ name: "mode-notify", value: m.notify, options: [["all", "Everything"], ["important", "Important"], ["critical", "Urgent only"]], label: "Notifications now", hint: NOTIFY_LABEL[m.notify], size: "sm" })}
        <div class="kxf"><span class="kxf-l">First on the Overview</span><div class="mdx-chips">${DEPT_IDS.filter((d) => d !== "overview").map((d) => `<label class="kx-chip"><input type="checkbox" data-mode-focus="${d}"${(m.focus || []).includes(d) ? " checked" : ""}><span>${esc(deptName(d))}</span></label>`).join("")}</div></div>
        <div class="kxf"><span class="kxf-l">Quick actions first</span><div class="mdx-chips">${R.quick.map((q) => `<label class="kx-chip"><input type="checkbox" data-mode-quick="${q.id}"${(m.quick || []).includes(q.id) ? " checked" : ""}><span>${esc(q.label)}</span></label>`).join("")}</div></div>
      </div>` : ""}
    <div class="med-acts">${cur ? `<button type="button" class="btn ghost" data-act="mode-off">Turn ${esc(cur.label)} off</button>` : ""}${pick && cur?.id !== pick ? `<button type="button" class="btn" data-act="mode-on" data-m="${pick}" data-u="today">Until tomorrow</button><button type="button" class="btn primary" data-act="mode-on" data-m="${pick}" data-u="">${icon("check")}<span>Turn on</span></button>` : ""}</div>
    <label class="kx-tog sm mdx-auto"><input type="checkbox" role="switch" data-act-change="mode-suggest"${hq.modes.suggest !== false ? " checked" : ""}><i></i><span><b>Suggest a mode</b><small>From your trips, calendar and the time of day. Never switched on for you.</small></span></label>
  </div>`;
};
R.acts["mode-open"] = () => { H.openPanel({ kind: "modes", pick: null }); return false; };
R.acts["mode-pick"] = (el) => { const p = H.panel(); if (p?.kind === "modes") { p.pick = el.dataset.m; H.refreshPanel(); } else H.openPanel({ kind: "modes", pick: el.dataset.m }); return false; };
R.acts["mode-on"] = (el) => {
  const id = el.dataset.m; if (!MODES[id]) return false;
  saveModes({ active: id, since: new Date().toISOString(), until: el.dataset.u === "today" ? H.ctx().today : null });
  H.closePanel?.(); H.toast(`${MODES[id].label} mode on${el.dataset.u === "today" ? " until tomorrow" : ""}`, { label: "Undo", run: () => saveModes({ active: null, since: null, until: null }) });
  return false;
};
R.acts["mode-off"] = () => { const m = activeMode(hqOf(H.state()), H.ctx().today); saveModes({ active: null, since: null, until: null }); H.closePanel?.(); if (m) H.toast(`${m.label} mode off`); return false; };
R.acts["mode-suggest"] = (el) => { saveModes({ suggest: !!el.checked }); return false; };
R.acts["mode-later"] = (el) => { const hq = hqOf(H.state()); saveModes({ dismissed: { ...(hq.modes.dismissed || {}), [el.dataset.m]: H.ctx().today } }); return false; };
// changes to a mode's settings save as you tick
document.addEventListener("change", (e) => {
  const p = H?.panel?.(); if (p?.kind !== "modes") return;
  const hq = hqOf(H.state()), cur = activeMode(hq, H.ctx().today), id = p.pick || cur?.id; if (!id) return;
  const c = { ...MODES[id], ...(hq.modes.custom?.[id] || {}) };
  const next = { notify: c.notify, focus: [...(c.focus || [])], quick: [...(c.quick || [])] };
  if (e.target.name === "mode-notify") next.notify = e.target.value;
  else if (e.target.dataset.modeFocus) { const d = e.target.dataset.modeFocus; next.focus = e.target.checked ? [...next.focus, d] : next.focus.filter((x) => x !== d); }
  else if (e.target.dataset.modeQuick) { const q = e.target.dataset.modeQuick; next.quick = e.target.checked ? [...next.quick, q].slice(0, 8) : next.quick.filter((x) => x !== q); }
  else return;
  saveModes({ custom: { ...(hq.modes.custom || {}), [id]: next } });
  H.refreshPanel();
});

/* ── the Overview: the active mode, or one suggestion with its reason ── */
R.ovContext.push({
  id: "mode", covers: [],
  render: (ctx) => {
    const hq = hqOf(ctx.state), m = activeMode(hq, ctx.today);
    if (m) return `<section class="card ovc-mode" style="--acc:var(--a-${m.accent})"><span class="ovc-i" aria-hidden="true">${icon(m.icon)}</span><span class="ovc-t"><small>${esc(m.label)} mode${m.until ? ` until tomorrow` : ""}</small><b>${esc(NOTIFY_LABEL[m.notify])}</b></span><span class="ovc-a"><button type="button" class="btn sm ghost" data-act="mode-open">Change</button><button type="button" class="btn sm" data-act="mode-off">Turn off</button></span></section>`;
    const s = suggestions(ctx)[0];
    if (!s) return "";
    const x = MODES[s.id];
    return `<section class="card ovc-mode sug" style="--acc:var(--a-${x.accent})"><span class="ovc-i" aria-hidden="true">${icon(x.icon)}</span><span class="ovc-t"><small>${esc(s.why)}</small><b>Switch to ${esc(x.label)} mode?</b></span><span class="ovc-a"><button type="button" class="btn sm primary" data-act="mode-on" data-m="${s.id}" data-u="">Turn on</button><button type="button" class="btn sm ghost" data-act="mode-later" data-m="${s.id}">Not today</button></span></section>`;
  },
});
R.quick.push({ id: "mode", label: "Switch life mode", icon: "layers", dept: "overview", act: "mode-open", words: "mode work travel gym social vacation evening shopping learning review focus" });
