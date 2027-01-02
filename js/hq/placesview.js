/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §9: the places library (#/places, Lifestyle).
   Every place you know in one list (Travel's places and Food's restaurants,
   read where they live), filtered by kind, status, city or words; a plot of
   the ones with coordinates (no map tiles, no mapping service, no location
   tracking); "Where to go?" from your own records with the reasons; and a
   profile per place: visits with who came, what to order, trips, moments
   that mention it, and a link that opens it in your own maps.
   Logic in places.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays, money } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { people as peoplePick, segmented, toggle } from "./ix.js";
import { PLACE_CATS, PLACE_GROUPS, PLACE_STATUS, OCCASIONS, allPlaces, filterPlaces, citiesOf, plotPlaces, mapsLink, recommendPlaces, placeStory, withVisit } from "./places.js";

const STATUS_ICO = { favorite: "star", visited: "check", wishlist: "spark", saved: "bookmark" };
const price = (n) => (n ? "$".repeat(n) : "");
const libOf = (st) => ({ places: list(st, "place"), restaurants: list(st, "restaurant"), persons: list(st, "person"), trips: list(st, "trip"), experiences: list(st, "experience") });
const href = (p) => `#/places?id=${encodeURIComponent(p.id)}&k=${p.k}`;
const stars = (n) => (n ? `<span class="plx-stars" aria-label="${n} out of 5">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>` : "");

function card(p) {
  const [lab, ico] = PLACE_CATS[p.cat] || PLACE_CATS.other;
  return `<li><a class="card plx-c s-${p.status}" href="${href(p)}"><span class="plx-i">${icon(ico)}</span>
    <span class="plx-b"><b>${esc(p.name)}</b><small>${esc([lab, p.area && p.area !== p.city ? p.area : "", p.city].filter(Boolean).join(" · "))}</small>
      <span class="plx-m">${[p.status !== "saved" ? `<em class="plx-st">${icon(STATUS_ICO[p.status])}${esc(PLACE_STATUS[p.status])}</em>` : "", stars(p.rating), p.price ? `<em>${price(p.price)}</em>` : "", p.visits.length ? `<em>${plural(p.visits.length, "visit")}</em>` : ""].filter(Boolean).join("")}</span></span>
    ${p.k === "restaurant" || p.also.length ? `<span class="plx-src" title="Saved in Food">${icon("utensils")}</span>` : ""}</a></li>`;
}

function mapCard(shown) {
  const W = 420, H = 260;
  const m = plotPlaces(shown, W, H);
  if (!m.pts.length) return `<section class="card plx-map empty"><div class="cardhead"><h2 data-ico="map">Map</h2></div><p class="hint small">${icon("pin")} Places show here once they have coordinates. Add them in a place's editor, copied from a map you trust. Nothing is looked up or tracked.</p></section>`;
  return `<section class="card plx-map"><div class="cardhead"><h2 data-ico="map">Map</h2><span class="hint small">${m.spanKm ? `about ${m.spanKm} km across` : "one spot"}</span></div>
    <svg class="plx-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="Places plotted by their coordinates">
      <defs><pattern id="plx-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" class="plx-gl"/></pattern></defs>
      <rect width="${W}" height="${H}" fill="url(#plx-grid)" class="plx-bg"/>
      ${m.pts.map(({ x, y, p }) => `<a href="${href(p)}" class="plx-pt s-${p.status}"><title>${esc(`${p.name}${p.city ? `, ${p.city}` : ""} (${PLACE_STATUS[p.status]})`)}</title><circle cx="${x}" cy="${y}" r="9" class="plx-halo"/><circle cx="${x}" cy="${y}" r="5.5" class="plx-dot"/>${m.pts.length <= 14 ? `<text x="${x > W * 0.62 ? x - 11 : x + 11}" y="${y + 4}"${x > W * 0.62 ? ' text-anchor="end"' : ""}>${esc(p.name.length > 22 ? `${p.name.slice(0, 21)}…` : p.name)}</text>` : ""}</a>`).join("")}
    </svg>
    <div class="plx-leg">${Object.entries(PLACE_STATUS).filter(([s]) => m.pts.some((x) => x.p.status === s)).map(([s, l]) => `<span class="s-${s}"><i></i>${esc(l)}</span>`).join("")}${m.missing ? `<span class="plx-miss">${plural(m.missing, "place")} without coordinates</span>` : ""}</div>
    <p class="hint small">Positions from the coordinates you entered, with no map tiles or mapping service. Tap a point to open the place.</p></section>`;
}

function recCard(ctx, all) {
  const st = ctx.state, want = H.ui.plRec || null;
  const tagged = [...new Set(all.flatMap((p) => p.occasions))].filter((o) => !OCCASIONS.includes(o));
  const cities = citiesOf(all);
  const ppl = list(st, "person").slice(0, 24).map((p) => ({ id: p.id, name: p.name }));
  const names = Object.fromEntries(list(st, "person").map((p) => [p.id, p.name]));
  const res = want ? recommendPlaces(all, { ...want, today: ctx.today }, { names }).slice(0, 5) : [];
  return `<section class="card plx-rec"><div class="cardhead"><h2 data-ico="compass">Where to go?</h2></div>
    <form data-form="pl-rec" class="plx-rf">
      <div class="plx-rg"><label><span>Kind</span><select name="group"><option value="">Anything</option>${Object.entries(PLACE_GROUPS).filter(([g]) => g !== "other" && g !== "travel").map(([g, l]) => `<option value="${g}"${want?.group === g ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label><span>Occasion</span><select name="occasion"><option value="">Any</option>${[...OCCASIONS, ...tagged].map((o) => `<option${want?.occasion === o ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>
      <label><span>City</span><select name="city"><option value="">Anywhere</option>${cities.map((c) => `<option${want?.city === c.city ? " selected" : ""}>${esc(c.city)}</option>`).join("")}</select></label></div>
      ${segmented({ name: "budget", value: String(want?.budget || ""), label: "Budget", options: [["", "Any"], ["1", "$"], ["2", "$$"], ["3", "$$$"], ["4", "$$$$"]] })}
      ${ppl.length ? peoplePick({ name: "people", value: want?.people || [], list: ppl, label: "Who's coming", withMe: false }) : ""}
      ${toggle({ name: "fresh", checked: !!want?.fresh, label: "Somewhere new", hint: "Favour places on your want-to-visit list" })}
      <button class="btn primary">${icon("search")}<span>Suggest</span></button>
    </form>
    ${want ? res.length ? `<ol class="plx-res">${res.map((r) => `<li><a href="${href(r.p)}"><b>${esc(r.p.name)}</b><small>${esc([PLACE_CATS[r.p.cat]?.[0], r.p.city, price(r.p.price)].filter(Boolean).join(" · "))}</small><span>${r.why.map((w) => `<em>${esc(w)}</em>`).join("")}</span></a></li>`).join("")}</ol><p class="hint small">${icon("info")} From your own ratings, tags, visits and notes only. Opening hours and live details aren't known here; check before you go.</p>`
      : `<p class="hint small">Nothing in your places matches all of that. Try fewer filters, or save more places.</p>` : ""}
  </section>`;
}

R.pages.places = {
  title: "Places",
  render: (ctx) => {
    const st = ctx.state, p = ctx.params || {};
    const all = allPlaces(libOf(st));
    if (p.id) return profile(ctx, all, p.id, p.k || "place");
    const f = { group: p.g || "", status: p.st || "", city: p.c || "", q: p.q || "" };
    const shown = filterPlaces(all, f);
    const cities = citiesOf(all);
    const groups = Object.entries(PLACE_GROUPS).filter(([g]) => all.some((x) => x.group === g));
    const byStatus = ["favorite", "visited", "wishlist", "saved"].map((s) => [s, shown.filter((x) => x.status === s).sort((a, b) => (b.rating || 0) - (a.rating || 0) || a.name.localeCompare(b.name))]).filter(([, l]) => l.length);
    return `${header(ctx, { title: "Places", sub: "Restaurants, cafés, gyms, parks, museums, hotels and the places you want to go: one library. Nothing tracks where you are.", actions: `<button type="button" class="btn primary" data-act="place-new" data-status="saved">${icon("plus")}<span>Save a place</span></button>` })}
    ${all.length ? `<div class="plx-bar">
      <div class="kx-seg sm" role="group" aria-label="Kind"><button type="button" class="kx-sgb${!f.group ? " on" : ""}" aria-pressed="${!f.group}" data-act="pl-f" data-key="g" data-v="">All · ${all.length}</button>${groups.map(([g, l]) => `<button type="button" class="kx-sgb${f.group === g ? " on" : ""}" aria-pressed="${f.group === g}" data-act="pl-f" data-key="g" data-v="${g}">${esc(l)} · ${all.filter((x) => x.group === g).length}</button>`).join("")}</div>
      <div class="plx-fl"><select aria-label="Status" data-act-change="pl-fs" data-key="st"><option value="">Any status</option>${Object.entries(PLACE_STATUS).map(([s, l]) => `<option value="${s}"${f.status === s ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>
      ${cities.length > 1 ? `<select aria-label="City" data-act-change="pl-fs" data-key="c"><option value="">Every city</option>${cities.map((c) => `<option${f.city === c.city ? " selected" : ""}>${esc(c.city)}</option>`).join("")}</select>` : ""}
      <form data-form="pl-q" class="plx-q" role="search"><input type="search" name="q" value="${esc(f.q)}" placeholder="Name, dish, tag…" aria-label="Search places"></form></div></div>
      <div class="plx-grid"><div class="plx-main">${byStatus.length ? byStatus.map(([s, l]) => section(PLACE_STATUS[s], `<ul class="plx-list">${l.map(card).join("")}</ul>`, { ico: STATUS_ICO[s] })).join("")
        : section("", `<p class="hint">No places match. <button type="button" class="linkish" data-act="pl-clear">Clear the filters</button></p>`)}</div>
      <div class="plx-side" role="complementary" aria-label="Map and suggestions">${mapCard(shown)}${recCard(ctx, all)}</div></div>`
      : section("", empty({ ico: "pin", title: "Your places, all in one library", text: "Save the restaurants, cafés, gyms, parks and hotels you like, and the ones you want to try. Food's restaurants and Travel's destinations show here too.", action: `<button type="button" class="btn primary" data-act="place-new" data-status="saved">Save a place</button>` }))}`;
  },
};

function profile(ctx, all, id, k) {
  const st = ctx.state;
  const p = all.find((x) => x.id === id && x.k === k) || all.find((x) => x.also.some((a) => a.id === id && a.k === k));
  if (!p) return `${header(ctx, { title: "Place not found" })}${section("", `<p class="hint">It may have been deleted. <a class="linkish" href="#/places">All places</a></p>`)}`;
  const [lab, ico] = PLACE_CATS[p.cat] || PLACE_CATS.other;
  const s = placeStory(p, libOf(st));
  const link = mapsLink(p);
  const cur = hqOf(st).wealth.currency;
  const ppl = list(st, "person").slice(0, 24).map((x) => ({ id: x.id, name: x.name }));
  const spent = s.visits.filter((v) => v.cost != null).reduce((a, v) => a + v.cost, 0);
  return `${header(ctx, { title: p.name, sub: [lab, p.area, p.city, p.country].filter(Boolean).join(" · "), actions: `<a class="btn ghost" href="#/places">${icon("back")}<span>All places</span></a><button type="button" class="btn" data-act="hq-edit" data-kind="${p.k}" data-id="${esc(p.id)}">${icon("edit")}<span>Edit</span></button>` })}
  <section class="card plx-hero s-${p.status}"><span class="plx-hi">${icon(ico)}</span><div class="plx-hb">
    <div class="plx-m">${`<em class="plx-st">${icon(STATUS_ICO[p.status])}${esc(PLACE_STATUS[p.status])}</em>`}${stars(p.rating)}${p.price ? `<em>${price(p.price)}</em>` : ""}${p.last ? `<em>Last visit ${esc(relDays(p.last, ctx.today))}</em>` : ""}</div>
    ${p.occasions.length || p.tags.length ? `<div class="plx-tags">${[...p.occasions, ...p.tags].map((t) => `<span class="hq-chip">${esc(t)}</span>`).join("")}</div>` : ""}
    <div class="plx-acts">${link ? `<a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${icon("map")}<span>Open in maps</span></a>` : ""}${p.url ? `<a class="btn sm ghost" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${icon("globe")}<span>Website</span></a>` : ""}</div>
    ${p.also.length ? `<p class="hint small">${icon("link")} Also saved in Food. The two records stay separate; their visits are shown together here.</p>` : p.k === "restaurant" ? `<p class="hint small">${icon("utensils")} From Food. Edit opens it there.</p>` : ""}
  </div></section>
  <div class="plx-grid"><div class="plx-main">
    <section class="card"><div class="cardhead"><h2 data-ico="history">Visits</h2>${s.visits.length ? `<span class="hint small">${plural(s.visits.length, "visit")}${spent ? ` · ${money(spent, s.spent?.currency || cur)} recorded` : ""}</span>` : ""}</div>
      ${s.visits.length ? `<ol class="plx-vis">${s.visits.map((v) => `<li><time>${esc(shortDate(v.date))}</time><span>${v.who.length ? `With ${esc(v.who.join(", "))}` : "Visit"}${v.cost != null ? ` · ${esc(money(v.cost, v.currency || cur))}` : ""}${v.note ? `<small>${esc(v.note)}</small>` : ""}</span></li>`).join("")}</ol>` : `<p class="hint small">No visits recorded yet.</p>`}
      <form data-form="pl-visit" class="plx-vf" data-id="${esc(p.id)}" data-k="${p.k}"><input type="date" name="date" value="${esc(ctx.today)}" max="${esc(ctx.today)}" aria-label="Date" required><input name="note" maxlength="300" placeholder="A note (optional)" aria-label="Note"><input name="cost" inputmode="decimal" placeholder="Spent" aria-label="Amount spent" class="plx-cost">
        ${ppl.length ? `<details class="plx-who"><summary>${icon("users")} Who came</summary>${peoplePick({ name: "people", value: [], list: ppl, withMe: false })}</details>` : ""}<button class="btn sm primary">Log visit</button></form>
    </section>
    ${p.rec.review || p.rec.notes ? `<section class="card"><div class="cardhead"><h2 data-ico="quote">Your notes</h2></div><p class="plx-note">${esc(p.rec.review || p.rec.notes)}</p>${p.rec.review && p.rec.notes ? `<p class="hint small">${esc(p.rec.notes)}</p>` : ""}</section>` : ""}
  </div><div class="plx-side" role="complementary" aria-label="About this place">
    ${p.favItems.length ? `<section class="card"><div class="cardhead"><h2 data-ico="heart">${p.group === "eat" ? "Worth ordering" : "Worth doing again"}</h2></div><div class="plx-tags">${p.favItems.map((x) => `<span class="hq-chip">${esc(x)}</span>`).join("")}</div></section>` : ""}
    ${s.company.length ? `<section class="card"><div class="cardhead"><h2 data-ico="users">Usually with</h2></div><ul class="plx-co">${s.company.map((c) => `<li><b>${esc(c.name)}</b><small>${plural(c.n, "visit")}</small></li>`).join("")}</ul></section>` : ""}
    ${s.trips.length ? `<section class="card"><div class="cardhead"><h2 data-ico="travel">Trips</h2></div><ul class="plx-co">${s.trips.map((t) => `<li><a class="linkish" href="#/trip?id=${encodeURIComponent(t.id)}">${esc(t.name)}</a><small>${esc(t.start ? shortDate(t.start) : "")}</small></li>`).join("")}</ul></section>` : ""}
    ${s.mentions.length ? `<section class="card"><div class="cardhead"><h2 data-ico="camera">Moments that mention it</h2></div><ul class="plx-co">${s.mentions.map((m) => `<li><b>${esc(m.title)}</b><small>${esc(m.date ? shortDate(m.date) : "")} · word match</small></li>`).join("")}</ul></section>` : ""}
  </div></div>`;
}

const setP = (patch) => H.setRouteParams({ ...(H.ctx().params || {}), ...patch }); // setRouteParams replaces; keep the other filters
R.acts["pl-f"] = (el) => { setP({ [el.dataset.key]: el.dataset.v || null }); return false; };
R.acts["pl-fs"] = (el) => { setP({ [el.dataset.key]: el.value || null }); return false; };
R.acts["pl-clear"] = () => { H.setRouteParams({}); return false; };
R.forms["pl-q"] = (f) => { setP({ q: f.elements.q.value.trim() || null }); };
R.forms["pl-rec"] = (f) => {
  const fd = new FormData(f);
  H.ui.plRec = { group: fd.get("group") || "", occasion: fd.get("occasion") || "", city: fd.get("city") || "", budget: Number(fd.get("budget")) || 0, people: fd.getAll("people"), fresh: !!f.elements.fresh?.checked };
  H.render();
};
R.forms["pl-visit"] = (f) => {
  const st = H.state(), k = f.dataset.k, rec = byId(st, k, f.dataset.id);
  if (!rec) return;
  const fd = new FormData(f);
  const date = fd.get("date"), note = String(fd.get("note") || "").trim(), people = fd.getAll("people");
  const costRaw = String(fd.get("cost") || "").replace(/[^\d.]/g, ""), cost = costRaw ? Number(costRaw) : null;
  if (!date || date > H.ctx().today) { H.toast("Pick today or an earlier day"); return; }
  const currency = hqOf(st).wealth.currency;
  const next = k === "place" ? withVisit(rec, { date, people, note, cost, currency })
    : { ...rec, status: "been", visits: [...(rec.visits || []), { date, ...(people.length ? { people } : {}), ...(note ? { note } : {}), ...(cost != null ? { cost, currency } : {}) }] };
  if (saveRecord(k, next)) H.toast("Visit logged");
};

R.quick.push({ id: "places", label: "Find a place", icon: "pin", dept: "lifestyle", act: "nav-places", words: "places restaurant cafe where to go map" });
R.acts["nav-places"] = () => { location.hash = "#/places"; return false; };
