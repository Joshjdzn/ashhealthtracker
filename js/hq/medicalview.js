/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Medical records (#/medical?t=) in the Health department.
   Sections: Overview (coming up, what you take, refills, preventive
   reminders, latest results), Timeline, Results (each test over time, as
   printed), Medications, Vaccinations, History, Care team.

   Facts as recorded, never interpreted: no "normal", "high" or "low" from
   Ash (only a flag the lab printed), no advice, no scores. The privacy group
   "medical" keeps these records out of off-site copies unless allowed, and
   they're never sent to Ask Ash or a linked app. Editing uses the generic
   record form (layouts in forms.js). Logic in medical.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, relDays, shortDate, timeText } from "./kit.js";
import { R, H, list, byId } from "./registry.js";
import { MED_KIND, HISTORY_KIND, healthTimeline, labHistory, labTests, screeningsDue, currentMeds, refillsSoon, healthUpcoming } from "./medical.js";

const TABS = [["", "Overview", "steth"], ["timeline", "Timeline", "timeline"], ["labs", "Results", "flask"], ["meds", "Medications", "pill"], ["vaccines", "Vaccinations", "droplet"], ["history", "History", "history"], ["team", "Care team", "users"]];
const add = (kind, label, preset = null) => `<button type="button" class="btn sm${preset === "primary" ? " primary" : ""}" data-act="hq-new" data-kind="${kind}">${icon("plus")}<span>${esc(label)}</span></button>`;
const edit = (kind, r, inner, cls = "") => `<button type="button" class="mdr-row ${cls}" data-act="hq-edit" data-kind="${kind}" data-id="${esc(r.id)}">${inner}</button>`;
const dd = (k) => (k ? `${shortDate(k)} ${k.slice(0, 4)}` : "undated");

function data(st) {
  return { appointments: list(st, "appointment"), labresults: list(st, "labresult"), vaccinations: list(st, "vaccination"), medhistorys: list(st, "medhistory"), medications: list(st, "medication"), providers: list(st, "provider"), screenings: list(st, "screening") };
}

R.pages.medical = {
  title: "Medical records",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, d = data(st);
    const t = TABS.some(([v]) => v === (ctx.params?.t || "")) ? ctx.params?.t || "" : "";
    const total = Object.values(d).reduce((n, a) => n + a.length, 0);
    const nav = `<div class="kx-seg sm mdr-tabs" role="group" aria-label="Sections">${TABS.map(([v, l, ico]) => `<button type="button" class="kx-sgb${t === v ? " on" : ""}" aria-pressed="${t === v}" data-act="mdr-t" data-v="${v}">${icon(ico)}<span>${l}</span></button>`).join("")}</div>`;
    const privacy = `<p class="hint small mdr-priv">${icon("lock")} Kept in Ash HQ: never sent to Ask Ash or a linked app, and left out of off-site copies unless you allow Medical records (Settings → Privacy & data). Values are shown exactly as recorded; nothing here is interpreted or advice.</p>`;
    const body = !total && !t ? section("", empty({ ico: "steth", title: "Your health records, in one place", text: "Appointments, lab results exactly as printed, medications, vaccinations and your history. Start with whatever is to hand.", action: `<div class="mdr-start">${add("appointment", "Appointment", "primary")}${add("labresult", "Lab result")}${add("medication", "Medication")}${add("vaccination", "Vaccination")}</div>` }))
      : (PANES[t] || PANES[""])(ctx, d, k);
    return `${header(ctx, { title: "Medical records", sub: "History, appointments, results, medications and vaccinations, as you recorded them." })}${nav}${body}${privacy}`;
  },
};
R.acts["mdr-t"] = (el) => { H.setRouteParams(el.dataset.v ? { t: el.dataset.v } : {}); return false; };
R.acts["mdr-test"] = (el) => { H.setRouteParams({ t: "labs", test: el.dataset.v }); return false; };

const PANES = {};
PANES[""] = (ctx, d, k) => {
  const up = healthUpcoming(d, k, 60), meds = currentMeds(d.medications, k), refills = refillsSoon(d.medications, k, 14), scr = screeningsDue(d.screenings, k).filter((x) => x.state !== "later");
  const recent = d.labresults.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  return `<div class="mdr-cols">
    ${section("Coming up", up.length ? `<ul class="mdr-list">${up.map((x) => `<li class="${x.overdue ? "late" : ""}"><span class="dl-d"><b>${esc(shortDate(x.date))}</b><small>${esc(relDays(x.date, k))}</small></span><span><b>${esc(x.title)}</b><small>${esc([x.time ? timeText(x.time) : "", x.sub].filter(Boolean).join(" · "))}</small></span></li>`).join("")}</ul>` : `<p class="hint small">Nothing planned in the next two months.</p>`, { ico: "calendar", action: add("appointment", "Appointment") })}
    ${section("What you take", meds.length ? `<ul class="mdr-list">${meds.map((m) => `<li>${edit("medication", m, `<span class="mdr-i">${icon(m.kind === "supplement" ? "leaf" : "pill")}</span><span><b>${esc(m.name)}${m.dose ? ` <em>${esc(m.dose)}</em>` : ""}</b><small>${esc([m.schedule, m.kind === "supplement" ? "supplement" : ""].filter(Boolean).join(" · "))}</small></span>`)}</li>`).join("")}</ul>${refills.length ? `<p class="mdr-note">${icon("clock")} Refill by ${refills.map((r) => `${esc(r.rec.name)} ${esc(relDays(r.date, k))}`).join(", ")} (dates you entered).</p>` : ""}` : `<p class="hint small">Nothing recorded as current.</p>`, { ico: "pill", action: add("medication", "Add") })}
    ${section("Preventive reminders", scr.length ? `<ul class="mdr-list">${scr.map((x) => `<li class="${x.state === "overdue" ? "late" : ""}">${edit("screening", x.rec, `<span><b>${esc(x.rec.title)}</b><small>${x.due ? `${x.state === "overdue" ? "was due" : "due"} ${esc(relDays(x.due, k))} · every ${x.rec.everyMonths} months` : "add when it was last done"}</small></span>`)}</li>`).join("")}</ul>` : `<p class="hint small">${d.screenings.length ? "Nothing due in the next six weeks." : "Reminders you set yourself, such as a dental cleaning every six months."}</p>`, { ico: "shield", action: add("screening", "Add") })}
    ${section("Latest results", recent.length ? `<ul class="mdr-list">${recent.map((l) => `<li><button type="button" class="mdr-row" data-act="mdr-test" data-v="${esc(l.test)}"><span><b>${esc(l.test)}</b><small>${esc(dd(l.date))}${l.range ? ` · range ${esc(l.range)}` : ""}</small></span><span class="mdr-v">${esc(l.value)}${l.unit ? ` <small>${esc(l.unit)}</small>` : ""}${l.flag ? `<em class="mdr-flag">lab: ${esc(l.flag)}</em>` : ""}</span></button></li>`).join("")}</ul>` : `<p class="hint small">No results recorded.</p>`, { ico: "flask", action: add("labresult", "Add") })}
  </div>`;
};
PANES.timeline = (ctx, d) => {
  const f = ctx.params?.k || "";
  const items = healthTimeline(d, { kinds: f ? [f] : null });
  const kinds = ["appointment", "labresult", "vaccination", "medhistory", "medication"];
  const years = new Map();
  for (const x of items) { const y = x.date ? x.date.slice(0, 4) : "Undated"; if (!years.has(y)) years.set(y, []); years.get(y).push(x); }
  return `<div class="prs-chips" role="group" aria-label="Show">${[["", "Everything"], ...kinds.map((x) => [x, MED_KIND[x][0]])].map(([v, l]) => `<button type="button" class="srcchip${f === v ? " on" : ""}" aria-pressed="${f === v}" data-act="mdr-k" data-v="${v}">${esc(l)}</button>`).join("")}</div>
    ${items.length ? [...years.entries()].map(([y, xs]) => `<section class="mdr-year"><h2>${esc(y)}</h2><ol class="mdr-tl">${xs.map((x) => `<li class="k-${x.kind}">${edit(x.kind, { id: String(x.id).replace(/:end$/, "") }, `<span class="mdr-dot">${icon(MED_KIND[x.kind][1])}</span><span class="dl-d"><b>${esc(x.date ? shortDate(x.date) : "—")}</b></span><span><b>${esc(x.title)}</b><small>${esc([MED_KIND[x.kind][0], x.sub].filter(Boolean).join(" · "))}</small></span>`)}</li>`).join("")}</ol></section>`).join("") : section("", `<p class="hint">Nothing recorded${f ? " of this kind" : ""} yet.</p>`)}`;
};
R.acts["mdr-k"] = (el) => { H.setRouteParams({ t: "timeline", ...(el.dataset.v ? { k: el.dataset.v } : {}) }); return false; };
PANES.labs = (ctx, d) => {
  const tests = labTests(d.labresults);
  const sel = ctx.params?.test || tests[0]?.test;
  const h = sel ? labHistory(d.labresults, sel) : null;
  let chart = "";
  if (h) {
    const pts = h.points.filter((p) => p.n != null);
    if (pts.length >= 2) {
      // a generous scale so a small change isn't drawn as a cliff (the chart shows what was recorded, not a verdict)
      const lo = Math.min(...pts.map((p) => p.n)), hi = Math.max(...pts.map((p) => p.n)), mean = (lo + hi) / 2;
      const pad = Math.max((hi - lo) * 0.5, Math.abs(mean) * 0.15, 1), min = lo - pad, span = hi - lo + 2 * pad;
      const W = 600, Hh = 160, x = (i) => 30 + (i / (pts.length - 1)) * (W - 60), y = (v) => 20 + (1 - (v - min) / span) * (Hh - 40);
      chart = `<svg class="mdr-ch" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(`${h.test} over time: ${pts.map((p) => `${p.date} ${p.value}`).join(", ")}`)}"><polyline points="${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.n).toFixed(1)}`).join(" ")}"/>${pts.map((p, i) => `<g><circle cx="${x(i).toFixed(1)}" cy="${y(p.n).toFixed(1)}" r="4"/><text x="${x(i).toFixed(1)}" y="${(y(p.n) - 10).toFixed(1)}" text-anchor="middle">${esc(p.value)}</text></g>`).join("")}</svg><p class="hint small">A line through the values as printed${h.unit ? ` (${esc(h.unit)})` : ""}. No target lines are drawn: compare each result with the range printed on it, or ask whoever ordered the test.</p>`;
    }
  }
  return `<div class="mdr-labs">
    <div role="complementary" class="mdr-tests">${tests.length ? `<ul>${tests.map((x) => `<li><button type="button" class="${x.test === h?.test ? "on" : ""}" data-act="mdr-test" data-v="${esc(x.test)}"><b>${esc(x.test)}</b><small>${plural(x.n, "result")} · ${esc(dd(x.last))}</small></button></li>`).join("")}</ul>` : ""}${add("labresult", "Add a result")}</div>
    <div>${h ? section(h.test, `${chart}<table class="mdr-t"><thead><tr><th>Date</th><th>Result</th><th>Range (as printed)</th><th>Lab flag</th></tr></thead><tbody>${h.points.slice().reverse().map((p) => `<tr><td>${esc(dd(p.date))}</td><td>${edit("labresult", p, `${esc(p.value)}${p.unit ? ` <small>${esc(p.unit)}</small>` : ""}`, "inl")}</td><td>${esc(p.range || "—")}</td><td>${esc(p.flag || "—")}</td></tr>`).join("")}</tbody></table>${h.unitChanges.length ? `<p class="hint small">Some results use a different unit (${esc(h.unitChanges.join(", ") || "none")}): they're listed but not drawn, and never converted.</p>` : ""}`, { ico: "flask" }) : section("", `<p class="hint">No results yet. Type them in exactly as the report shows them, with the unit and range.</p>`)}</div>
  </div>`;
};
PANES.meds = (ctx, d, k) => {
  const rows = d.medications.slice().sort((a, b) => ({ active: 0, paused: 1, stopped: 2 }[a.status || "active"] - { active: 0, paused: 1, stopped: 2 }[b.status || "active"]) || a.name.localeCompare(b.name));
  const prov = (id) => byId(ctx.state, "provider", id)?.name;
  return section("Medications and supplements", rows.length ? `<ul class="mdr-list">${rows.map((m) => `<li class="${m.status === "stopped" ? "off" : ""}">${edit("medication", m, `<span class="mdr-i">${icon(m.kind === "supplement" ? "leaf" : "pill")}</span><span><b>${esc(m.name)}${m.dose ? ` <em>${esc(m.dose)}</em>` : ""}</b><small>${esc([m.schedule, m.purpose ? `for ${m.purpose}` : "", prov(m.prescriberId) ? `by ${prov(m.prescriberId)}` : "", m.start ? `since ${dd(m.start)}` : "", m.status && m.status !== "active" ? m.status : "", m.refillOn ? `refill by ${shortDate(m.refillOn)}` : ""].filter(Boolean).join(" · "))}</small></span>`)}</li>`).join("")}</ul>` : `<p class="hint small">Nothing recorded.</p>`, { ico: "pill", action: add("medication", "Add") });
};
PANES.vaccines = (ctx, d, k) => {
  const rows = d.vaccinations.slice().sort((a, b) => b.date.localeCompare(a.date));
  return section("Vaccinations", rows.length ? `<ul class="mdr-list">${rows.map((v) => `<li class="${v.nextDue && v.nextDue < k ? "late" : ""}">${edit("vaccination", v, `<span class="dl-d"><b>${esc(shortDate(v.date))}</b><small>${v.date.slice(0, 4)}</small></span><span><b>${esc(v.name)}</b><small>${esc([v.dose, v.nextDue ? `next dose ${v.nextDue < k ? "was " : ""}${relDays(v.nextDue, k)} (date you entered)` : ""].filter(Boolean).join(" · "))}</small></span>`)}</li>`).join("")}</ul>` : `<p class="hint small">Nothing recorded.</p>`, { ico: "droplet", action: add("vaccination", "Add") });
};
PANES.history = (ctx, d) => {
  const groups = {};
  for (const h of d.medhistorys) (groups[h.kind || "other"] ||= []).push(h);
  return `<div class="mdr-cols">${Object.keys(HISTORY_KIND).filter((x) => groups[x]).map((x) => section(HISTORY_KIND[x], `<ul class="mdr-list">${groups[x].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map((h) => `<li>${edit("medhistory", h, `<span><b>${esc(h.title)}</b><small>${esc([h.date ? dd(h.date) : "", h.end ? `to ${dd(h.end)}` : "", h.status, h.bodyPart, h.severity].filter(Boolean).join(" · "))}</small></span>`)}</li>`).join("")}</ul>`, { ico: x === "allergy" ? "alert" : "history" })).join("") || section("", `<p class="hint">Conditions, allergies, surgeries, injuries, symptoms, family history and milestones, in your own words.</p>`)}</div>
    <p>${add("medhistory", "Add to your history", "primary")}</p>`;
};
PANES.team = (ctx, d) => section("Care team", d.providers.length ? `<ul class="mdr-list">${d.providers.sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<li>${edit("provider", p, `<span class="mdr-i">${icon(p.type === "pharmacy" ? "pill" : p.type === "dentist" ? "tooth" : "user")}</span><span><b>${esc(p.name)}</b><small>${esc([p.specialty || p.type, p.phone].filter(Boolean).join(" · "))}</small></span>`)}${p.phone ? `<a class="btn xs ghost" href="tel:${esc(p.phone.replace(/[^\d+]/g, ""))}" aria-label="Call ${esc(p.name)}">${icon("phone")}</a>` : ""}</li>`).join("")}</ul>` : `<p class="hint small">Doctors, dentists, pharmacies and clinics you use.</p>`, { ico: "users", action: add("provider", "Add") });

R.quick.push({ id: "med-appt", label: "Health appointment", icon: "steth", dept: "health", act: "hq-new", data: { kind: "appointment" }, words: "doctor dentist appointment checkup medical" }, { id: "med-lab", label: "Lab result", icon: "flask", dept: "health", act: "hq-new", data: { kind: "labresult" }, words: "blood test lab result medical" });
