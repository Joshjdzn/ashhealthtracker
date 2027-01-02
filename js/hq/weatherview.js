/* Sprint 12: weather on the page: the Overview widget (your home place), a trip's forecast and packing suggestions,
   the place search (home, or a trip's destination), and the switch in Personalize.

   Off until you switch it on. What's sent to Open-Meteo: the rounded coordinates of places you chose, and the words you
   type into the place search. Never your live location. A forecast is shown with when it was fetched; without one,
   the page says why (off, too far ahead, the service didn't answer) and shows nothing in its place. */
import { esc, icon, shortDate } from "./kit.js";
import { R, H, list, byId, saveRecord, saveHQ } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { frame } from "./widgets.js";
import { TAB, tctx } from "./travelview.js";
import { codeText, unitsFor, temp, freshness, coverage, daysIn, tripSpot, packingHints, outfitHint, outdoorNote, cleanForecast, windText } from "./weather.js";

/* ── forecasts, fetched once per place per half hour, shared by every view ── */
const FC = new Map(); // "lat,lng" → { at, fc, err, loading }
const keyOf = (s) => `${Number(s.lat).toFixed(2)},${Number(s.lng).toFixed(2)}`;
function want(spot) {
  if (!spot || typeof fetch === "undefined") return null;
  const k = keyOf(spot), cur = FC.get(k);
  const age = cur ? Date.now() - cur.at : Infinity;
  if (!cur || (!cur.loading && (cur.err ? age > 5 * 60_000 : age > 30 * 60_000))) {
    FC.set(k, { ...(cur || {}), at: Date.now(), loading: true });
    H.api.weather(spot.lat, spot.lng).then((r) => {
      const fc = cleanForecast(r);
      FC.set(k, { at: Date.now(), fc, err: fc ? null : r?.reason || "No forecast came back." });
    }).catch((e) => FC.set(k, { at: Date.now(), fc: cur?.fc || null, err: e.data?.off ? "off" : e.message }))
      .finally(() => { if (["overview", "trip", "dashboards", "personalize"].includes(H.ctx().page)) H.render(); });
  }
  return FC.get(k);
}

const dayTile = (d, u, { big = false } = {}) => {
  const c = codeText(d.code);
  return `<div class="wx-day${big ? " big" : ""}"><span class="wx-dn">${esc(shortDate(d.date))}</span><span class="wx-ic" title="${esc(c.text)}">${icon(c.ico)}</span><b>${temp(d.hi, u)}</b><small>${temp(d.lo, u)}</small>${d.rain != null ? `<em class="${d.rain >= 50 ? "wet" : ""}">${icon("droplet")}${Math.round(d.rain)}%</em>` : ""}</div>`;
};
const sourceLine = (st) => {
  const f = freshness(st?.fc?.fetchedAt);
  return `<p class="wx-src${f.stale || st?.fc?.stale ? " stale" : ""}">${st?.fc?.stale ? `${icon("alert")} The service didn't answer: showing the last forecast. ` : ""}${esc(f.text)} · <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a></p>`;
};
const unavailable = (st) => (st?.err === "off" ? `<p class="hint small">Weather is off. <a href="#/personalize?s=weather">Switch it on</a></p>`
  : st?.loading && !st.fc ? `<p class="hint small wx-wait">Getting the forecast…</p>`
  : `<p class="hint small">${icon("alert")} No forecast right now${st?.err ? `: ${esc(st.err)}` : ""}. Nothing is shown in its place.</p>`);

/* ── the Overview widget: today and the next days at your home place ── */
R.widgets.weather = {
  label: "Weather", dept: "overview", ico: "sun", sizes: [1, 2, 3],
  render: (ctx, w) => {
    const hq = hqOf(ctx.state), u = unitsFor(hq), home = hq.weather.home;
    let body;
    if (!hq.weather.on) body = `<p class="hint small">Forecasts for places you choose, from Open-Meteo. Off until you switch it on.</p><a class="btn sm" href="#/personalize?s=weather">${icon("sun")}<span>Set up weather</span></a>`;
    else if (!home) body = `<p class="hint small">Choose a home place for the daily forecast. It's a place you pick, never your live location.</p><button type="button" class="btn sm" data-act="wx-place" data-for="home">${icon("pin")}<span>Choose a place</span></button>`;
    else {
      const st = want(home), today = ctx.today;
      const days = st?.fc ? daysIn(st.fc, today, "9999-12-31") : [];
      const d0 = days[0];
      if (!d0) body = unavailable(st);
      else {
        const c = codeText(d0.code), note = outdoorNote(d0), n = (w?.w || 2) >= 2 ? 4 : 2;
        body = `<div class="wx-now"><span class="wx-big">${icon(c.ico)}</span><div><b>${temp(d0.hi, u)}<small> / ${temp(d0.lo, u)}</small></b><span>${esc(c.text)}${d0.rain != null ? ` · ${Math.round(d0.rain)}% rain` : ""}${d0.wind != null ? ` · ${esc(windText(d0.wind, u))}` : ""}</span><em>${esc(home.name)}</em></div></div>
          ${note ? `<p class="wx-note ${note.tone}">${esc(note.text)}</p>` : ""}
          <p class="wx-wear">${icon("shirt")}<span>${esc(outfitHint(d0))}</span></p>
          <div class="wx-days">${days.slice(1, 1 + n).map((d) => dayTile(d, u)).join("")}</div>${sourceLine(st)}`;
      }
    }
    return frame("weather", w, { label: "Weather", ico: "sun", body, sub: home && hq.weather.on ? esc(home.name) : "" });
  },
};

/* today's weather at home, beside "Today" in the Overview's command centre (only when on and a home place is chosen) */
R.todayChip = (ctx) => {
  const hq = hqOf(ctx.state), home = hq.weather.home;
  if (!hq.weather.on || !home) return "";
  const st = want(home), d0 = st?.fc ? daysIn(st.fc, ctx.today, ctx.today)[0] : null;
  if (!d0) return "";
  const c = codeText(d0.code), u = unitsFor(hq), note = outdoorNote(d0);
  return `<span class="wx-chip ${note?.tone || ""}" title="${esc(`${c.text} in ${home.name}. ${note?.text || ""} ${freshness(st.fc.fetchedAt).text}, Open-Meteo`)}">${icon(c.ico)}<b>${temp(d0.hi, u)}</b><span>${temp(d0.lo, u)}</span>${d0.rain != null && d0.rain >= 30 ? `<em>${icon("droplet")}${Math.round(d0.rain)}%</em>` : ""}</span>`;
};

/* ── a trip's forecast, on its overview; packing suggestions on its packing tab ── */
function tripWeather(t, trip) {
  const hq = hqOf(t.st), u = unitsFor(hq);
  if (!hq.weather.on || ["done", "cancelled"].includes(trip.status)) return "";
  const spot = tripSpot(trip, list(t.st, "place"));
  const cov = coverage(trip.start, trip.end, t.today);
  if (cov.status === "past" || cov.status === "nodates") return "";
  const head = (body) => `<section class="card wx-trip"><div class="cardhead"><h2 data-ico="sun">Weather${spot ? ` in ${esc(spot.name)}` : ""}</h2>${spot ? `<button type="button" class="btn xs ghost" data-act="wx-place" data-for="trip" data-trip="${esc(trip.id)}">Change place</button>` : ""}</div>${body}</section>`;
  if (!spot) return head(`<p class="hint small">Choose where this trip is for its forecast: search for the city and it's saved as a place on the trip (with its map position).</p><button type="button" class="btn sm" data-act="wx-place" data-for="trip" data-trip="${esc(trip.id)}">${icon("pin")}<span>Find the place</span></button>`);
  if (cov.status === "later") return head(`<p class="hint small">${icon("clock")} Forecasts reach 16 days ahead. This trip's forecast appears from ${esc(shortDate(cov.opensOn))}.</p>`);
  const st = want(spot);
  const days = st?.fc ? daysIn(st.fc, cov.from, cov.to) : [];
  if (!days.length) return head(unavailable(st));
  const hints = packingHints(days, trip.packing, u);
  const poor = days.filter((d) => outdoorNote(d)?.tone === "poor");
  return head(`<div class="wx-days wide">${days.map((d) => dayTile(d, u)).join("")}</div>
    ${cov.status === "partial" ? `<p class="hint small">The rest of the trip is further than 16 days ahead: its forecast comes later.</p>` : ""}
    ${poor.length ? `<p class="wx-note poor">${icon("alert")} ${esc(poor.map((d) => `${shortDate(d.date)}: ${outdoorNote(d).text}`).join(" · "))}</p>` : ""}
    ${hints.length ? `<ul class="tps wx-pack">${hints.map((h, i) => `<li><span class="tps-i">${icon("bag")}</span><span class="tps-t"><b>${esc(h.text)}</b><small>${esc(h.why)}</small></span><button type="button" class="btn xs" data-act="wx-pack" data-trip="${esc(trip.id)}" data-i="${i}">${icon("plus")}<span>Add to packing</span></button></li>`).join("")}</ul>` : ""}
    ${sourceLine(st)}`);
}
const baseOverview = TAB.overview;
TAB.overview = (t, trip, ctx) => {
  const html = baseOverview(t, trip, ctx), wx = tripWeather(t, trip);
  if (!wx) return html;
  const at = html.indexOf('<div class="tw-cols">');
  return at > 0 ? html.slice(0, at) + wx + html.slice(at) : html.replace(/<\/div>\s*$/, `${wx}</div>`);
};
const basePacking = TAB.packing;
TAB.packing = (t, trip, ctx) => {
  const html = basePacking(t, trip, ctx), hq = hqOf(t.st);
  if (!hq.weather.on) return html;
  const spot = tripSpot(trip, list(t.st, "place")), cov = coverage(trip.start, trip.end, t.today);
  if (!spot || !["ok", "partial"].includes(cov.status)) return html;
  const st = want(spot), hints = st?.fc ? packingHints(daysIn(st.fc, cov.from, cov.to), trip.packing, unitsFor(hq)) : [];
  if (!hints.length) return html;
  const box = `<section class="card wx-trip"><div class="cardhead"><h2 data-ico="sun">For the forecast</h2></div><ul class="tps wx-pack">${hints.map((h, i) => `<li><span class="tps-i">${icon("bag")}</span><span class="tps-t"><b>${esc(h.text)}</b><small>${esc(h.why)}</small></span><button type="button" class="btn xs" data-act="wx-pack" data-trip="${esc(trip.id)}" data-i="${i}">${icon("plus")}<span>Add</span></button></li>`).join("")}</ul>${sourceLine(st)}</section>`;
  return html.replace(/^(\s*<div class="pk"[^>]*>)/, `$1${box}`);
};
R.acts["wx-pack"] = (el) => {
  const t = tctx(H.ctx()), trip = byId(t.st, "trip", el.dataset.trip); if (!trip) return false;
  const spot = tripSpot(trip, list(t.st, "place")), cov = coverage(trip.start, trip.end, t.today);
  const st = spot && FC.get(keyOf(spot));
  const h = st?.fc && packingHints(daysIn(st.fc, cov.from, cov.to), trip.packing, unitsFor(hqOf(t.st)))[Number(el.dataset.i)];
  if (!h) return false;
  if (saveRecord("trip", { ...trip, packing: [...(trip.packing || []), { id: newId("pk"), text: h.text, group: h.group, qty: 1, done: false, note: h.why }] }, { silent: true })) H.toast(`Added ${h.text} to packing`);
  return false;
};

/* ── finding a place: for your home forecast, or where a trip is (saved as a place with its coordinates) ── */
R.acts["wx-place"] = (el) => {
  const trip = el.dataset.trip ? byId(H.state(), "trip", el.dataset.trip) : null;
  const place = el.dataset.place ? byId(H.state(), "place", el.dataset.place) : null;
  const q = el.dataset.for === "home" ? hqOf(H.state()).weather.home?.name || "" : place ? [place.name, place.city].filter(Boolean).join(" ").slice(0, 80) : trip?.destinations?.[0]?.name || trip?.destination || "";
  H.openPanel({ kind: "wxplace", for: el.dataset.for, tripId: trip?.id || null, placeId: place?.id || null, placeName: place?.name || "", q });
  return false;
};
R.panels.wxplace = (ctx, p) => `<form class="qk wx-pick" data-form="wx-search">
  <header><div><div class="eyebrow">${p.for === "home" ? "Weather" : p.for === "place" ? "Map" : "Travel"}</div><h2>${p.for === "home" ? "Your home place" : p.for === "place" ? `Where is ${esc(p.placeName)}?` : "Where is this trip?"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
  <p class="hint small">Search by city or town. Only the words you type go to Open-Meteo's place search; you pick the right one.</p>
  <div class="wx-q"><span class="inp"><input name="q" value="${esc(p.q || "")}" placeholder="Lisbon, Kyoto, Austin…" required minlength="2" maxlength="80" autocomplete="off" aria-label="Place" data-focus></span><button class="btn primary"${p.busy ? " disabled" : ""}>${icon("search")}<span>Search</span></button></div>
  ${p.busy ? `<p class="hint small wx-wait" aria-live="polite">Searching…</p>` : ""}
  ${p.err ? `<p class="ix-err">${esc(p.err)}</p>` : ""}
  ${p.results ? (p.results.length ? `<ul class="wx-res">${p.results.map((r, i) => `<li><button type="button" class="wx-r" data-act="wx-pick" data-i="${i}">${icon("pin")}<span><b>${esc(r.name)}</b><small>${esc([r.region, r.country].filter(Boolean).join(", "))} · ${r.lat.toFixed(2)}, ${r.lng.toFixed(2)}</small></span></button></li>`).join("")}</ul>` : `<p class="hint small">No places found with that name. Try the nearest city.</p>`) : ""}
</form>`;
R.forms["wx-search"] = (f) => {
  const p = H.panel(); if (!p) return;
  const q = f.elements.q.value.trim(); if (q.length < 2) return;
  Object.assign(p, { q, busy: true, err: null, results: null }); H.refreshPanel?.();
  H.api.placeSearch(q).then((r) => { p.results = r.results || []; }).catch((e) => { p.err = e.data?.off ? "Weather and place search are off. Switch them on in Personalize → Weather." : e.message; })
    .finally(() => { p.busy = false; if (H.panel() === p) H.refreshPanel?.(); });
};
R.acts["wx-pick"] = (el) => {
  const p = H.panel(), r = p?.results?.[Number(el.dataset.i)]; if (!r) return false;
  if (p.for === "place") { R.mapPick?.(p, r); return false; } // mapview.js: the place gets this position
  if (p.for === "home") {
    const hq = structuredClone(hqOf(H.state()));
    hq.weather.home = { name: r.name, lat: r.lat, lng: r.lng };
    saveHQ(hq); H.closePanel(); H.toast(`Home place: ${r.name}`); return false;
  }
  const trip = byId(H.state(), "trip", p.tripId); if (!trip) return false;
  // reuse a saved place at the same spot, else save one; then make it the trip's first destination
  const same = list(H.state(), "place").find((x) => Number.isFinite(x.lat) && Math.abs(x.lat - r.lat) < 0.02 && Math.abs(x.lng - r.lng) < 0.02 && x.name.toLowerCase() === r.name.toLowerCase());
  const placeId = same?.id || newId("pl");
  if (!same) saveRecord("place", { id: placeId, name: r.name, category: "city", region: r.region, country: r.country, code: r.code, lat: r.lat, lng: r.lng, tz: r.tz, status: "saved", tripIds: [trip.id] }, { silent: true });
  else if (!(same.tripIds || []).includes(trip.id)) saveRecord("place", { ...same, tripIds: [...(same.tripIds || []), trip.id] }, { silent: true });
  const dests = [...(trip.destinations || [])];
  const i = dests.findIndex((d) => d.name && d.name.toLowerCase() === r.name.toLowerCase());
  if (i >= 0) dests[i] = { ...dests[i], placeId, country: dests[i].country || r.country, tz: dests[i].tz || r.tz };
  else dests.unshift({ id: newId("ds"), name: r.name, region: r.region, country: r.country, tz: r.tz, placeId });
  saveRecord("trip", { ...trip, destinations: dests }, { silent: true });
  H.closePanel(); H.toast(`${r.name} saved on this trip`);
  return false;
};

/* ── the switch, in Personalize ── */
export function weatherCard(hq) {
  const w = hq.weather;
  return `<section class="card ps-card" id="ps-weather"><div class="cardhead"><h2 data-ico="sun">Weather</h2></div>
    <p class="hint small ps-sub">Forecasts from <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (free, no account). Saved to your settings.</p>
    <label class="ps-check"><input type="checkbox" data-act-change="wx-on"${w.on ? " checked" : ""}> <span><b>Show weather for places I choose</b><em>Your home place and your trips' destinations. What's sent: those places' coordinates, rounded to about a kilometre, and the words you type in the place search. Never your live location: Ash HQ doesn't ask for it.</em></span></label>
    ${w.on ? `<div class="ps-row"><div class="ps-l"><b>Home place</b><span>${w.home ? `${esc(w.home.name)} (${w.home.lat.toFixed(2)}, ${w.home.lng.toFixed(2)})` : "Not chosen: the Overview widget asks for it."}</span></div><div class="ps-c"><button type="button" class="btn sm" data-act="wx-place" data-for="home">${icon("pin")}<span>${w.home ? "Change" : "Choose"}</span></button>${w.home ? `<button type="button" class="btn sm ghost" data-act="wx-home-clear">Clear</button>` : ""}</div></div>
    <div class="ps-row"><div class="ps-l"><b>Units</b><span>Automatic uses °F and mph when your money is in US dollars.</span></div><div class="ps-c"><div class="seg" role="radiogroup" aria-label="Units">${[["auto", "Automatic"], ["metric", "°C"], ["imperial", "°F"]].map(([v, l]) => `<button type="button" role="radio" aria-checked="${w.units === v}" aria-pressed="${w.units === v}" data-act="wx-units" data-v="${v}">${l}</button>`).join("")}</div></div></div>` : ""}
  </section>`;
}
const setWeather = (patch) => { const hq = structuredClone(hqOf(H.state())); hq.weather = { ...hq.weather, ...patch }; saveHQ(hq); };
R.acts["wx-on"] = (el) => { setWeather({ on: el.checked }); if (!el.checked) FC.clear(); H.toast(el.checked ? "Weather is on for places you choose" : "Weather is off: nothing is sent"); return true; };
R.acts["wx-units"] = (el) => { setWeather({ units: el.dataset.v }); return true; };
R.acts["wx-home-clear"] = () => { setWeather({ home: null }); return true; };

(R.psCards ||= []).push(weatherCard); // Personalize draws these after its own cards
