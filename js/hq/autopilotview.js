/* ──────────────────────────────────────────────────────────────────────────
   Sprint 08: Autopilot (#/autopilot). What the engine (autopilot.js) found,
   what runs by itself (only what you trusted), and everything it changed,
   with Undo. Proposals also appear in the Action Center.

   Trusted changes run after a draw of your real data (never sample data or
   exploring), at most once a minute, and each change at most once ever.
   ────────────────────────────────────────────────────────────────────────── */
import { R, H, list, byId, saveRecord, saveHQ } from "./registry.js";
import { hqOf } from "./records.js";
import { proposals, DETECTORS, planRun, logOps, undoPatches, safeOps, opKey } from "./autopilot.js";
import { esc, icon, header, section, empty, money, shortDate, relDays, plural } from "./kit.js";
import { toggle } from "./ix.js";

const KINDS_IN = ["txn", "bill", "trip", "reservation", "loan", "expense", "peer", "person", "doc", "task", "event"];
const real = (st) => st && !st.demo && !st.explore;

/** The engine's proposals for the records as they are (Action Center dismissals and snoozes apply). */
let memo = null; // the records, settings and day the last answer was for (each save replaces the library object)
export function currentProposals(ctx, { all = false } = {}) {
  const st = ctx.state, hq = hqOf(st), cur = hq.wealth.currency;
  if (memo && memo.lib === st.library && memo.hq === st.hq && memo.today === ctx.today) return all ? memo.props : memo.visible;
  const notDupes = new Set(Object.keys(hq.actions.dismiss).filter((k) => k.startsWith("dupe:")).map((k) => k.slice(5)));
  const props = proposals({
    lists: Object.fromEntries(KINDS_IN.map((k) => [k, list(st, k)])), today: ctx.today, cur, rates: hq.wealth.fx || {},
    money: (n) => money(n, cur), date: shortDate, notDupes,
  });
  const k = ctx.today, a = hq.actions;
  const visible = props.filter((p) => !a.dismiss[`ap:${p.key}`] && !(a.snooze[`ap:${p.key}`] > k));
  memo = { lib: st.library, hq: st.hq, today: ctx.today, props, visible };
  return all ? props : visible;
}
/** Every op key ever applied (undone or not), so nothing is re-applied after an undo. */
const appliedKeys = (st) => new Set(list(st, "autolog", { archived: true }).flatMap((l) => (l.ops || []).map((o) => o.key).filter(Boolean)));

/** Apply ops now, log them with what each field was, and return the log record (or null if nothing changed). */
function applyOps(det, ops, { auto = false, title = "" } = {}) {
  const st = H.state();
  const entries = safeOps(ops).map((o) => ({ det, key: opKey(det, o), op: o }));
  const logged = logOps(entries, (k, id) => byId(st, k, id));
  if (!logged.length) return null;
  const by = new Map();
  for (const o of logged) { const k = `${o.kind}:${o.id}`; const e = by.get(k) || { kind: o.kind, id: o.id, patch: {} }; e.patch[o.field] = o.to === "" ? undefined : o.to; by.set(k, e); }
  for (const { kind, id, patch } of by.values()) { const rec = byId(H.state(), kind, id); if (rec) saveRecord(kind, { ...rec, ...patch }, { silent: true, quiet: true, by: "autopilot" }); }
  return saveRecord("autolog", { at: new Date().toISOString(), det, title: title || DETECTORS[det]?.label || det, auto, ops: logged }, { silent: true, quiet: true });
}
function undoLog(id) {
  const st = H.state(), l = byId(st, "autolog", id);
  if (!l || l.undoneAt) return 0;
  const patches = undoPatches(l.ops, (k, rid) => byId(st, k, rid));
  for (const { kind, id: rid, patch } of patches) { const rec = byId(H.state(), kind, rid); if (rec) saveRecord(kind, { ...rec, ...patch }, { silent: true, quiet: true, by: "you" }); }
  saveRecord("autolog", { ...l, undoneAt: new Date().toISOString() }, { silent: true, quiet: true });
  return patches.length;
}

/* ── the trusted runner: after a draw of real data, at most once a minute ── */
let lastRun = 0;
R.onDraw = R.onDraw || [];
R.onDraw.push((ctx) => {
  const st = ctx.state, trust = hqOf(st).autopilot?.trust || {};
  if (!real(st) || !Object.values(trust).some(Boolean) || Date.now() - lastRun < 60_000) return;
  lastRun = Date.now();
  const plan = planRun(currentProposals(ctx, { all: true }), { trust, applied: appliedKeys(st) });
  if (!plan.length) return;
  const byDet = new Map();
  for (const e of plan) (byDet.get(e.det) || byDet.set(e.det, []).get(e.det)).push(e.op);
  let n = 0;
  for (const [det, ops] of byDet) { const l = applyOps(det, ops, { auto: true, title: DETECTORS[det].label }); if (l) n += l.ops.length; }
  if (n) { setTimeout(() => H.render(), 0); H.toast(`Autopilot made ${plural(n, "change")} you allowed`, { label: "Review", run: () => { location.hash = "#/autopilot"; } }); }
});

/* ── the page ── */
const ago = (iso, today) => { const d = iso.slice(0, 10); return d === today ? `today, ${new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : relDays(d, today); };
function propCard(p, { actions = true } = {}) {
  const canApply = p.ops?.length;
  return `<li class="ap-p" data-flip="ap:${esc(p.key)}" style="--ac:var(--a-${esc(p.dept)})">
    <span class="ap-i">${icon(p.ico)}</span>
    <div class="ap-b"><b>${esc(p.title)}</b><span>${esc(p.why)}</span></div>
    ${actions ? `<div class="ap-a">${canApply ? `<button type="button" class="btn sm primary" data-act="ap-review" data-key="${esc(p.key)}">Review ${p.ops.length > 1 ? `${p.ops.length} changes` : "the change"}</button>` : p.primary?.href ? `<a class="btn sm" href="${esc(p.primary.href)}">${esc(p.primary.label)}</a>` : p.primary?.act ? `<button type="button" class="btn sm" data-act="${esc(p.primary.act)}"${Object.entries(p.primary.data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}>${esc(p.primary.label)}</button>` : ""}
      <button type="button" class="btn sm ghost" data-act="ac-snooze" data-key="ap:${esc(p.key)}" data-days="7" title="Hide for a week">Not now</button></div>` : ""}
  </li>`;
}
R.pages.autopilot = {
  title: "Autopilot",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), trust = hq.autopilot?.trust || {};
    const props = currentProposals(ctx);
    const logs = list(st, "autolog", { archived: true }).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);
    const trustable = Object.entries(DETECTORS).filter(([, d]) => d.trustable), asks = Object.entries(DETECTORS).filter(([, d]) => !d.trustable);
    return `${header(ctx, { title: "Autopilot", sub: "Ash HQ looks across your records and proposes the next step, with the reason. Small changes inside Ash HQ can run by themselves once you trust them. Nothing is ever sent, bought, cancelled, booked or moved." })}
      ${st.demo ? `<div class="banner sample" role="note"><span><b>Sample data.</b> Autopilot never changes sample records by itself; proposals here show what it would find.</span></div>` : ""}
      <div class="ap-grid">
        ${section(props.length ? `Suggestions · ${props.length}` : "Suggestions", props.length ? `<ul class="ap-list" data-flip-list>${props.map((p) => propCard(p)).join("")}</ul>` : empty({ ico: "check", title: "Nothing to suggest", text: "Suggestions appear when something in your records has a clear next step." }), { ico: "spark", id: "ap-sugg" })}
        <div class="ap-side">
          ${section("Runs by itself, if you allow it", `<div class="ap-trust">${trustable.map(([id, d]) => `<form data-form="ap-trust" class="ap-t">${toggle({ name: id, checked: !!trust[id], label: d.label, hint: esc(d.does) })}</form>`).join("")}</div><p class="hint small">Off until you switch one on. Each change is logged below and can be undone; an undone change is never made again.</p>`, { ico: "bolt" })}
          ${section("Always asks you", `<ul class="ap-asks">${asks.map(([, d]) => `<li>${icon(d.ico)}<span><b>${esc(d.label)}</b><small>${esc(d.does)}</small></span></li>`).join("")}</ul>`, { ico: "shield" })}
        </div>
      </div>
      ${section("History", logs.length ? `<ul class="ap-log">${logs.map((l) => `<li class="${l.undoneAt ? "undone" : ""}">
          <details><summary><span class="ap-li">${icon(DETECTORS[l.det]?.ico || "bolt")}</span><span class="ap-lb"><b>${esc(l.title || l.det)}</b><small>${esc(ago(l.at, ctx.today))} · ${l.auto ? "by itself (you allowed it)" : "you applied it"} · ${plural((l.ops || []).length, "change")}${l.undoneAt ? " · undone" : ""}</small></span>${icon("chevd")}</summary>
            <ul class="ap-ops">${(l.ops || []).slice(0, 60).map((o) => { const rec = byId(st, o.kind, o.id); return `<li><span>${esc(rec?.merchant || rec?.title || rec?.name || o.kind)}${rec?.date ? ` · ${esc(shortDate(rec.date))}` : ""}</span><em>${esc(o.field === "billId" ? "linked to a bill" : o.field === "tripId" ? "linked to a trip" : o.field === "dupOf" ? "marked as a duplicate" : o.field)}: ${esc(o.from || "none")} → ${esc(o.field === "billId" ? byId(st, "bill", o.to)?.name || o.to : o.field === "tripId" ? byId(st, "trip", o.to)?.name || o.to : o.to || "none")}</em></li>`; }).join("")}</ul>
          </details>
          ${l.undoneAt ? `<span class="ap-undone">Undone</span>` : `<button type="button" class="btn sm" data-act="ap-undo" data-id="${esc(l.id)}">Undo</button>`}
        </li>`).join("")}</ul>` : `<p class="hint small">Nothing changed yet. Applied changes show here with what each field was before.</p>`, { ico: "history" })}`;
  },
};
R.counts = R.counts || {};
R.counts.apnav = (c) => { try { const n = currentProposals(c).length; return n ? String(n) : ""; } catch { return ""; } };

R.forms["ap-trust"] = (f) => {
  const hq = hqOf(H.state());
  const input = f.querySelector("input[type=checkbox]");
  const trust = { ...(hq.autopilot?.trust || {}), [input.name]: input.checked };
  saveHQ({ ...hq, autopilot: { ...hq.autopilot, trust } });
  H.toast(input.checked ? `Autopilot will ${DETECTORS[input.name].label.toLowerCase()} by itself` : "Turned off: it will ask you first");
};
// switches save as you flip them
document.addEventListener("change", (e) => { const f = e.target.closest?.('form[data-form="ap-trust"]'); if (f) R.forms["ap-trust"](f); });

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
  const d = DETECTORS[p.det], trust = hqOf(ctx.state).autopilot?.trust || {};
  return `<form class="rse" data-form="ap-apply" data-key="${esc(p.key)}">
    <header class="rse-h"><div><div class="eyebrow">Autopilot · ${esc(d.label)}</div><h2>${esc(p.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">${esc(p.why)}</p>
    <ul class="ap-pick">${p.ops.map((o, i) => `<li><label class="chk"><input type="checkbox" name="op" value="${i}" checked><i></i><span>${esc(o.label || `${o.kind} ${o.id}`)}</span></label></li>`).join("")}</ul>
    ${d.trustable && !trust[p.det] ? `<label class="kx-tog"><input type="checkbox" role="switch" name="trust"><i aria-hidden="true"></i><span><b>Do this by itself from now on</b><small>${esc(d.does)} You can turn it off, and undo any change, on the Autopilot page.</small></span></label>` : ""}
    <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Apply</button></footer>
  </form>`;
};
R.forms["ap-apply"] = (f) => {
  const p = currentProposals(H.ctx(), { all: true }).find((x) => x.key === f.dataset.key);
  if (!p) { H.closePanel(); return; }
  const picked = [...f.querySelectorAll('input[name="op"]:checked')].map((x) => p.ops[Number(x.value)]).filter(Boolean);
  if (f.elements.trust?.checked) { const hq = hqOf(H.state()); saveHQ({ ...hq, autopilot: { ...hq.autopilot, trust: { ...(hq.autopilot?.trust || {}), [p.det]: true } } }); }
  const l = picked.length ? applyOps(p.det, picked, { title: p.title }) : null;
  H.closePanel(); H.render();
  if (l) H.toast(`Applied ${plural(l.ops.length, "change")}`, { label: "Undo", run: () => { undoLog(l.id); H.render(); H.toast("Undone"); } });
  else H.toast("Nothing to change");
};
R.acts["ap-undo"] = (el) => { const n = undoLog(el.dataset.id); H.render(); H.toast(n ? `Undone (${plural(n, "record")} put back)` : "Nothing to undo: those records have changed since"); return false; };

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
  const l = applyOps("dupes", [{ kind: "txn", id: el.dataset.b, set: { dupOf: el.dataset.a } }], { title: "Marked a duplicate transaction" });
  if (l) H.toast("Marked as a copy: kept, not counted twice", { label: "Undo", run: () => { undoLog(l.id); H.render(); } });
  H.render();
  return false;
};
