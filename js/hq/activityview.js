/* Ash HQ: the unified activity timeline page (#/timeline, Sprint 11 §18).
   Built fresh on every draw from the records that hold the facts
   (js/hq/activity.js); nothing is stored or copied. Zoom (day, week, month,
   year), move through time, filter by source, department or words, show only
   highlights, and open an item to see what's related (same trip, same people,
   same day). Private groups follow "Private items in search". */
import { esc, icon, header, empty, timeText, shortDate } from "./kit.js";
import { R, H, list } from "./registry.js";
import { hqOf } from "./records.js";
import { SOURCES, ZOOMS, rangeOf, activityItems, filterActivity, groupActivity, relatedTo, onThisDay, sourceCounts } from "./activity.js";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const setP = (patch) => { const next = { ...(H.ctx().params || {}), ...patch }; for (const k of Object.keys(next)) if (next[k] === "" || next[k] == null) delete next[k]; H.setRouteParams(next); };

function input(st) {
  return {
    events: list(st, "event"), txns: list(st, "txn"), trips: list(st, "trip"), reservations: list(st, "reservation"), experiences: list(st, "experience"),
    interactions: list(st, "interaction"), people: list(st, "person"), projects: list(st, "project"), goals: list(st, "goal"), studies: list(st, "study"),
    topics: list(st, "topic"), docs: list(st, "doc"), appointments: list(st, "appointment"), labresults: list(st, "labresult"), vaccinations: list(st, "vaccination"),
    decisions: list(st, "decision"), bridged: list(st, "bridged"),
  };
}
function rangeLabel(r) {
  const y = (k) => k.slice(0, 4);
  if (r.zoom === "day") { const d = new Date(`${r.from}T12:00:00Z`); return `${WD[d.getUTCDay()]}, ${shortDate(r.from)} ${y(r.from)}`; }
  if (r.zoom === "week") return `${shortDate(r.from)} – ${shortDate(r.to)} ${y(r.to)}`;
  if (r.zoom === "month") return `${MO_LONG[Number(r.from.slice(5, 7)) - 1]} ${y(r.from)}`;
  return y(r.from);
}
function dayHead(key, zoom, today) {
  if (zoom === "year") return `<div class="atl-dh"><b>${esc(MO_LONG[Number(key.slice(5, 7)) - 1])}</b><small>${key.slice(0, 4)}</small></div>`;
  const d = new Date(`${key}T12:00:00Z`);
  return `<div class="atl-dh${key === today ? " today" : ""}"><b>${d.getUTCDate()}</b><small>${WD[d.getUTCDay()]}${key === today ? " · today" : ""}</small></div>`;
}
function itemRow(x, open, all, today) {
  const s = SOURCES[x.src];
  const rel = open ? relatedTo(x, all) : [];
  return `<li class="atl-i${x.planned ? " planned" : ""}${x.highlight ? " hi" : ""}${open ? " open" : ""}" style="--acc: var(--a-${s.dept}, var(--t3))">
    <span class="atl-dot" aria-hidden="true">${icon(s.ico)}</span>
    <div class="atl-b">
      <button type="button" class="atl-t" data-act="atl-open" data-id="${esc(x.id)}" aria-expanded="${open}"><b>${esc(x.title)}</b>${x.highlight ? `<span class="atl-star" aria-label="Highlight">${icon("star")}</span>` : ""}</button>
      <small>${x.time ? `${esc(timeText(x.time))} · ` : ""}${esc(s.label)}${x.detail ? ` · ${esc(x.detail)}` : ""}${x.end && x.end !== x.date ? ` · until ${esc(shortDate(x.end))}` : ""}${x.planned ? ` · <em>planned</em>` : ""}</small>
      ${open ? `<div class="atl-more"><div class="atl-acts"><a class="btn xs" href="${esc(x.href)}">${icon("external")}<span>Open</span></a>${x.ext && /^https:\/\//.test(x.ext) ? `<a class="btn xs ghost" href="${esc(x.ext)}" target="_blank" rel="noopener noreferrer">Open in ${esc(s.label)}</a>` : ""}${x.date <= today || x.planned ? `<a class="btn xs ghost" href="#/calendar?v=day&d=${esc(x.date)}">${icon("calendar")}<span>That day</span></a>` : ""}</div>
        ${rel.length ? `<p class="hs-l">Related</p><ul class="atl-rel">${rel.map((y) => `<li style="--acc: var(--a-${SOURCES[y.src].dept}, var(--t3))"><button type="button" class="linkbtn" data-act="atl-jump" data-id="${esc(y.id)}" data-d="${esc(y.date)}"><span class="atl-mini" aria-hidden="true"></span><span>${esc(y.title)}</span><small>${esc(shortDate(y.date))} · ${esc(SOURCES[y.src].label)}</small></button></li>`).join("")}</ul>` : `<p class="hint small">Nothing else shares its trip, people or day in this view.</p>`}</div>` : ""}
    </div>
  </li>`;
}

R.pages.timeline = {
  title: "Timeline",
  render: (ctx) => {
    const st = ctx.state, today = ctx.today, P = ctx.params || {};
    const hq = hqOf(st);
    const privateOk = hq.privacy.searchSensitive !== false;
    const r = rangeOf(P.z || "week", P.d || today);
    const chosen = String(P.s || "").split(",").filter((x) => SOURCES[x]);
    const d = input(st);
    const all = activityItems(d, { from: r.from, to: r.to, today, cur: hq.wealth.currency, privateOk });
    const counts = sourceCounts(all);
    const shown = filterActivity(all, { sources: chosen, q: P.q || "", highlights: P.h === "1" });
    const groups = groupActivity(shown, r.zoom);
    const memories = r.from <= today && r.to >= today && r.zoom !== "year" ? onThisDay(d, today, { cur: hq.wealth.currency, privateOk }) : [];
    const chips = Object.keys(SOURCES).filter((k) => counts[k] || chosen.includes(k));
    const cap = r.zoom === "year" ? 8 : 200;
    return `${header(ctx, { title: "Timeline", sub: "Everything that happened and is planned, across departments, in one line. Built from your records; nothing is copied." })}
      <div class="atl-bar" role="toolbar" aria-label="Timeline range">
        <div class="seg atl-zoom" role="group" aria-label="Zoom">${ZOOMS.map((z) => `<button type="button" class="${r.zoom === z ? "on" : ""}" data-act="atl-zoom" data-z="${z}" aria-pressed="${r.zoom === z}">${z[0].toUpperCase() + z.slice(1)}</button>`).join("")}</div>
        <div class="atl-nav"><button type="button" class="iconbtn" data-act="atl-go" data-d="${r.prev}" aria-label="Earlier">${icon("chevl")}</button><b class="atl-range">${esc(rangeLabel(r))}</b><button type="button" class="iconbtn" data-act="atl-go" data-d="${r.next}" aria-label="Later">${icon("chevr")}</button>
          ${r.from <= today && r.to >= today ? "" : `<button type="button" class="btn xs ghost" data-act="atl-go" data-d="${today}">Today</button>`}
          <label class="atl-date"><span class="sr-only">Go to a date</span><input type="date" value="${esc(r.anchor)}" data-act-change="atl-date"></label></div>
        <form class="atl-q" data-form="atl-q" role="search">${icon("search")}<input name="q" value="${esc(P.q || "")}" placeholder="Filter by words" aria-label="Filter the timeline by words"></form>
      </div>
      <div class="atl-chips" role="group" aria-label="Sources">
        <button type="button" class="srcchip${P.h === "1" ? " on" : ""}" data-act="atl-hi" aria-pressed="${P.h === "1"}">${icon("star")}<span>Highlights</span></button>
        ${chips.map((k) => `<button type="button" class="srcchip${chosen.includes(k) ? " on" : ""}" style="--acc: var(--a-${SOURCES[k].dept}, var(--t3))" data-act="atl-src" data-s="${k}" aria-pressed="${chosen.includes(k)}"><span class="atl-mini" aria-hidden="true"></span><span>${esc(SOURCES[k].label)}</span><em>${counts[k] || 0}</em></button>`).join("")}
        ${chosen.length || P.q || P.h ? `<button type="button" class="linkbtn" data-act="atl-clear">Clear filters</button>` : ""}
      </div>
      ${memories.length ? `<section class="card atl-otd"><h2 class="atl-h2">${icon("history")} On this day</h2><ul>${memories.map((m) => `<li><b>${m.year}</b><span>${m.items.map((x) => `<a href="${esc(x.href)}">${esc(x.title)}</a>`).join(", ")}</span></li>`).join("")}</ul></section>` : ""}
      <section class="card atl">
        ${groups.length ? `<ol class="atl-days">${groups.map((g) => `<li class="atl-day">${dayHead(g.key, r.zoom, today)}<ul class="atl-list">${g.items.slice(0, cap).map((x) => itemRow(x, P.i === x.id, all, today)).join("")}</ul>${g.items.length > cap ? `<button type="button" class="linkbtn atl-moreb" data-act="atl-month" data-d="${g.key}-01">${g.items.length - cap} more in ${esc(MO_LONG[Number(g.key.slice(5, 7)) - 1])}</button>` : ""}</li>`).join("")}</ol>`
          : empty({ ico: "timeline", title: all.length ? "Nothing matches these filters" : "Nothing recorded for this stretch", text: all.length ? "Clear the filters to see everything in this range." : "Events, spending, trips, moments with people, projects, goals, learning and more appear here once they're in Ash HQ. Empty days are just empty, never counted as missed." })}
        <p class="hint small atl-foot">${icon("lock")} Journals are never shown here.${privateOk ? " Private groups (money, people, trips, documents, decisions, medical) are shown because private items are allowed in search." : " Private groups (money, people, trips, documents, decisions, medical) are hidden: turn on “Private items in search” in Settings → Privacy & data to include them."}</p>
      </section>`;
  },
};

R.acts["atl-zoom"] = (el) => { setP({ z: el.dataset.z, i: "" }); return false; };
R.acts["atl-go"] = (el) => { setP({ d: el.dataset.d, i: "" }); return false; };
R.acts["atl-month"] = (el) => { setP({ z: "month", d: el.dataset.d, i: "" }); return false; };
R.acts["atl-date"] = (el) => { if (/^\d{4}-\d{2}-\d{2}$/.test(el.value)) setP({ d: el.value, i: "" }); return false; };
R.acts["atl-open"] = (el) => { setP({ i: H.ctx().params?.i === el.dataset.id ? "" : el.dataset.id }); return false; };
R.acts["atl-jump"] = (el) => { const r = rangeOf(H.ctx().params?.z || "week", H.ctx().params?.d || H.ctx().today); setP(el.dataset.d >= r.from && el.dataset.d <= r.to ? { i: el.dataset.id } : { d: el.dataset.d, i: el.dataset.id }); return false; };
R.acts["atl-hi"] = () => { setP({ h: H.ctx().params?.h === "1" ? "" : "1" }); return false; };
R.acts["atl-src"] = (el) => {
  const cur = String(H.ctx().params?.s || "").split(",").filter(Boolean);
  const next = cur.includes(el.dataset.s) ? cur.filter((x) => x !== el.dataset.s) : [...cur, el.dataset.s];
  setP({ s: next.join(",") });
  return false;
};
R.acts["atl-clear"] = () => { setP({ s: "", q: "", h: "" }); return false; };
R.forms["atl-q"] = (f) => { setP({ q: f.elements.q.value.trim().slice(0, 80) }); };
