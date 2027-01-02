/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Life archive (#/archive) in Lifestyle.
   A timeline of your life from what's already recorded (experiences, trips,
   highlighted moments with people, goals reached), revisited by year,
   person, place or theme, with each year's highlights you flagged, your
   favourites, and the bucket list. Nothing is ranked or scored; places are
   only what you typed. Logic in lifearchive.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, MO } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hue, initials } from "./ix.js";
import { THEME, archiveEntries, filterArchive, archiveYears, yearHighlights, peopleIn, bucketList } from "./lifearchive.js";

const KIND_ICO = { experience: "sparkles", trip: "plane", moment: "heart", goal: "flag" };
const personName = (st, id) => byId(st, "person", id)?.name || "Someone";

R.pages.archive = {
  title: "Life archive",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, p = ctx.params || {};
    const all = archiveEntries({ experiences: list(st, "experience"), trips: list(st, "trip"), interactions: list(st, "interaction"), goals: list(st, "goal", { archived: true }) }, k);
    const shown = filterArchive(all, { year: p.y || "", person: p.p || "", place: p.pl || "", theme: p.th || "" });
    const years = archiveYears(all), who = peopleIn(all).slice(0, 12);
    const bucket = bucketList(list(st, "experience"));
    const chip = (key, val, label) => `<button type="button" class="srcchip${(p[key] || "") === val ? " on" : ""}" aria-pressed="${(p[key] || "") === val}" data-act="ar-f" data-k="${key}" data-v="${esc(val)}">${label}</button>`;
    const themes = [...new Set(all.map((e) => e.theme))].filter((x) => THEME[x]);
    const byYear = new Map();
    for (const e of shown) { const y = e.date.slice(0, 4); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(e); }
    const card = (e) => `<li class="ar-e k-${e.kind}${e.highlight || e.favorite ? " hl" : ""}" style="--h:${hue(e.theme)}">
      <span class="ar-dot">${icon(KIND_ICO[e.kind])}</span>
      ${e.href ? `<a class="ar-b" href="${e.href}">` : `<button type="button" class="ar-b" data-act="${e.kind === "experience" ? "hq-edit" : e.kind === "moment" ? "pp-log" : "hq-edit"}" data-kind="${e.kind === "experience" ? "experience" : "interaction"}" data-id="${esc(e.id)}">`}
        <span class="ar-d">${esc(shortDate(e.date))}${e.end && e.end !== e.date ? `–${esc(shortDate(e.end))}` : ""}</span>
        <b>${esc(e.title)}${e.favorite ? ` ${icon("star")}` : ""}</b>
        <small>${esc([THEME[e.theme], e.place, e.people.map((id) => personName(st, id)).join(", ")].filter(Boolean).join(" · "))}</small>
      ${e.href ? "</a>" : "</button>"}</li>`;
    return `${header(ctx, { title: "Life archive", sub: "The things you've lived, from what you've recorded: revisit a year, a person, a place or a theme.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="experience" data-preset='${esc(JSON.stringify({ status: "done", kind: "memory", date: k }))}'>${icon("plus")}<span>Add a memory</span></button>` })}
      ${all.length ? `<div class="ar-years" role="group" aria-label="Year">${chip("y", "", "All years")}${years.map((y) => chip("y", y.year, `${y.year} <small>${y.n}</small>`)).join("")}</div>
      <div class="ar-filters">${themes.length > 1 ? `<div class="prs-chips" role="group" aria-label="Theme">${chip("th", "", "Every theme")}${themes.map((x) => chip("th", x, esc(THEME[x]))).join("")}</div>` : ""}
        ${who.length ? `<div class="prs-chips ar-who" role="group" aria-label="With">${chip("p", "", "Anyone")}${who.map((x) => chip("p", x.id, `<span class="kx-av" style="--h:${hue(x.id)}">${esc(initials(personName(st, x.id)))}</span>${esc(personName(st, x.id))}`)).join("")}</div>` : ""}
        <form class="kn-search" data-form="ar-place" role="search"><span class="kx-sv">${icon("pin")}<input name="pl" value="${esc(p.pl || "")}" placeholder="A place you wrote down" aria-label="Filter by place"></span></form></div>
      <div class="ar-cols"><div>
        ${p.y && yearHighlights(all, p.y).length ? section(`${p.y}, in highlights`, `<ul class="ar-hl">${yearHighlights(all, p.y).map((e) => `<li style="--h:${hue(e.theme)}"><span>${icon(KIND_ICO[e.kind])}</span><b>${esc(e.title)}</b><small>${esc(MO[Number(e.date.slice(5, 7)) - 1])}</small></li>`).join("")}</ul><p class="hint small">The ones you marked as highlights or favourites. Nothing is picked for you.</p>`, { ico: "sparkles" }) : ""}
        ${shown.length ? [...byYear.entries()].map(([y, es]) => `<section class="ar-year"><h2>${esc(y)} <small>${plural(es.length, "entry", "entries")}</small></h2><ol class="ar-tl">${es.map(card).join("")}</ol></section>`).join("") : section("", `<p class="hint">Nothing matches. Try another year, person or place.</p>`)}
      </div>
      <div role="complementary" class="ar-side">
        ${section("Bucket list", bucket.length ? `<ul class="mdr-list">${bucket.slice(0, 12).map((e) => `<li><span><b>${esc(e.title)}</b><small>${esc([e.status === "planned" ? (e.date ? `planned for ${shortDate(e.date)}` : "planned") : "someday", e.place].filter(Boolean).join(" · "))}</small></span><button type="button" class="btn xs" data-act="ar-did" data-id="${esc(e.id)}">${icon("check")}<span>Did it</span></button></li>`).join("")}</ul>` : `<p class="hint small">Things you'd like to do one day.</p>`, { ico: "compass", action: `<button type="button" class="btn sm" data-act="hq-new" data-kind="experience" data-preset='${esc(JSON.stringify({ kind: "bucket", status: "someday" }))}'>${icon("plus")}<span>Add</span></button>` })}
        ${(() => { const fav = all.filter((e) => e.favorite).slice(0, 8); return fav.length ? section("Favourites", `<ul class="mdr-list">${fav.map((e) => `<li><span><b>${esc(e.title)}</b><small>${esc(e.date.slice(0, 4))}</small></span></li>`).join("")}</ul>`, { ico: "star" }) : ""; })()}
      </div></div>`
      : section("", empty({ ico: "timeline", title: "Your life, as you lived it", text: "Memories, adventures, celebrations and firsts. Finished trips and the moments you mark as highlights with people join in on their own.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="experience" data-preset='${esc(JSON.stringify({ status: "done", kind: "memory", date: k }))}'>Add a memory</button>` }))}
      <p class="hint small">${icon("lock")} Places are only the words you typed; Ash never tracks where you are. Journals and health records aren't part of the archive.</p>`;
  },
};
R.acts["ar-f"] = (el) => { const p = { ...(H.ctx().params || {}) }; if (el.dataset.v && p[el.dataset.k] !== el.dataset.v) p[el.dataset.k] = el.dataset.v; else delete p[el.dataset.k]; H.setRouteParams(p); return false; };
R.forms["ar-place"] = (f) => { const p = { ...(H.ctx().params || {}) }; const v = f.elements.pl.value.trim(); if (v) p.pl = v; else delete p.pl; H.setRouteParams(p); return false; };
R.acts["ar-did"] = (el) => {
  const e = byId(H.state(), "experience", el.dataset.id); if (!e) return false;
  if (saveRecord("experience", { ...e, status: "done", date: e.date && e.date <= H.ctx().today ? e.date : H.ctx().today }, { silent: true })) H.toast("Into the archive", { label: "Open", run: () => H.runAct("hq-edit", { kind: "experience", id: e.id }) });
  return false;
};
