/* Sprint 12: the map (Travel → Map, #/map) and each trip's map (its Maps tab).

   Drawn here from a public-domain world outline served by Ash HQ (vendor/map/world-110m.json): no tiles, no map
   service, no location. Pins are your places that have coordinates; the list under the map is the precise, keyboard-
   and screen-reader-friendly way to reach each one. Opening a place "in maps" sends only that place to the maps app.

   The view lives in the address: f (filter), sel (the place you picked), z (zoom level, 1 = the world) and c (the
   centre, in the projection's units). Drag to move the map when zoomed in; + and − zoom; Fit shows every pin. */
import { esc, icon, plural, header } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { PLACE_CATS } from "./places.js";
import { TAB } from "./travelview.js";
import { project, WORLD, fit, countryPath, touches, countryName, visitedCountries, pinsFor, PIN_KIND, PIN_FILTERS } from "./mapgeo.js";

/* ── the outline, fetched once after sign-in (cached by the browser for a week) ── */
const W = { data: null, names: null, err: null, loading: false, paths: new Map() };
function world() {
  if (W.data || W.loading || W.err || typeof fetch === "undefined") return W.data;
  W.loading = true;
  fetch("/vendor/map/world-110m.json", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`The map outline didn't load (${r.status}).`))))
    .then((j) => { W.data = j; W.names = j.countries.map((c) => c.n); })
    .catch((e) => { W.err = e.message; })
    .finally(() => { W.loading = false; if (["map", "trip"].includes(H.ctx().page)) H.render(); });
  return null;
}
const pathOf = (c, digits) => { const k = `${c.n}|${digits}`; if (!W.paths.has(k)) W.paths.set(k, countryPath(c.r, W.data.scale, digits)); return W.paths.get(k); };

/** The frame for zoom z around centre c (projected units), or the fit for the pins. */
function frameFor(params, pins) {
  const aspect = WORLD.w / WORLD.h;
  const auto = fit(pins.map((p) => ({ lat: p.lat, lng: p.lng })), { aspect });
  const z = Math.max(1, Math.min(8, Number(params.z) || 0));
  if (!z) return { box: auto, z: Math.max(1, Math.round(Math.log2(WORLD.w / auto.w)) + 1) };
  const [cx, cy] = String(params.c || "").split(",").map(Number);
  const w = WORLD.w / 2 ** (z - 1), h = w / aspect;
  const x = Number.isFinite(cx) ? cx : auto.x + auto.w / 2, y = Number.isFinite(cy) ? cy : auto.y + auto.h / 2;
  return { box: z === 1 ? { ...WORLD } : { x: x - w / 2, y: y - h / 2, w, h }, z };
}

/** The SVG: land, visited countries, pins. */
function mapSvg({ box, pins, visited, sel, label }) {
  if (!W.data) return `<div class="mp-svg mp-wait" role="img" aria-label="${esc(label)}">${W.err ? `<p class="hint small">${icon("alert")} ${esc(W.err)} The list below still has every place.</p>` : `<p class="hint small">Drawing the map…</p>`}</div>`;
  const digits = box.w > 2 ? 3 : box.w > 0.3 ? 4 : 5;
  const vis = new Set(visited);
  const land = W.data.countries.filter((c) => box.w >= WORLD.w * 0.99 || touches(c.r, box, W.data.scale))
    .map((c) => `<path d="${pathOf(c, digits)}" class="${vis.has(c.n) ? "v" : ""}"><title>${esc(c.n)}${vis.has(c.n) ? " (visited)" : ""}</title></path>`).join("");
  const r = box.w * 0.0085;
  const dots = pins.map((p) => `<g class="mp-pin k-${p.kind}${p.id === sel ? " on" : ""}" data-act="map-sel" data-id="${esc(p.id)}" transform="translate(${p.x.toFixed(5)} ${p.y.toFixed(5)})"><circle r="${(r * (p.id === sel ? 1.5 : 1)).toFixed(5)}"/><title>${esc(p.name)}</title></g>`).join("");
  return `<svg class="mp-svg" viewBox="${box.x.toFixed(5)} ${box.y.toFixed(5)} ${box.w.toFixed(5)} ${box.h.toFixed(5)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(label)}" data-map><g class="mp-land">${land}</g><g class="mp-pins">${dots}</g></svg>`;
}
const zoomBar = (z) => `<div class="mp-zoom" role="group" aria-label="Zoom"><button type="button" data-act="map-zoom" data-d="1" aria-label="Zoom in"${z >= 8 ? " disabled" : ""}>${icon("plus")}</button><button type="button" data-act="map-zoom" data-d="-1" aria-label="Zoom out"${z <= 1 ? " disabled" : ""}>${icon("minus")}</button><button type="button" data-act="map-fit" class="mp-fit">Fit</button></div>`;
const legend = () => `<ul class="mp-legend" aria-label="Pin colours">${Object.entries(PIN_KIND).map(([k, l]) => `<li><i class="k-${k}"></i>${esc(l)}</li>`).join("")}<li><i class="v"></i>Country visited</li></ul>`;
const mapsApp = (p) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.lat},${p.lng}`)}`;

function selCard(st, sel) {
  const p = sel && byId(st, "place", sel);
  if (!p) return "";
  const [cat, ico] = PLACE_CATS[p.category] || PLACE_CATS.other || ["Place", "pin"];
  return `<div class="mp-sel" role="status"><span class="mp-sel-i">${icon(ico)}</span><div><b>${esc(p.name)}</b><small>${esc([cat, PIN_KIND[p.status] || "", [p.city, p.country].filter(Boolean).join(", ")].filter(Boolean).join(" · "))}</small></div>
    <div class="mp-sel-a"><a class="btn xs ghost" href="${mapsApp(p)}" target="_blank" rel="noopener noreferrer">${icon("link")}<span>Open in maps</span></a><button type="button" class="btn xs ghost" data-act="hq-edit" data-kind="place" data-id="${esc(p.id)}">${icon("edit")}<span>Edit</span></button><button type="button" class="x" data-act="map-sel" data-id="" aria-label="Close">×</button></div></div>`;
}

/* ── #/map ── */
R.pages.map = {
  title: "Map",
  render: (ctx) => {
    const st = ctx.state, params = ctx.params || {}, f = PIN_FILTERS.some(([v]) => v === params.f) ? params.f : "all";
    world();
    const places = list(st, "place");
    const pins = pinsFor(places, f);
    const { box, z } = frameFor(params, pins);
    const visited = visitedCountries({ places, trips: list(st, "trip"), today: ctx.today }, W.names);
    const unplaced = places.filter((p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lng));
    const wxOn = hqOf(st).weather.on;
    const label = `World map with ${plural(pins.length, "pinned place")} and ${plural(visited.length, "visited country", "visited countries")}`;
    const row = (p) => `<li class="${p.id === params.sel ? "on" : ""}"><button type="button" class="mp-li" data-act="map-sel" data-id="${esc(p.id)}" aria-pressed="${p.id === params.sel}"><i class="k-${p.kind}" aria-hidden="true"></i><span><b>${esc(p.name)}</b><small>${esc([(PLACE_CATS[p.category] || [])[0], PIN_KIND[p.kind]].filter(Boolean).join(" · "))}</small></span></button></li>`;
    return `${header(ctx, { title: "Map", sub: "Your places and the countries you've been to, drawn from your own records. No map service and no location.", actions: `<button type="button" class="btn primary" data-act="place-new" data-status="saved">${icon("plus")}<span>Save a place</span></button>` })}
      <section class="card mp">
        <div class="mp-bar"><div class="kx-seg sm" role="group" aria-label="Show">${PIN_FILTERS.map(([v, l]) => `<button type="button" class="kx-sgb${f === v ? " on" : ""}" aria-pressed="${f === v}" data-act="map-f" data-v="${v}">${esc(l)}</button>`).join("")}</div>${zoomBar(z)}</div>
        <div class="mp-stage">${mapSvg({ box, pins, visited: visited.map((v) => v.name), sel: params.sel, label })}${selCard(st, params.sel)}</div>
        ${legend()}
      </section>
      <div class="mp-cols">
        <section class="card"><div class="cardhead"><h2 data-ico="pin">${pins.length ? plural(pins.length, "place") : "No places"} on the map</h2></div>
          ${pins.length ? `<ol class="mp-list">${pins.sort((a, b) => a.name.localeCompare(b.name)).map(row).join("")}</ol>` : `<p class="hint small">${f === "all" ? "Places with coordinates appear here. Save one, or find an existing place by name below." : "Nothing pinned in this group."}</p>`}
          ${unplaced.length ? `<details class="mp-unp"><summary>${plural(unplaced.length, "place")} without a position</summary><ul>${unplaced.slice(0, 30).map((p) => `<li><span>${esc(p.name)}${p.city || p.country ? ` <small>${esc([p.city, p.country].filter(Boolean).join(", "))}</small>` : ""}</span>${wxOn ? `<button type="button" class="btn xs" data-act="wx-place" data-for="place" data-place="${esc(p.id)}">${icon("search")}<span>Find</span></button>` : `<button type="button" class="btn xs ghost" data-act="hq-edit" data-kind="place" data-id="${esc(p.id)}">Add coordinates</button>`}</li>`).join("")}</ul>
            <p class="hint small">${wxOn ? "Find searches the place's name with Open-Meteo's place search; you pick the right result." : "Type coordinates in the place's editor, or switch on weather and place search in Personalize to find places by name."}</p></details>` : ""}
        </section>
        <section class="card"><div class="cardhead"><h2 data-ico="globe">${visited.length ? plural(visited.length, "country", "countries") : "No countries yet"}</h2></div>
          ${visited.length ? `<ul class="mp-cn">${visited.map((v) => `<li${v.drawn === false ? ' class="nd"' : ""}>${esc(v.name)}${v.drawn === false ? " <small>not drawn at this scale</small>" : ""}</li>`).join("")}</ul><p class="hint small">From places you marked as visited or favourite and trips that are done or under way.</p>` : `<p class="hint small">Mark places as visited, or finish a trip with its destinations' countries, and they appear here.</p>`}
        </section>
      </div>`;
  },
  mount: (view) => mountDrag(view),
};

const setP = (patch) => { const p = { ...(H.ctx().params || {}), ...patch }; for (const k of Object.keys(p)) if (p[k] === "" || p[k] == null) delete p[k]; H.setRouteParams(p); };
R.acts["map-f"] = (el) => { setP({ f: el.dataset.v === "all" ? "" : el.dataset.v, z: "", c: "" }); return false; };
R.acts["map-fit"] = () => { setP({ z: "", c: "" }); return false; };
R.acts["map-zoom"] = (el) => {
  const ctx = H.ctx(), params = ctx.params || {};
  const pins = pinsFor(ctx.page === "trip" ? tripPlaces(ctx.state, params.id) : list(ctx.state, "place"), params.f || "all");
  const { box, z } = frameFor(params, pins);
  setP({ z: String(Math.max(1, Math.min(8, z + Number(el.dataset.d)))), c: `${(box.x + box.w / 2).toFixed(4)},${(box.y + box.h / 2).toFixed(4)}` });
  return false;
};
R.acts["map-sel"] = (el) => {
  const id = el.dataset.id, p = id && byId(H.state(), "place", id);
  if (!p) { setP({ sel: "" }); return false; }
  const params = H.ctx().params || {};
  const [x, y] = project(p.lng, p.lat);
  setP({ sel: id, c: `${x.toFixed(4)},${y.toFixed(4)}`, z: String(Math.max(Number(params.z) || 0, 4)) });
  return false;
};

/** Drag to move a zoomed map (pointer capture; a tap without moving still selects a pin). */
function mountDrag(view) {
  const svg = view.querySelector("svg[data-map]");
  if (!svg || svg.dataset.drag) return;
  svg.dataset.drag = "1";
  let start = null;
  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || Number((H.ctx().params || {}).z || 0) <= 1) return;
    const vb = svg.viewBox.baseVal;
    start = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y, k: vb.width / svg.clientWidth, moved: false, id: e.pointerId };
  });
  svg.addEventListener("pointermove", (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 6) return;
    if (!start.moved) { start.moved = true; svg.setPointerCapture(e.pointerId); svg.classList.add("dragging"); }
    const vb = svg.viewBox.baseVal; vb.x = start.vx - dx * start.k; vb.y = start.vy - dy * start.k;
  });
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const moved = start.moved; start = null; svg.classList.remove("dragging");
    if (!moved) return;
    e.preventDefault();
    const vb = svg.viewBox.baseVal;
    setP({ c: `${(vb.x + vb.width / 2).toFixed(4)},${(vb.y + vb.height / 2).toFixed(4)}` });
  };
  svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);
  // a drag that ends over a pin isn't a tap on it
  svg.addEventListener("click", (e) => { if (svg.classList.contains("dragging")) { e.stopPropagation(); e.preventDefault(); } }, true);
}

/* ── a trip's Maps tab: its places on the map, above the existing list ── */
const tripPlaces = (st, id) => list(st, "place").filter((p) => (p.tripIds || []).includes(id));
const baseMaps = TAB.maps;
TAB.maps = (t, tr, ctx) => {
  const html = baseMaps(t, tr, ctx);
  world();
  const params = ctx.params || {};
  const places = tripPlaces(t.st, tr.id), pins = pinsFor(places, "all");
  if (!pins.length) return html.replace("A live map, routes, distances and travel times need a mapping service, which isn't set up.", "Places with coordinates appear on a map here (save a place with its position, or find the trip's place from its forecast card). Routes and travel times need a mapping service, which isn't set up.");
  const { box, z } = frameFor(params, pins);
  const visited = visitedCountries({ places, trips: [tr], today: t.today }, W.names).map((v) => v.name);
  const card = `<section class="card mp mp-trip"><div class="mp-bar"><b>${plural(pins.length, "place")} on the map</b>${zoomBar(z)}</div><div class="mp-stage">${mapSvg({ box, pins, visited, sel: params.sel, label: `Map of ${tr.name} with ${plural(pins.length, "place")}` })}${selCard(t.st, params.sel)}</div>${legend()}</section>`;
  return html.replace(/(<div class="tpx"[^>]*>)\s*<section class="card tpx-note">[\s\S]*?<\/section>/, `$1${card}`);
};
const baseMount = R.pages.trip?.mount;
if (R.pages.trip) R.pages.trip.mount = (view, ctx) => { baseMount?.(view, ctx); mountDrag(view); };

/* ── finding a saved place's position by name (the weather place search, when it's on) ── */
R.mapPick = (p, r) => {
  const place = byId(H.state(), "place", p.placeId); if (!place) return false;
  saveRecord("place", { ...place, lat: r.lat, lng: r.lng, country: place.country || r.country, region: place.region || r.region, tz: place.tz || r.tz }, { silent: true });
  H.closePanel(); H.toast(`${place.name} is on the map`);
  return true;
};
export { countryName };
