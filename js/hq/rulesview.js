/* ──────────────────────────────────────────────────────────────────────────
   Rules (#/rules): your automations. WHEN something arrives, IF it matches,
   THEN a few small things happen. The editor says the rule back in a plain
   sentence, tests it on recent items without changing anything, and keeps
   anything that would change another service behind its own tick.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays } from "./kit.js";
import { R, H, list, byId, saveRecord, deleteRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { TRIGGERS, OPS, opsFor, ACTIONS, cleanRule, describe, externalActs, TEMPLATES, MAX_CONDS, MAX_ACTS, EVERY, scheduleText } from "./rules.js";
import { MAIL_CATS } from "./mail.js";

const logs = new Map(); // rule id → recent runs (loaded when the page shows)
async function loadLog(id) {
  try { const r = await H.api.ruleLog(id); logs.set(id, r.rows || []); } catch { logs.set(id, []); }
}

const nameOf = (c) => (typeof c === "string" ? c : c?.name || "");
const catOpts = (trigger, ctx) => (trigger === "mail" ? MAIL_CATS.filter((c) => c.id !== "spam").map((c) => [c.id, c.name]) : trigger === "txn" ? [...hqOf(ctx.state).wealth.spend, ...hqOf(ctx.state).wealth.income].map((c) => [nameOf(c), nameOf(c)]) : hqOf(ctx.state).time.categories.map((c) => [nameOf(c), nameOf(c)]));

function ruleCard(r, ctx) {
  const ext = externalActs(cleanRule(r));
  const runs = logs.get(r.id);
  const last = runs?.[0];
  return `<article class="card ru${r.on ? " on" : ""}${r.paused ? " paused" : ""}">
    <header class="ru-h">
      <div><b>${esc(r.name)}</b><span class="ru-t">${esc(TRIGGERS[r.trigger]?.label || "")}</span></div>
      <button type="button" class="switch${r.on && !r.paused ? " on" : ""}" role="switch" aria-checked="${!!(r.on && !r.paused)}" aria-label="${r.on ? "Turn off" : "Turn on"} ${esc(r.name)}" data-act="ru-toggle" data-id="${esc(r.id)}"><i></i></button>
    </header>
    <p class="ru-say">${esc(describe(r))}</p>
    ${r.paused ? `<p class="ru-warn">${icon("pause")}${esc(r.paused)}</p>` : ""}
    ${ext.length ? `<p class="ru-ext ${r.external ? "ok" : ""}">${icon(r.external ? "shield" : "lock")}${r.external ? "Allowed to change Gmail (archive, mark read, star) where the account permits it." : "Its Gmail steps are skipped until you allow them in the rule."}</p>` : ""}
    <p class="ru-meta">${r.on && !r.paused ? (r.since ? `On since ${esc(shortDate(r.since.slice(0, 10)))}: only items from then on` : "On: acts on what arrives from now") : "Off"}${last ? ` · last ran ${esc(relDays(last.at.slice(0, 10), ctx.today))} on “${esc(last.label)}”` : runs ? " · hasn't run yet" : ""}</p>
    ${(() => { const rows = runs || []; const pend = rows.filter((x) => x.review === "pending"); const ok = rows.reduce((a, x) => a + (x.actions || []).filter((s2) => s2.ok).length, 0), failed = rows.reduce((a, x) => a + (x.actions || []).filter((s2) => !s2.ok && s2.note && !/^Skipped|Waiting|Kept/.test(s2.note)).length, 0), skipped = rows.filter((x) => x.review === "skipped").length;
      return `${pend.length ? `<ul class="ru-rev">${pend.slice(0, 5).map((x) => `<li><span><b>${esc(x.label)}</b><small>Waiting for your OK: ${esc((x.actions || []).map((a) => a.type === "task.create" ? `task “${a.value}”` : a.type === "notify" ? "a notification" : a.type).join(", "))}</small></span><button type="button" class="btn sm primary" data-act="ru-decide" data-id="${esc(`${x.rule}:${x.kind}:${x.item}`)}" data-rule="${esc(r.id)}" data-v="approve">Approve</button><button type="button" class="btn sm ghost" data-act="ru-decide" data-id="${esc(`${x.rule}:${x.kind}:${x.item}`)}" data-rule="${esc(r.id)}" data-v="skip">Skip</button></li>`).join("")}</ul>` : ""}
      ${rows.length ? `<p class="ru-eff">${icon("chart")} Recent runs: ${plural(rows.length, "match", "matches")} · ${plural(ok, "step")} done${failed ? ` · ${plural(failed, "failure")}` : ""}${skipped ? ` · ${skipped} skipped by you` : ""}${r.trigger === "schedule" ? ` · runs ${esc(scheduleText(cleanRule(r)))}` : ""}</p>` : r.trigger === "schedule" && r.on ? `<p class="ru-eff">${icon("calendar")} Runs ${esc(scheduleText(cleanRule(r)))}</p>` : ""}`; })()}
    <div class="ru-a"><button type="button" class="btn sm" data-act="ru-edit" data-id="${esc(r.id)}">${icon("edit")}<span>Edit</span></button><button type="button" class="btn sm ghost" data-act="ru-log" data-id="${esc(r.id)}">${icon("history")}<span>History</span></button><button type="button" class="btn sm ghost" data-act="ru-back" data-id="${esc(r.id)}">Apply to older items…</button></div>
  </article>`;
}

R.pages.rules = {
  title: "Rules",
  render: (ctx) => {
    const rules = list(ctx.state, "autorule");
    const used = new Set(rules.map((r) => r.template).filter(Boolean));
    return `${header(ctx, { title: "Rules", sub: "When something arrives and it matches, Ash HQ does a few small things for you. Only new items, each once. Nothing sends, deletes or pays.", actions: `<button type="button" class="btn primary" data-act="ru-new">${icon("plus")}<span>New rule</span></button>` })}
      ${rules.length ? `<div class="ru-list">${rules.map((r) => ruleCard(r, ctx)).join("")}</div>` : `<section class="card">${empty({ ico: "bolt", title: "No rules yet", text: "Start from a template below, or make your own. Rules are saved switched off until you turn them on, and a test shows what one would do first." })}</section>`}
      ${section("Start from a template", `<ul class="ru-tpl">${TEMPLATES.map((t) => `<li><div><b>${esc(t.name)}</b><span>${esc(describe(t))}</span>${externalActs(cleanRule(t)).length ? `<em>${icon("lock")}Changes Gmail: needs your permission in the rule</em>` : ""}</div><button type="button" class="btn sm" data-act="ru-tpl" data-t="${esc(t.id)}"${used.has(t.id) ? " disabled" : ""}>${used.has(t.id) ? "Added" : "Add (off)"}</button></li>`).join("")}</ul>`, { ico: "spark" })}
      ${section("How rules behave", `<ul class="fresh"><li>A rule sees only what arrives after you turn it on. Older items are only processed if you choose “Apply to older items”, after a preview.</li><li>Each rule acts on each item once. What a rule changes never sets off another rule.</li><li>A rule that fires more than 60 times in an hour pauses itself and tells you.</li><li>Your own choices win: a category you set yourself is never changed by a rule.</li><li>Anything outside Ash HQ (Gmail) needs both the account's permission and a tick on that rule.</li></ul>`, { ico: "shield" })}`;
  },
  mount: () => { for (const r of list(H.state(), "autorule")) if (!logs.has(r.id)) { logs.set(r.id, null); loadLog(r.id).then(() => { if (H.ctx().page === "rules") H.render(); }); } },
};

R.acts["ru-toggle"] = (el) => {
  const r = byId(H.state(), "autorule", el.dataset.id);
  if (!r) return false;
  const on = !(r.on && !r.paused);
  saveRecord("autorule", { ...r, on, paused: on ? undefined : r.paused }, { silent: true });
  H.toast(on ? `“${r.name}” is on: it acts on what arrives from now` : `“${r.name}” is off`);
  return false;
};
R.acts["ru-tpl"] = (el) => {
  const t = TEMPLATES.find((x) => x.id === el.dataset.t);
  if (!t) return false;
  H.leaveDemo?.();
  saveRecord("autorule", { id: newId("ru"), name: t.name, on: false, template: t.id, ...cleanRule(t) }, { silent: true });
  H.toast(`“${t.name}” added, switched off. Test it, then turn it on.`);
  return false;
};
R.acts["ru-new"] = () => { H.openPanel({ kind: "ruleedit", wide: true, rule: { id: null, name: "", on: false, trigger: "mail", match: "all", conds: [{ field: "from", op: "contains", value: "" }], acts: [{ type: "mail.cat", value: "receipts", days: 0 }], external: false } }); return false; };
R.acts["ru-edit"] = (el) => {
  const r = byId(H.state(), "autorule", el.dataset.id);
  if (r) H.openPanel({ kind: "ruleedit", wide: true, rule: structuredClone({ ...r, conds: r.conds || [], acts: r.acts || [] }) });
  return false;
};

/* ── the editor ── */
R.panels.ruleedit = (ctx, p) => {
  const r = p.rule;
  const T = TRIGGERS[r.trigger];
  const fields = Object.entries(T.fields);
  const acts = Object.entries(ACTIONS).filter(([, d]) => d.on.includes(r.trigger));
  const ext = externalActs(cleanRule(r));
  const cats = catOpts(r.trigger, ctx);
  const condRow = (c, i) => `<li class="re-row">
    <span class="inp"><select data-rc="${i}" data-k="field" aria-label="Field">${fields.map(([k, l]) => `<option value="${k}"${c.field === k ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></span>
    <span class="inp"><select data-rc="${i}" data-k="op" aria-label="Test">${opsFor(c.field).map((o) => `<option value="${o}"${c.op === o ? " selected" : ""}>${esc(OPS[o])}</option>`).join("")}</select></span>
    ${c.op === "yes" || c.op === "no" ? "<span></span>" : `<span class="inp"><input data-rc="${i}" data-k="value" value="${esc(c.value)}" placeholder="${c.field === "amount" ? "100" : "text, or several: a, b"}" aria-label="Value"></span>`}
    <button type="button" class="nav" data-act="re-del" data-what="conds" data-i="${i}" aria-label="Remove this condition">×</button></li>`;
  const actRow = (a, i) => {
    const d = ACTIONS[a.type] || {};
    // an Ash HQ mail category is picked by name (its id is what's stored); a money category can be typed or picked
    const mailCats = [...MAIL_CATS.filter((x) => x.id !== "spam"), ...(hqOf(H.state()).mail.categories || [])];
    const val = a.type === "mail.cat" ? `<span class="inp"><select data-ra="${i}" data-k="value" aria-label="Category">${mailCats.map((x) => `<option value="${esc(x.id)}"${a.value === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></span>`
      : d.param === "category" ? `<span class="inp"><input data-ra="${i}" data-k="value" value="${esc(a.value)}" list="re-cats" aria-label="Category"></span>`
      : d.options ? `<span class="inp"><select data-ra="${i}" data-k="value">${d.options.map((o) => `<option value="${o}"${a.value === o ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></span>`
      : d.param ? `<span class="inp"><input data-ra="${i}" data-k="value" value="${esc(a.value)}" placeholder="${a.type === "notify" ? "e.g. New order from {from}" : "e.g. Pay: {subject}"}" aria-label="Text"></span>` : "<span></span>";
    return `<li class="re-row act">
      <span class="inp"><select data-ra="${i}" data-k="type" aria-label="Action">${acts.map(([k, d2]) => `<option value="${k}"${a.type === k ? " selected" : ""}>${esc(d2.label)}${d2.external ? " (Gmail)" : ""}</option>`).join("")}</select></span>
      ${val}
      ${d.days ? `<span class="inp re-days"><em class="pre">due in</em><input type="number" min="0" max="365" data-ra="${i}" data-k="days" value="${a.days || 0}" aria-label="Days until due"><em>days</em></span>` : "<span></span>"}
      <button type="button" class="nav" data-act="re-del" data-what="acts" data-i="${i}" aria-label="Remove this action">×</button></li>`;
  };
  const t = p.test;
  return `<div class="qk re">
    <header><div><div class="eyebrow">${r.id ? "Edit rule" : "New rule"}</div><h2>${esc(r.name || "Untitled rule")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="field wide"><span>Name</span><span class="inp"><input data-rn value="${esc(r.name)}" maxlength="120" placeholder="What it's for"></span></label>
    <div class="re-sec"><span class="re-k">When</span><span class="inp"><select data-rt>${Object.entries(TRIGGERS).map(([k, x]) => `<option value="${k}"${r.trigger === k ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></span></div>
    ${r.trigger === "schedule" ? `<div class="re-sec"><span class="re-k">Runs</span><span class="inp"><select data-rev>${Object.entries(EVERY).map(([k, l]) => `<option value="${k}"${(r.every || "weekly") === k ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></span>${(r.every || "weekly") === "weekly" ? `<span class="inp"><select data-rday>${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => `<option value="${i}"${Number(r.day ?? 1) === i ? " selected" : ""}>on ${d}</option>`).join("")}</select></span>` : (r.every || "weekly") === "monthly" ? `<span class="inp"><select data-rday>${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}"${Number(r.day || 1) === i + 1 ? " selected" : ""}>on day ${i + 1}</option>`).join("")}</select></span>` : ""}</div>
    <p class="hint small">It runs once on that day, early in your day. A scheduled rule can create a task or notify you; nothing else.</p>` : `<div class="re-sec"><span class="re-k">If</span><span class="inp"><select data-rm><option value="all"${r.match !== "any" ? " selected" : ""}>all of these</option><option value="any"${r.match === "any" ? " selected" : ""}>any of these</option></select></span></div>
    <ul class="re-list">${r.conds.map(condRow).join("")}</ul>
    ${r.conds.length < MAX_CONDS ? `<button type="button" class="linkbtn" data-act="re-add" data-what="conds">+ Add a condition</button>` : ""}`}
    <div class="re-sec"><span class="re-k">Then</span></div>
    <ul class="re-list">${r.acts.map(actRow).join("")}</ul>
    ${r.acts.length < MAX_ACTS ? `<button type="button" class="linkbtn" data-act="re-add" data-what="acts">+ Add an action</button>` : ""}
    ${r.trigger !== "schedule" && r.conds.length ? `<div class="re-sec"><span class="re-k">Otherwise</span><span class="hint small">when the conditions don't hold (optional; never changes Gmail)</span></div>
    <ul class="re-list">${(r.elseActs || []).map((a, i) => actRow(a, i).replace(/data-ra="/g, 'data-re="').replace('data-what="acts"', 'data-what="elseActs"')).join("")}</ul>
    ${(r.elseActs || []).length < MAX_ACTS ? `<button type="button" class="linkbtn" data-act="re-add" data-what="elseActs">+ Add an “otherwise” action</button>` : ""}` : ""}
    <label class="hq-check"><input type="checkbox" data-rrev${r.review ? " checked" : ""}> <span><b>Ask me first</b><em>Each time it matches, it waits for your OK (approve or skip under the rule) instead of acting.</em></span></label>
    <datalist id="re-cats">${cats.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</datalist>
    ${ext.length ? `<label class="hq-check gcp-send"><input type="checkbox" data-rx${r.external ? " checked" : ""}> <span><b>Allow this rule to change Gmail</b><em>${esc(ext.map((a) => ACTIONS[a.type].label.toLowerCase()).join(", "))}, on accounts where you've allowed “Organise your email”. Never send or delete.</em></span></label>` : ""}
    <p class="re-say">${icon("spark")}<span>${esc(describe(r))}</span></p>
    <div class="re-test">
      ${r.trigger === "schedule" ? `<span class="hint small">Scheduled rules have nothing to test: they run on their day.</span>` : ""}<button type="button" class="btn sm" data-act="re-test"${p.testing ? " disabled" : ""}${r.trigger === "schedule" ? " hidden" : ""}>${p.testing ? "Testing…" : "Test on the last 30 days"}</button>
      ${t ? `<span class="hint small">${t.matched ? `Would act on ${plural(t.matched, "item")} of ${t.scanned}. Nothing was changed.` : `Nothing in the last 30 days matches (${plural(t.scanned, "item")} looked at).`}</span>` : `<span class="hint small">A test changes nothing.</span>`}
    </div>
    ${t?.examples?.length ? `<ul class="re-res">${t.examples.slice(0, 8).map((x) => `<li><b>${esc(x.label)}</b><span>${x.actions.map((a) => esc(a.note)).join(" · ")}</span></li>`).join("")}</ul>` : ""}
    <div class="formfoot">${r.id ? `<button type="button" class="btn danger ghost" data-act="re-delete">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button>${r.id ? `<button type="button" class="btn primary" data-act="re-save">Save</button>` : `<button type="button" class="btn" data-act="re-save">Save, off</button><button type="button" class="btn primary" data-act="re-save" data-on="1">Save and turn on</button>`}</div>
  </div>`;
};
const blankCond = (trigger) => { const f = Object.keys(TRIGGERS[trigger].fields)[0]; return f ? { field: f, op: opsFor(f)[0], value: "" } : null; };
const blankAct = (trigger) => { const [type, d] = Object.entries(ACTIONS).find(([, x]) => x.on.includes(trigger)); return { type, value: d.options ? d.options[0] : "", days: 0 }; };
function onEdit(e) {
  const p = H.panel?.();
  if (!p || p.kind !== "ruleedit") return;
  const t = e.target, r = p.rule;
  let redraw = e.type === "change";
  if (t.matches("[data-rn]")) { r.name = t.value; redraw = false; }
  else if (t.matches("[data-rt]")) { r.trigger = t.value; r.conds = t.value === "schedule" ? [] : [blankCond(t.value)]; r.acts = [blankAct(t.value)]; r.elseActs = []; if (t.value === "schedule") { r.every = r.every || "weekly"; r.day = r.day ?? 1; } p.test = null; }
  else if (t.matches("[data-rm]")) r.match = t.value;
  else if (t.matches("[data-rev]")) { r.every = t.value; r.day = t.value === "monthly" ? 1 : 1; }
  else if (t.matches("[data-rday]")) r.day = Number(t.value);
  else if (t.matches("[data-rrev]")) { r.review = t.checked; redraw = false; }
  else if (t.dataset.re != null) {
    const a = (r.elseActs ||= [])[Number(t.dataset.re)]; if (!a) return;
    a[t.dataset.k] = t.dataset.k === "days" ? Number(t.value) || 0 : t.value;
    if (t.dataset.k === "type") a.value = ACTIONS[t.value]?.options ? ACTIONS[t.value].options[0] : "";
    if (t.dataset.k !== "type") redraw = false;
  }
  else if (t.matches("[data-rx]")) r.external = t.checked;
  else if (t.dataset.rc != null) {
    const c = r.conds[Number(t.dataset.rc)]; c[t.dataset.k] = t.value;
    if (t.dataset.k === "field" && !opsFor(c.field).includes(c.op)) c.op = opsFor(c.field)[0];
    if (t.dataset.k === "value") redraw = false;
  } else if (t.dataset.ra != null) {
    const a = r.acts[Number(t.dataset.ra)];
    a[t.dataset.k] = t.dataset.k === "days" ? Number(t.value) || 0 : t.value;
    if (t.dataset.k === "type") a.value = ACTIONS[a.value]?.options?.[0] || (ACTIONS[t.value].options ? ACTIONS[t.value].options[0] : "");
    if (t.dataset.k !== "type") redraw = false;
  } else return;
  p.test = e.type === "change" ? null : p.test;
  if (redraw) H.refreshPanel();
  else { const say = document.querySelector("#paneldlg .re-say span"); if (say) say.textContent = describe(r); }
}
document.addEventListener("input", onEdit);
document.addEventListener("change", onEdit);
R.acts["re-add"] = (el) => { const p = H.panel(); if (!p) return false; (p.rule[el.dataset.what] ||= []).push(el.dataset.what === "conds" ? blankCond(p.rule.trigger) : blankAct(p.rule.trigger)); H.refreshPanel(); return false; };
R.acts["re-del"] = (el) => { const p = H.panel(); if (!p) return false; p.rule[el.dataset.what].splice(Number(el.dataset.i), 1); p.test = null; H.refreshPanel(); return false; };
R.acts["re-test"] = () => {
  const p = H.panel(); if (!p) return false;
  p.testing = true; H.refreshPanel();
  H.api.testRule(p.rule, 30).then((res) => { p.test = res; }).catch((e) => { H.toast(e.message); }).finally(() => { p.testing = false; if (H.panel() === p) H.refreshPanel(); });
  return false;
};
R.acts["re-save"] = (el) => {
  const p = H.panel(); if (!p) return false;
  const r = p.rule;
  const c = cleanRule(r);
  if (!r.name.trim()) { H.toast("Give the rule a name"); return false; }
  if (!c.acts.length) { H.toast("Add at least one action it can do"); return false; }
  if (r.trigger !== "schedule" && (r.conds || []).filter(Boolean).length !== c.conds.length) { H.toast("A condition is missing its value"); return false; }
  H.leaveDemo?.();
  const on = r.id ? !!r.on : el.dataset.on === "1";
  const rec = saveRecord("autorule", { ...r, ...c, id: r.id || newId("ru"), name: r.name.trim(), on, external: r.external === true && externalActs(c).length > 0 }, { silent: true });
  if (rec) { H.closePanel(); H.toast(on ? `“${rec.name}” saved and on: it acts on what arrives from now` : `“${rec.name}” saved, switched off`); }
  return false;
};
R.acts["re-delete"] = () => {
  const p = H.panel(); if (!p?.rule.id) return false;
  if (!confirm(`Delete the rule “${p.rule.name}”? What it already did stays.`)) return false;
  H.closePanel(); deleteRecord("autorule", p.rule.id); H.toast("Rule deleted");
  return false;
};

/* ── history ── */
R.acts["ru-log"] = (el) => { H.openPanel({ kind: "rulelog", id: el.dataset.id }); loadLog(el.dataset.id).then(() => H.refreshPanel()); return false; };
R.panels.rulelog = (ctx, p) => {
  const r = byId(ctx.state, "autorule", p.id);
  const rows = logs.get(p.id);
  return `<div class="qk">
    <header><div><div class="eyebrow">History</div><h2>${esc(r?.name || "Rule")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${rows == null ? `<p class="hint">Loading…</p>` : rows.length ? `<ul class="re-res">${rows.map((x) => `<li><b>${esc(x.label)}</b><span>${esc(new Date(x.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}${x.backfill ? " · applied to an older item" : ""} · ${x.actions.map((a) => `${a.ok ? "✓" : "–"} ${esc(a.note || ACTIONS[a.type]?.label || a.type)}`).join(" · ")}</span></li>`).join("")}</ul>` : `<p class="hint">It hasn't acted on anything yet.</p>`}
  </div>`;
};

/* ── older items: only after a preview, and only when you confirm ── */
R.acts["ru-back"] = (el) => { H.openPanel({ kind: "ruleback", id: el.dataset.id, days: 30 }); return false; };
R.panels.ruleback = (ctx, p) => {
  const r = byId(ctx.state, "autorule", p.id);
  if (!r) return "";
  return `<div class="qk">
    <header><div><div class="eyebrow">Apply to older items</div><h2>${esc(r.name)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p>${esc(describe(r))}</p>
    <label class="field"><span>Look back</span><span class="inp"><select data-rb>${[[7, "7 days"], [30, "30 days"], [90, "90 days"]].map(([d, l]) => `<option value="${d}"${p.days === d ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
    ${p.preview ? `<p class="hint">${p.preview.matched ? `It would act on <b>${plural(p.preview.matched, "item")}</b> (some may already have been handled by it, and are skipped).` : "Nothing in that range matches."}</p>${p.preview.examples?.length ? `<ul class="re-res">${p.preview.examples.slice(0, 6).map((x) => `<li><b>${esc(x.label)}</b><span>${x.actions.map((a) => esc(a.note)).join(" · ")}</span></li>`).join("")}</ul>` : ""}` : `<p class="hint small">First, a preview: nothing changes until you confirm.</p>`}
    <div class="formfoot"><button type="button" class="btn" data-act="rb-preview">${p.preview ? "Preview again" : "Preview"}</button><button type="button" class="btn primary" data-act="rb-go"${p.preview?.matched ? "" : " disabled"}>Apply</button></div>
  </div>`;
};
document.addEventListener("change", (e) => { const p = H?.panel?.(); if (p?.kind === "ruleback" && e.target.matches("[data-rb]")) { p.days = Number(e.target.value); p.preview = null; H.refreshPanel(); } });
R.acts["rb-preview"] = () => { const p = H.panel(); const r = p && byId(H.state(), "autorule", p.id); if (!r) return false; H.api.testRule(r, p.days).then((res) => { p.preview = res; H.refreshPanel(); }).catch((e) => H.toast(e.message)); return false; };
R.acts["rb-go"] = (el) => {
  const p = H.panel(); if (!p) return false;
  el.disabled = true;
  H.api.backfillRule(p.id, p.days).then(async (res) => { H.closePanel(); H.toast(`Applied to ${plural(res.applied, "older item")}${res.skipped ? ` (${res.skipped} it had already handled)` : ""}`); logs.delete(p.id); await H.refresh(); }).catch((e) => { H.toast(e.message); el.disabled = false; });
  return false;
};

/* Sprint 11 §22: approve or skip a run that waited for your OK */
R.acts["ru-decide"] = (el) => {
  const id = el.dataset.id, v = el.dataset.v;
  H.api.decideRule(id, v).then((r) => { H.toast(v === "skip" ? "Skipped: nothing was done" : `Done: ${(r.actions || []).filter((a) => a.ok).length} step${(r.actions || []).filter((a) => a.ok).length === 1 ? "" : "s"}`); return loadLog(el.dataset.rule); }).catch((e) => H.toast(e.message)).finally(() => H.render());
  return false;
};
