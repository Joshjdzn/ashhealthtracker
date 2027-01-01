/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §10 and §14: Cases (#/cases, Lifestyle) and Appointments
   (#/appointments, Time).
   Cases: what needs you first (overdue, follow-up due, waiting too long),
   suggestions from purchases, warranties and email subjects (only
   suggestions), and a workspace per case: status, dates, the amount and
   what kind it is, a timeline of correspondence you log, documents, a
   follow-up draft to copy into your own email, the refund found in your
   transactions (linked when you say so), and the outcome. Nothing is ever
   submitted or sent.
   Appointments: everything coming up (medical ones from your health
   records, listed discreetly), preparation lists, when to leave, cost, and
   afterwards what happened and the follow-up. An appointment can be linked
   to its calendar event instead of being a second copy.
   Logic in lifeadmin.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays, money, timeText } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { LAYOUTS } from "./forms.js";
import { inboxCache } from "./inboxview.js";
import { CASE_KIND, AMOUNT_KIND, APPT_KIND, APPT_PREP, caseState, caseQueue, suggestCases, followUpDraft, refundMatches, appointmentList, leaveBy, eventFor } from "./lifeadmin.js";

const CASE_ICO = { return: "box", refund: "coins", support: "help", claim: "shield", dispute: "alert", application: "file", government: "bank", renewal: "repeat", warranty: "wrench", response: "mail", delivery: "bag", request: "send", account: "user", contract: "file", other: "list" };
const threads = () => (inboxCache.threads || []).map((t) => ({ id: t.id, subject: t.subject, from: t.from?.email || t.from || "", fromName: t.from?.name || "", date: t.date || t.lastAt || "" }));

/* ── Cases ── */
R.pages.cases = {
  title: "Cases",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, p = ctx.params || {};
    if (p.id) return caseView(ctx, p.id);
    const cases = list(st, "admincase");
    const queue = caseQueue(cases, k);
    const closed = cases.filter((c) => ["resolved", "closed"].includes(c.status)).sort((a, b) => String(b.resolvedOn || b.updatedAt).localeCompare(String(a.resolvedOn || a.updatedAt)));
    const sug = suggestCases({ today: k, purchases: list(st, "purchase"), docs: list(st, "doc"), threads: threads(), cases });
    const cur = hqOf(st).wealth.currency;
    return `${header(ctx, { title: "Cases", sub: "Returns, refunds, claims, disputes, applications: anything that waits on someone else. Ash HQ keeps track; it never submits anything for you.", actions: `<button type="button" class="btn primary" data-act="case-new">${icon("plus")}<span>New case</span></button>` })}
      ${sug.length ? `<section class="card"><div class="cardhead"><h2 data-ico="spark">Might be a case</h2></div><ul class="hq-list">${sug.map((x, i) => `<li class="hq-row"><span class="rt"><b>${esc(x.prefill.title)}</b><span>${esc(x.why)}</span></span><button type="button" class="btn sm" data-act="case-new" data-i="${i}">Track it</button></li>`).join("")}</ul></section>` : ""}
      ${queue.length ? `<ul class="csx-list">${queue.map((c) => { const s = caseState(c, k); return `<li><a class="card csx-c${s.overdue ? " late" : s.followDue || s.waitingLong ? " due" : ""}" href="#/cases?id=${encodeURIComponent(c.id)}">
          <span class="csx-i">${icon(CASE_ICO[c.category] || "list")}</span>
          <span class="csx-b"><b>${esc(c.title)}</b><small>${esc([CASE_KIND[c.category], c.org, c.ref ? `ref ${c.ref}` : ""].filter(Boolean).join(" · "))}</small><em>${esc(s.next || "")}</em></span>
          ${c.amount != null ? `<span class="csx-amt"><b>${esc(money(c.amount, c.currency || cur))}</b><small>${esc(AMOUNT_KIND[c.amountKind] || "Amount")}</small></span>` : ""}</a></li>`; }).join("")}</ul>`
        : `<section class="card">${empty({ ico: "list", title: "No open cases", text: "Track a return, a refund, a claim or anything you're waiting to hear back about. Deadlines and follow-ups come to you." })}</section>`}
      ${closed.length ? section("Resolved", `<ul class="hq-list">${closed.slice(0, 20).map((c) => `<li class="hq-row"><a class="rt" href="#/cases?id=${encodeURIComponent(c.id)}"><b>${esc(c.title)}</b><span>${esc([c.outcome ? { won: "Resolved in your favour", partial: "Partly resolved", lost: "Not resolved", withdrawn: "Withdrawn" }[c.outcome] : "Closed", c.resolvedOn ? shortDate(c.resolvedOn) : ""].filter(Boolean).join(" · "))}</span></a></li>`).join("")}</ul>`, { ico: "check" }) : ""}`;
  },
};

function caseView(ctx, id) {
  const st = ctx.state, k = ctx.today, c = byId(st, "admincase", id), cur = hqOf(st).wealth.currency;
  if (!c) return `${header(ctx, { title: "Cases" })}${empty({ ico: "list", title: "That case isn't here", action: `<a class="btn" href="#/cases">All cases</a>` })}`;
  const s = caseState(c, k);
  const timeline = [
    ...(c.submitted ? [{ date: c.submitted, dir: "out", via: "", summary: "Submitted" }] : []),
    ...(c.correspondence || []),
    ...(c.resolvedOn ? [{ date: c.resolvedOn, dir: "in", via: "", summary: `Resolved${c.resolution ? `: ${c.resolution}` : ""}` }] : []),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const matches = s.open && c.amount > 0 && ["expected", "claimed", "disputed"].includes(c.amountKind) && !c.txnId ? refundMatches(c, list(st, "txn")) : [];
  const linkedTxn = c.txnId ? byId(st, "txn", c.txnId) : null;
  const docs = list(st, "doc");
  return `${header(ctx, { title: c.title, sub: esc([CASE_KIND[c.category], c.org, c.ref ? `ref ${c.ref}` : ""].filter(Boolean).join(" · ")), actions: `<a class="btn ghost" href="#/cases">${icon("back")}<span>All cases</span></a><button type="button" class="btn" data-act="hq-edit" data-kind="admincase" data-id="${esc(c.id)}">${icon("edit")}<span>Edit</span></button>` })}
    <section class="card csx-head${s.overdue ? " late" : ""}">
      <div class="csx-status" role="group" aria-label="Status">${[["open", "Open"], ["waiting", "Waiting"], ["followup", "Follow up"], ["resolved", "Resolved"], ["closed", "Closed"]].map(([v, l]) => `<button type="button" class="srcchip${(c.status || "open") === v ? " on" : ""}" aria-pressed="${(c.status || "open") === v}" data-act="case-status" data-id="${esc(c.id)}" data-s="${v}">${l}</button>`).join("")}</div>
      <dl class="csx-dates">${[["Submitted", c.submitted], ["Deadline", c.deadline], ["Reply expected", c.expectedBy], ["Follow up", c.followUp]].map(([l, v]) => `<div class="${l === "Deadline" && s.overdue ? "late" : ""}"><dt>${l}</dt><dd>${v ? `${esc(shortDate(v))} <small>${esc(relDays(v, k))}</small>` : "—"}</dd></div>`).join("")}${c.amount != null ? `<div><dt>${esc(AMOUNT_KIND[c.amountKind] || "Amount")}</dt><dd>${esc(money(c.amount, c.currency || cur))}</dd></div>` : ""}</dl>
      ${s.next ? `<p class="csx-next">${icon(s.overdue ? "alert" : "clock")} ${esc(s.next)}</p>` : ""}
    </section>
    <div class="csx-grid">
      ${section("Timeline", `${timeline.length ? `<ol class="csx-tl">${timeline.map((x) => `<li class="${x.dir}"><time>${esc(shortDate(x.date))}</time><span>${x.via ? `<small>${x.dir === "in" ? "From them" : "From you"} · ${esc(x.via)}</small>` : ""}${esc(x.summary)}</span></li>`).join("")}</ol>` : `<p class="hint">Nothing logged yet.</p>`}
        <form class="csx-log" data-form="case-log" data-id="${esc(c.id)}"><input type="date" name="date" value="${esc(k)}" aria-label="Date"><select name="dir" aria-label="Direction"><option value="out">You wrote or called</option><option value="in">They replied</option></select><select name="via" aria-label="How"><option>email</option><option>phone</option><option>portal</option><option>letter</option><option>chat</option><option>in person</option></select><input name="summary" maxlength="500" placeholder="What was said" aria-label="Summary" required><button type="submit" class="btn sm">Log</button></form>`, { ico: "history" })}
      <div class="csx-side" role="complementary">
        ${s.open ? section("Follow up", `<textarea class="csx-draft" rows="8" readonly aria-label="Follow-up draft">${esc(followUpDraft(c, { name: hqOf(st).profile?.name || "" }))}</textarea><div class="csx-da"><button type="button" class="btn sm" data-act="case-copy" data-id="${esc(c.id)}">${icon("copy")}<span>Copy</span></button><span class="hint small">Paste it into your own email. Nothing is sent from here.</span></div>`, { ico: "mail" }) : ""}
        ${linkedTxn ? section("Money", `<p>Linked to ${esc(linkedTxn.merchant || "a transaction")} on ${esc(shortDate(linkedTxn.date))}: ${esc(money(Math.abs(linkedTxn.amount), c.currency || cur))}</p>`, { ico: "coins" }) : matches.length ? section("Is this the refund?", `<ul class="hq-list">${matches.slice(0, 3).map((m) => `<li class="hq-row"><span class="rt"><b>${esc(m.t.merchant || "Incoming")} · ${esc(money(m.t.amount, c.currency || cur))}</b><span>${esc(shortDate(m.t.date))} · ${esc(m.why.join(", "))}</span></span><button type="button" class="btn sm" data-act="case-txn" data-id="${esc(c.id)}" data-t="${esc(m.t.id)}">Link</button></li>`).join("")}</ul>`, { ico: "coins" }) : ""}
        ${section("Documents", `${(c.docIds || []).length ? `<ul class="hq-list">${c.docIds.map((d) => `<li class="hq-row"><span class="rt"><b>${esc(byId(st, "doc", d)?.title || "A document")}</b></span></li>`).join("")}</ul>` : `<p class="hint small">Receipts, letters and forms from Documents.</p>`}${docs.length ? `<select data-act-change="case-doc" data-id="${esc(c.id)}" aria-label="Link a document"><option value="">Link a document…</option>${docs.map((d) => `<option value="${esc(d.id)}">${esc(d.title)}</option>`).join("")}</select>` : ""}`, { ico: "file" })}
        ${s.open ? section("Resolve", `<form data-form="case-resolve" data-id="${esc(c.id)}" class="csx-res"><select name="outcome" aria-label="Outcome"><option value="won">In your favour</option><option value="partial">Partly</option><option value="lost">Not resolved</option><option value="withdrawn">Withdrawn</option></select><input name="resolution" maxlength="4000" placeholder="What happened" aria-label="What happened"><button type="submit" class="btn sm primary">Resolve</button></form>`, { ico: "check" }) : ""}
      </div>
    </div>`;
}
R.acts["case-new"] = (el) => {
  const st = H.state(), k = H.ctx().today;
  const i = el.dataset.i;
  const pre = i != null ? suggestCases({ today: k, purchases: list(st, "purchase"), docs: list(st, "doc"), threads: threads(), cases: list(st, "admincase") })[Number(i)]?.prefill : null;
  H.runAct("hq-new", { kind: "admincase", preset: JSON.stringify({ status: "open", ...(pre || {}) }) });
  return false;
};
R.acts["case-status"] = (el) => { const c = byId(H.state(), "admincase", el.dataset.id); if (c) saveRecord("admincase", { ...c, status: el.dataset.s, resolvedOn: ["resolved", "closed"].includes(el.dataset.s) ? c.resolvedOn || H.ctx().today : c.resolvedOn }, { silent: true }); return false; };
R.forms["case-log"] = (f) => {
  const c = byId(H.state(), "admincase", f.dataset.id); if (!c) return false;
  const summary = f.elements.summary.value.trim(); if (!summary) return false;
  const entry = { date: f.elements.date.value, dir: f.elements.dir.value, via: f.elements.via.value, summary };
  saveRecord("admincase", { ...c, correspondence: [...(c.correspondence || []), entry], status: entry.dir === "out" && (c.status || "open") === "open" ? "waiting" : c.status, submitted: c.submitted || (entry.dir === "out" ? entry.date : c.submitted) }, { silent: true });
  return false;
};
R.forms["case-resolve"] = (f) => {
  const c = byId(H.state(), "admincase", f.dataset.id); if (!c) return false;
  saveRecord("admincase", { ...c, status: "resolved", outcome: f.elements.outcome.value, resolution: f.elements.resolution.value.trim(), resolvedOn: H.ctx().today, amountKind: c.txnId && c.amountKind !== "refunded" && ["expected", "claimed"].includes(c.amountKind) ? "refunded" : c.amountKind });
  H.toast("Case resolved");
  return false;
};
R.acts["case-copy"] = async (el) => { const c = byId(H.state(), "admincase", el.dataset.id); try { await navigator.clipboard.writeText(followUpDraft(c, { name: hqOf(H.state()).profile?.name || "" })); H.toast("Copied: paste it into your own email"); } catch { H.toast("Select the text and copy it"); } return false; };
R.acts["case-txn"] = (el) => {
  const c = byId(H.state(), "admincase", el.dataset.id); if (!c) return false;
  if (!confirm("Link this transaction as the money for this case? The transaction itself isn't changed.")) return false;
  saveRecord("admincase", { ...c, txnId: el.dataset.t, amountKind: "refunded", links: [...(c.links || []), { k: "txn", id: el.dataset.t, rel: "refund" }] }, { silent: true });
  H.toast("Linked");
  return false;
};
R.acts["case-doc"] = (el) => { const c = byId(H.state(), "admincase", el.dataset.id); if (c && el.value) saveRecord("admincase", { ...c, docIds: [...new Set([...(c.docIds || []), el.value])] }, { silent: true }); return false; };

/* ── Appointments ── */
R.pages.appointments = {
  title: "Appointments",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, cur = hqOf(st).wealth.currency;
    const all = appointmentList({ appts: list(st, "appt"), medical: list(st, "appointment"), today: k });
    const after = all.filter((a) => a.needsOutcome);
    const soon = all.filter((a) => a.date >= k);
    const card = (a) => `<li class="card apt-c${a.medical ? " apt-med" : ""}"><span class="apt-d"><b>${esc(String(Number(a.date.slice(8, 10))))}</b><small>${esc(shortDate(a.date).split(" ")[0])}</small></span>
      <span class="apt-b"><b>${esc(a.title)}</b><small>${esc([a.kind && !a.title.toLowerCase().startsWith(a.kind.toLowerCase()) ? a.kind : "", a.time ? timeText(a.time) : "", a.provider, a.where && a.where !== a.provider ? a.where : ""].filter(Boolean).join(" · "))}</small>
        ${!a.medical ? `<span class="apt-m">${[a.prep.total ? `${icon("check")} ${a.prep.done}/${a.prep.total} ready` : "", leaveBy(a) ? `${icon("car")} leave by ${esc(timeText(leaveBy(a)))}` : "", a.cost != null ? `${icon("coins")} ${esc(money(a.cost, a.currency || cur))}` : ""].filter(Boolean).map((x) => `<span>${x}</span>`).join("")}</span>` : `<span class="apt-m">In your health records</span>`}</span>
      ${a.medical ? `<a class="btn sm ghost" href="#/medical">Open</a>` : `<button type="button" class="btn sm ghost" data-act="apt-open" data-id="${esc(a.id)}">Open</button>`}</li>`;
    return `${header(ctx, { title: "Appointments", sub: "Haircuts, services, the car, government offices, advisers: what to bring, when to leave, and what came of it. Health appointments stay in your health records.", actions: `<button type="button" class="btn primary" data-act="apt-new">${icon("plus")}<span>Add appointment</span></button>` })}
      ${after.length ? `<section class="card apt-after"><div class="cardhead"><h2 data-ico="review">How did it go?</h2></div><ul class="hq-list">${after.map((a) => `<li class="hq-row"><span class="rt"><b>${esc(a.title)}</b><span>${esc(relDays(a.date, k))}</span></span><button type="button" class="btn sm" data-act="apt-open" data-id="${esc(a.id)}">Add what happened</button></li>`).join("")}</ul></section>` : ""}
      ${soon.length ? `<ul class="apt-list">${soon.map(card).join("")}</ul>` : `<section class="card">${empty({ ico: "calendar", title: "Nothing booked", text: "Add an appointment to keep what to bring, travel time and the outcome together." })}</section>`}`;
  },
};
R.panels["apt-edit"] = (ctx, p) => {
  const a = p.rec, st = ctx.state;
  const evs = list(st, "event").filter((e) => e.start === a.date);
  return `<form class="qk rev apt-form" data-form="apt-save"><header><div><div class="eyebrow">${a.id ? "Appointment" : "New appointment"}</div><h2>${esc(a.title || "Appointment")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="hq-fields"><label class="field"><span>What</span><input name="title" value="${esc(a.title || "")}" required maxlength="200"></label>
      <label class="field"><span>Kind</span><select name="category">${Object.entries(APPT_KIND).map(([v, l]) => `<option value="${v}"${a.category === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="field"><span>Date</span><input type="date" name="date" value="${esc(a.date || ctx.today)}" required></label><label class="field"><span>Time</span><input type="time" name="time" value="${esc(a.time || "")}"></label>
      <label class="field"><span>Where</span><input name="location" value="${esc(a.location || "")}"></label><label class="field"><span>With</span><input name="provider" value="${esc(a.provider || "")}" placeholder="Salon, garage, office"></label>
      <label class="field"><span>Travel time (min)</span><input type="number" name="travelMin" value="${esc(a.travelMin ?? "")}" min="0" max="600" step="5"></label><label class="field"><span>Cost</span><input type="number" name="cost" value="${esc(a.cost ?? "")}" min="0" step="0.01"></label>
      ${evs.length ? `<label class="field"><span>Calendar event</span><select name="eventId"><option value="">Not linked (shows on the calendar by itself)</option>${evs.map((e) => `<option value="${esc(e.id)}"${a.eventId === e.id ? " selected" : ""}>${esc(e.title)}</option>`).join("")}</select></label>` : ""}</div>
    <div class="kxf"><span class="kxf-l">To prepare</span><ul class="em-rows">${(a.prep || []).map((x, i) => `<li><label class="em-first"><input type="checkbox" name="pp.${i}.done"${x.done ? " checked" : ""}>Ready</label><input name="pp.${i}.text" value="${esc(x.text)}"></li>`).join("")}<li><input name="pp.new" placeholder="Add something to bring or do"></li></ul></div>
    ${a.id && a.date <= ctx.today ? `<div class="hq-fields"><label class="field"><span>What happened</span><textarea name="outcome" rows="3">${esc(a.outcome || "")}</textarea></label><label class="field"><span>Follow up on</span><input type="date" name="followUp" value="${esc(a.followUp || "")}"></label></div>` : ""}
    <label class="field"><span>Notes</span><textarea name="notes" rows="2">${esc(a.notes || "")}</textarea></label>
    <div class="med-acts">${a.id ? `<button type="button" class="btn ghost" data-act="apt-status" data-id="${esc(a.id)}" data-s="cancelled">Cancelled</button>` : ""}<button type="button" class="btn ghost" data-close>Close</button><button type="submit" class="btn primary">${icon("check")}<span>Save</span></button></div></form>`;
};
R.acts["apt-new"] = () => { H.openPanel({ kind: "apt-edit", rec: { date: H.ctx().today, category: "haircut", prep: APPT_PREP.haircut.map((text) => ({ text, done: false })) } }); return false; };
R.acts["apt-open"] = (el) => { const a = byId(H.state(), "appt", el.dataset.id); if (a) H.openPanel({ kind: "apt-edit", rec: structuredClone(a) }); return false; };
R.acts["apt-status"] = (el) => { const a = byId(H.state(), "appt", el.dataset.id); if (a) { saveRecord("appt", { ...a, status: el.dataset.s }, { silent: true }); H.closePanel(); } return false; };
R.forms["apt-save"] = (f) => {
  const p = H.panel(); if (!p) return false;
  const v = (n) => f.elements[n]?.value?.trim() ?? "";
  const prep = [];
  for (let i = 0; f.elements[`pp.${i}.text`]; i++) { const t = v(`pp.${i}.text`); if (t) prep.push({ text: t, done: !!f.elements[`pp.${i}.done`]?.checked }); }
  if (v("pp.new")) prep.push({ text: v("pp.new"), done: false });
  const cat = v("category");
  const base = { ...p.rec, title: v("title"), category: cat, date: v("date"), time: v("time") || undefined, location: v("location"), provider: v("provider"), travelMin: v("travelMin") === "" ? undefined : Number(v("travelMin")), cost: v("cost") === "" ? undefined : Number(v("cost")), notes: v("notes"), prep: !p.rec.id && !prep.length ? (APPT_PREP[cat] || []).map((text) => ({ text, done: false })) : prep, status: p.rec.status || "booked" };
  if (f.elements.eventId) base.eventId = v("eventId") || undefined;
  else if (!p.rec.id) { const ev = eventFor(base, list(H.state(), "event")); if (ev) base.eventId = ev.id; }
  if (f.elements.outcome) { base.outcome = v("outcome"); base.followUp = v("followUp") || undefined; if (base.outcome && base.status === "booked") base.status = "done"; }
  const rec = saveRecord("appt", { id: p.rec.id || newId("ap"), ...base }, { silent: true });
  if (rec) { H.closePanel(); H.toast(p.rec.id ? "Saved" : `Added${rec.eventId ? ", linked to the calendar event" : ""}`); }
  return false;
};

/* ── the generic editor's layout for a case (New case, Edit) ── */
LAYOUTS.admincase = () => [
  { f: "title", label: "What", focus: true, wide: true },
  { f: "category", label: "Kind", opts: Object.entries(CASE_KIND) },
  { f: "org", label: "Organization" }, { f: "ref", label: "Reference or case number" },
  { f: "submitted", label: "Submitted" }, { f: "deadline", label: "Deadline" }, { f: "expectedBy", label: "Reply expected by" }, { f: "followUp", label: "Follow up on" },
  { f: "amount", label: "Amount" }, { f: "currency", label: "Currency", ph: "USD" }, { f: "amountKind", label: "The amount is", opts: [["", "—"], ...Object.entries(AMOUNT_KIND)] },
  { f: "priority", label: "Priority", opts: [["normal", "Normal"], ["high", "High"], ["low", "Low"]] },
  { f: "contacts", label: "Contacts (commas)", rows: 1 }, { f: "notes", label: "Notes", rows: 3 },
];
R.quick.push({ id: "case", label: "Track a case", icon: "list", dept: "lifestyle", act: "case-new", words: "refund return claim dispute warranty case ticket application admin" }, { id: "appt-new", label: "Add appointment", icon: "calendar", dept: "time", act: "apt-new", words: "appointment haircut service garage dmv bank consultation" });
