/* ──────────────────────────────────────────────────────────────────────────
   Travel's other pages (Sprint 07, milestones 3, 7, 10, 13 and 14): sharing
   a trip, Destinations, Travel money, Packing & prep templates, the Travel
   wallet and History. All read the same records as the trip workspaces.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, shortDate, plural, relDays, bar } from "./kit.js";
import { R, H, list, byId, saveRecord, isDemo } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { tripGroups, tripState, tripLength, travelStats, DEFAULT_KITS, RES_TYPES, resWindow, PACK_GROUPS } from "./travel.js";
import { tctx, costsOf, coverStyle, ring } from "./travelview.js";
import { tripPeople, personName } from "./resedit.js";
import { placeCats } from "./tripplan.js";
const EVERYDAY = new Set(["restaurant", "cafe", "bar", "gym", "park", "museum", "venue", "work", "study", "social"]);
import { SHARE_PARTS, buildShare, shareBody, shareText, shareIcs, shareHtml } from "./share.js";
import { segmented, toggle, tiles, chips, avatar } from "./ix.js";

/* ══ sharing ════════════════════════════════════════════════════════════ */
R.acts["trip-share"] = (el) => {
  const t = byId(H.state(), "trip", el.dataset.id); if (!t) return false;
  H.openPanel({ kind: "tshare", trip: t.id, parts: Object.fromEntries(Object.entries(SHARE_PARTS).map(([k, v]) => [k, v.on])), recipient: "", forWho: (t.with || [])[0] || "", days: 7, wide: true });
  H.api.listShares?.().then((r) => { const p = H.panel(); if (p?.kind === "tshare") { p.links = (r?.shares || []).filter((x) => x.tripId === t.id); H.refreshPanel(); } }).catch(() => {});
  return false;
};
function copyFor(p) {
  const st = H.state(), t = byId(st, "trip", p.trip);
  const names = Object.fromEntries(tripPeople(st, t).map((x) => [x.id, x.name]));
  const tc = tctx(H.ctx());
  return buildShare(t, { reservations: list(st, "reservation"), names, money: p.parts.money ? costsOf(tc, t) : null, parts: p.parts, recipient: p.recipient, forWho: p.forWho });
}
R.panels.tshare = (ctx, p) => {
  const t = byId(ctx.state, "trip", p.trip);
  const copy = copyFor(p);
  const who = (t.with || []).map((id) => byId(ctx.state, "person", id)).filter(Boolean);
  return `<div class="shr" data-trip="${esc(p.trip)}">
    <header class="rse-h"><div><div class="eyebrow">${esc(t.name)}</div><h2>Share selected details</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="shr-body">
      <div class="shr-opts">
        <p class="hint small">Tick what to include. The preview is exactly what's shared: a copy of these parts, nothing else from Ash HQ. Documents and files are never included.</p>
        <div class="shr-parts">${Object.entries(SHARE_PARTS).map(([k, v]) => `<label class="kx-tog"><input type="checkbox" role="switch" data-share-part="${k}"${p.parts[k] ? " checked" : ""}><i></i><span><b>${esc(v.label)}</b><small>${esc(v.hint)}</small></span></label>`).join("")}</div>
        ${who.length ? `<label class="kxf"><span class="kxf-l">Packing list for</span><span class="kx-sv wide"><select data-share-for>${who.map((x) => `<option value="${esc(x.id)}"${x.id === p.forWho ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></span></label>` : ""}
        <div class="shr-out">
          <span class="kxf-l">Send it yourself</span>
          <div class="shr-btns"><button type="button" class="btn sm" data-act="share-ics" ${copy.plan?.length ? "" : "disabled"}>${icon("calendar")}<span>Calendar file</span></button><button type="button" class="btn sm" data-act="share-copy">${icon("copy")}<span>Copy as text</span></button><button type="button" class="btn sm" data-act="share-print">${icon("file")}<span>Print or PDF</span></button></div>
          <span class="kxf-l">Or a private link</span>
          <div class="shr-link">${segmented({ name: "share-days", value: String(p.days), options: [["1", "1 day"], ["7", "1 week"], ["30", "30 days"], ["90", "90 days"]], size: "sm" })}<button type="button" class="btn sm primary" data-act="share-link">${icon("link")}<span>Create link…</span></button></div>
          ${p.made ? `<div class="shr-made"><code>${esc(p.made.url)}</code><button type="button" class="btn xs" data-act="share-copylink">${icon("copy")}<span>Copy</span></button><small>Works until ${esc(shortDate(p.made.expiresAt.slice(0, 10)))}. Anyone with it sees this copy only. Turn it off any time below.</small></div>` : ""}
          ${p.links?.length ? `<ul class="shr-links">${p.links.map((l) => `<li><span><b>${esc(l.label || "Link")}</b><small>${esc([`made ${shortDate(l.createdAt.slice(0, 10))}`, l.expired ? "expired" : `until ${shortDate(l.expiresAt.slice(0, 10))}`, `${plural(l.views, "view")}`, l.parts.map((x) => SHARE_PARTS[x]?.label).filter(Boolean).join(", ")].join(" · "))}</small></span>${!l.expired ? `<button type="button" class="btn xs danger ghost" data-act="share-revoke" data-id="${esc(l.id)}">Turn off</button>` : ""}</li>`).join("")}</ul>` : ""}
        </div>
      </div>
      <div class="shr-prev"><span class="kx-prev-l">Preview</span><div class="shr-doc">${shareBody(copy)}</div></div>
    </div>
  </div>`;
};
// switches redraw the preview at once
document.addEventListener("change", (e) => {
  const p = H?.panel?.();
  if (p?.kind !== "tshare") return;
  if (e.target.dataset?.sharePart) { p.parts[e.target.dataset.sharePart] = e.target.checked; p.made = null; H.refreshPanel(); }
  else if (e.target.matches?.("[data-share-for]")) { p.forWho = e.target.value; H.refreshPanel(); }
  else if (e.target.name === "share-days") { p.days = Number(e.target.value); }
});
const dl = (name, text, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); };
const slug = (s) => String(s || "trip").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "trip";
R.acts["share-ics"] = () => { const p = H.panel(); const c = copyFor(p); dl(`${slug(c.title)}.ics`, shareIcs(c), "text/calendar"); H.toast("Calendar file saved: send it yourself"); return false; };
R.acts["share-copy"] = async () => { const p = H.panel(); try { await navigator.clipboard.writeText(shareText(copyFor(p))); H.toast("Copied: paste it into a message"); } catch { H.toast("Couldn't copy here: use Print instead"); } return false; };
R.acts["share-print"] = () => { const p = H.panel(); const w = window.open("", "_blank", "noopener=no"); if (!w) { H.toast("Allow pop-ups to print"); return false; } w.document.write(shareHtml(copyFor(p))); w.document.close(); setTimeout(() => { try { w.print(); } catch { /* the reader prints */ } }, 300); return false; };
R.acts["share-link"] = async () => {
  const p = H.panel(); if (!p) return false;
  const c = copyFor(p);
  if (!confirm(`Create a private link to this copy of “${c.title}” for ${p.days === 1 ? "1 day" : `${p.days} days`}? Anyone you give it to can open it until then (or until you turn it off). It shows only what's in the preview.`)) return false;
  try {
    const r = await H.api.createShare({ tripId: p.trip, copy: c, days: p.days, label: p.recipient || "", confirm: true });
    p.made = { url: `${location.origin}${r.path}`, expiresAt: r.expiresAt };
    const l = await H.api.listShares(); p.links = (l?.shares || []).filter((x) => x.tripId === p.trip);
    H.refreshPanel();
  } catch (e) { H.toast(e?.message || "Couldn't make the link"); }
  return false;
};
R.acts["share-copylink"] = async () => { const p = H.panel(); try { await navigator.clipboard.writeText(p.made.url); H.toast("Link copied"); } catch { H.toast("Select the link and copy it"); } return false; };
R.acts["share-revoke"] = async (el) => {
  const p = H.panel(); if (!p) return false;
  try { await H.api.revokeShare(el.dataset.id); const l = await H.api.listShares(); p.links = (l?.shares || []).filter((x) => x.tripId === p.trip); p.made = null; H.refreshPanel(); H.toast("Link turned off"); } catch (e) { H.toast(e?.message || "Couldn't turn it off"); }
  return false;
};

/* ══ Destinations ═══════════════════════════════════════════════════════ */
R.pages.destinations = {
  title: "Destinations",
  render: (ctx) => {
    // Sprint 11: everyday places (cafés, gyms, parks…) live in Lifestyle → Places; here only travel ones, or any linked to a trip
    const t0 = tctx(ctx), t = { ...t0, places: t0.places.filter((p) => !EVERYDAY.has(p.category) || (p.tripIds || []).length) };
    const f = ctx.params?.f || "";
    const st = tripGroups(t.trips, t.today);
    const fromTrips = new Map();
    for (const tr of t.trips) for (const d of tr.destinations || []) { const k = `${d.name}|${d.country || ""}`; if (!fromTrips.has(k)) fromTrips.set(k, { d, trips: [] }); fromTrips.get(k).trips.push(tr); }
    const places = t.places.filter((p) => !f || p.status === f);
    const groups = { wishlist: "Want to go", favorite: "Favourites", visited: "Been there", saved: "Saved" };
    return `${header(ctx, { title: "Destinations", actions: `<button type="button" class="btn primary" data-act="place-new" data-status="wishlist">${icon("plus")}<span>Save a place</span></button>` })}
    <div class="kx-seg sm" role="group" aria-label="Show">${[["", "All"], ...Object.entries(groups)].map(([v, l]) => `<button type="button" class="kx-sgb${f === v ? " on" : ""}" aria-pressed="${f === v}" data-act="dest-f" data-v="${v}">${l} · ${v ? t.places.filter((p) => p.status === v).length : t.places.length}</button>`).join("")}</div>
    ${places.length ? Object.entries(groups).filter(([k]) => places.some((p) => p.status === k)).map(([k, l]) => section(l, `<div class="dst-grid">${places.filter((p) => p.status === k).map((p) => { const [lab, ico] = placeCats[p.category] || placeCats.other; return `<button type="button" class="dst" data-act="hq-edit" data-kind="place" data-id="${esc(p.id)}" style="--h:${hueOf(p.name)}"><span class="dst-i">${icon(ico)}</span><b>${esc(p.name)}</b><small>${esc([lab, p.city !== p.name ? p.city : "", p.country !== p.name ? p.country : ""].filter(Boolean).join(" · "))}</small>${p.verified ? `<em class="hq-chip ok">${icon("check")}From a trip</em>` : p.status === "visited" ? `<em class="hq-chip">You marked it</em>` : ""}${p.rating ? `<em class="dst-r">${"★".repeat(p.rating)}</em>` : ""}</button>`; }).join("")}</div>`, { ico: k === "wishlist" ? "spark" : k === "favorite" ? "star" : "pin" })).join("")
      : section("", empty({ ico: "pin", title: "No places saved", text: "Save cities, restaurants and sights you want to go to. Trips you plan add their destinations here too.", action: `<button type="button" class="btn primary" data-act="place-new" data-status="wishlist">Save a place</button>` }))}
    ${fromTrips.size ? section("From your trips", `<ul class="hq-list">${[...fromTrips.values()].map(({ d, trips }) => `<li><a class="hq-row" href="#/trip?id=${encodeURIComponent(trips[0].id)}"><span class="rt"><b>${icon("pin")} ${esc(d.name)}${d.country && d.country !== d.name ? `, ${esc(d.country)}` : ""}</b><span>${esc(trips.map((x) => `${x.name}${x.start ? ` (${x.start.slice(0, 4)})` : ""}`).join(" · "))}</span></span></a></li>`).join("")}</ul>`, { ico: "plane" }) : ""}
    <p class="hint small">${icon("lock")} Places are kept with your trips: out of off-site copies unless you allow travel there. Coordinates are only ever what you entered.</p>`;
  },
};
const hueOf = (s) => { let h = 0; for (const c of String(s || "")) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
R.acts["dest-f"] = (el) => { H.setRouteParams({ f: el.dataset.v }); return false; };

/* ══ Travel money ═══════════════════════════════════════════════════════ */
R.pages["travel-money"] = {
  title: "Travel money",
  render: (ctx) => {
    const t = tctx(ctx);
    const yr = ctx.params?.y || t.today.slice(0, 4);
    const trips = t.allTrips.filter((x) => x.status !== "cancelled" && x.status !== "idea");
    const rows = trips.map((tr) => ({ tr, m: costsOf(t, tr) })).sort((a, b) => (b.tr.start || "").localeCompare(a.tr.start || ""));
    const inYear = rows.filter((x) => (x.tr.start || "").startsWith(yr));
    const sameCur = inYear.filter((x) => x.m.currency === t.cur);
    const tot = sameCur.reduce((a, x) => a + (x.m.total || 0), 0), mine = sameCur.reduce((a, x) => a + (x.m.mine || 0), 0);
    const owed = rows.reduce((a, x) => a + (x.m.currency === t.cur ? x.m.owedToMeTotal : 0), 0), iowe = rows.reduce((a, x) => a + (x.m.currency === t.cur ? x.m.iOweTotal : 0), 0);
    const years = [...new Set(rows.map((x) => (x.tr.start || "").slice(0, 4)).filter(Boolean))].sort().reverse();
    const cats = {};
    for (const x of sameCur) for (const [k, v] of Object.entries(x.m.byCategory)) cats[k] = (cats[k] || 0) + v;
    const maxC = Math.max(1, ...Object.values(cats));
    return `${header(ctx, { title: "Travel money" })}
    ${years.length > 1 ? `<div class="kx-seg sm" role="group" aria-label="Year">${years.map((y) => `<button type="button" class="kx-sgb${y === yr ? " on" : ""}" data-act="tmo-y" data-v="${y}" aria-pressed="${y === yr}">${y}</button>`).join("")}</div>` : ""}
    <div class="tw-kpis k4 tmo-k">${[["Trips in " + yr, String(inYear.length), ""], ["Combined cost", money(tot, t.cur, { cents: false }), `in ${t.cur}`], ["Your share", money(mine, t.cur, { cents: false }), ""], ["Owed to you (all trips)", money(owed, t.cur), iowe ? `you owe ${money(iowe, t.cur)}` : ""]].map(([l, v, s]) => `<div class="tw-kpi"><span>${esc(l)}</span><b>${v}</b>${s ? `<em>${esc(s)}</em>` : ""}</div>`).join("")}</div>
    <div class="tw-cols">
      ${section("By category", Object.keys(cats).length ? `<ul class="tm-cats">${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li><span class="tm-cat static"><span>${esc(k)}</span><i style="--w:${(v / maxC) * 100}%" data-fill></i><b>${money(v, t.cur, { cents: false })}</b></span></li>`).join("")}</ul>` : `<p class="hint small">No costs recorded for ${yr}.</p>`, { ico: "pie" })}
      ${section("Outstanding", rows.some((x) => x.m.outstanding || x.m.owedToMeTotal || x.m.iOweTotal) ? `<ul class="hq-list">${rows.filter((x) => x.m.outstanding || x.m.owedToMeTotal || x.m.iOweTotal).map(({ tr, m }) => `<li><a class="hq-row" href="#/trip?id=${encodeURIComponent(tr.id)}&tab=expenses"><span class="rt"><b>${esc(tr.name)}</b><span>${esc([m.outstanding ? `${money(m.outstanding, m.currency)} to pay` : "", m.owedToMeTotal ? `${money(m.owedToMeTotal, m.currency)} owed to you` : "", m.iOweTotal ? `you owe ${money(m.iOweTotal, m.currency)}` : ""].filter(Boolean).join(" · "))}</span></span></a></li>`).join("")}</ul>` : `<p class="hint small">Nothing outstanding.</p>`, { ico: "handshake" })}
    </div>
    ${section("Trips", rows.length ? `<table class="tmo-t"><thead><tr><th>Trip</th><th>Dates</th><th class="r">Budget</th><th class="r">Cost</th><th class="r">Your share</th><th class="r">Per day</th></tr></thead><tbody>${rows.map(({ tr, m }) => `<tr><td><a href="#/trip?id=${encodeURIComponent(tr.id)}&tab=expenses">${esc(tr.name)}</a></td><td>${tr.start ? esc(`${shortDate(tr.start)} ${tr.start.slice(0, 4)}`) : "—"}</td><td class="r">${tr.budget ? money(tr.budget, m.currency, { cents: false }) : "—"}</td><td class="r">${money(m.total, m.currency, { cents: false })}${m.hasEstimates ? `<small> est.</small>` : ""}${m.missingRate.length ? `<small> +${m.missingRate.length}</small>` : ""}</td><td class="r">${money(m.mine, m.currency, { cents: false })}</td><td class="r">${m.perDay != null ? money(m.perDay, m.currency, { cents: false }) : "—"}</td></tr>`).join("")}</tbody></table><p class="hint small">“est.” includes estimates; “+n” are costs in another currency without a rate (not counted, never guessed). Totals across trips add only trips in ${esc(t.cur)}.</p>` : `<p class="hint small">No trips yet.</p>`, { ico: "receipt" })}`;
  },
};
R.acts["tmo-y"] = (el) => { H.setRouteParams({ y: el.dataset.v }); return false; };

/* ══ Packing & preparation templates ════════════════════════════════════ */
R.pages["travel-kits"] = {
  title: "Packing & prep",
  render: (ctx) => {
    const t = tctx(ctx);
    const mine = t.kits;
    const kitCard = (k, own) => `<section class="card kit"><div class="cardhead"><h2 data-ico="${k.type === "packing" ? "bag" : "check"}">${esc(k.name)}</h2><span class="hq-chip">${k.type === "packing" ? "Packing" : "Preparation"}${k.tripType && k.tripType !== "any" ? ` · ${esc(k.tripType)}` : ""}</span></div>
      <ul class="kit-l">${(k.items || []).slice(0, 12).map((i) => `<li>${esc(i.text)}${i.auto ? ` <span class="hq-chip ok">ticks itself</span>` : ""}${i.before != null ? ` <small>${i.before} days before</small>` : ""}${i.perDay ? " <small>one a day</small>" : i.qty > 1 ? ` <small>× ${i.qty}</small>` : ""}</li>`).join("")}${(k.items || []).length > 12 ? `<li class="hint small">and ${k.items.length - 12} more</li>` : ""}</ul>
      <div class="kit-a">${own ? `<button type="button" class="btn sm" data-act="hq-edit" data-kind="travelkit" data-id="${esc(k.id)}">${icon("edit")}<span>Edit</span></button>` : `<button type="button" class="btn sm" data-act="kit-copy" data-id="${esc(k.id)}">${icon("copy")}<span>Make my own copy</span></button>`}</div></section>`;
    return `${header(ctx, { title: "Packing & preparation templates", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="travelkit" data-preset='${esc(JSON.stringify({ type: "packing", tripType: "any" }))}'>${icon("plus")}<span>New template</span></button>` })}
    <p class="hint">Templates fill a trip's packing or preparation list in one go, with due dates counted back from departure. Items marked “ticks itself” are done when a booking, document or the packing list says so.</p>
    ${mine.length ? `<h3 class="sub-h">Yours</h3><div class="kit-grid">${mine.map((k) => kitCard(k, true)).join("")}</div>` : ""}
    <h3 class="sub-h">Built in</h3><div class="kit-grid">${DEFAULT_KITS.map((k) => kitCard(k, false)).join("")}</div>
    ${t.allTrips.some((x) => (x.packing || []).length) ? section("Copy a list from a trip", `<p class="hint small">On a trip's Packing tab, “Add from a template” also lists your earlier trips.</p>`, { ico: "bag" }) : ""}`;
  },
};
R.acts["kit-copy"] = (el) => { const k = DEFAULT_KITS.find((x) => x.id === el.dataset.id); if (k) { saveRecord("travelkit", { name: `${k.name} (mine)`, type: k.type, tripType: k.tripType, items: k.items.map((i) => ({ ...i })) }); H.toast("Copied: edit it to make it yours"); } return false; };

/* ══ Travel wallet ══════════════════════════════════════════════════════ */
R.pages.wallet = {
  title: "Travel wallet",
  render: (ctx) => {
    const t = tctx(ctx);
    const g = tripGroups(t.trips, t.today);
    const live = [...g.active, ...g.upcoming].slice(0, 4);
    const docs = t.docs.filter((d) => ["travel", "ticket", "booking", "insurance"].includes(d.category) || d.tripId || (d.identity && /passport|visa/i.test(d.title || "")));
    const people = t.people.filter((p) => p.phone || p.email).slice(0, 6);
    return `${header(ctx, { title: "Travel wallet", actions: `<button type="button" class="btn primary" data-act="doc-new">${icon("upload")}<span>Add a document</span></button>` })}
    <p class="hint">${icon("lock")} Tickets, boarding passes, confirmations and insurance in one place. Files are encrypted on the server like every document; nothing here is stored in this browser.</p>
    ${live.map((tr) => { const res = t.reservations.filter((r) => r.tripId === tr.id && r.status !== "cancelled").sort((a, b) => (resWindow(a).start || "").localeCompare(resWindow(b).start || "")); return section(tr.name, res.length ? `<ul class="wal-l">${res.map((r) => `<li style="--rc:${RES_TYPES[r.type]?.color}">${icon(RES_TYPES[r.type]?.ico || "ticket")}<span><b>${esc(r.name)}</b><small>${esc([resWindow(r).start ? shortDate(resWindow(r).start.slice(0, 10)) : "", r.provider].filter(Boolean).join(" · "))}</small></span>${r.confirmation ? `<code>${esc(r.confirmation)}</code>` : `<em class="hint small">no confirmation saved</em>`}${(r.docIds || []).length ? `<span class="hq-chip ok">${icon("file")}${(r.docIds || []).length}</span>` : ""}</li>`).join("")}</ul>` : `<p class="hint small">No bookings yet.</p>`, { ico: "ticket", action: `<a class="btn sm ghost" href="#/trip?id=${encodeURIComponent(tr.id)}&tab=documents">Trip documents</a>` }); }).join("") || section("", empty({ ico: "ticket", title: "No upcoming trips", text: "Bookings and their confirmation numbers gather here before you go." }))}
    ${section("Travel documents", docs.length ? `<ul class="hq-list">${docs.map((d) => `<li><button type="button" class="hq-row" data-act="doc-edit" data-id="${esc(d.id)}"><span class="rt"><b>${icon(d.identity ? "shield" : "file")} ${esc(d.title)}</b><span>${esc([d.category, d.expires ? `expires ${shortDate(d.expires)} (${relDays(d.expires, t.today)})` : "", d.fileName ? "file encrypted" : "details only"].filter(Boolean).join(" · "))}</span></span></button></li>`).join("")}</ul>` : `<p class="hint small">Add your passport's details (expiry only, no number needed), insurance and tickets.</p>`, { ico: "file" })}
    ${section("Contacts", people.length ? `<ul class="hq-list">${people.map((p) => `<li><span class="hq-row"><span class="rt"><b>${esc(p.name)}</b><span>${esc([p.relation, p.phone].filter(Boolean).join(" · "))}</span></span></span></li>`).join("")}</ul>` : `<p class="hint small">People with a phone number on the People page show here, for emergencies.</p>`, { ico: "people" })}
    <p class="hint small">Offline access isn't switched on: keeping sensitive documents on a device needs care, so it's left off until you decide. Print a trip's details from its Share button if you want a paper copy.</p>`;
  },
};

/* ══ History & analytics ════════════════════════════════════════════════ */
R.pages["travel-history"] = {
  title: "Travel history",
  render: (ctx) => {
    const t = tctx(ctx);
    const s = travelStats(t.allTrips, { reservations: t.reservations, expenses: t.expenses, peers: t.peers, places: t.places, people: t.people, rates: t.rates, cur: t.cur, today: t.today });
    const past = tripGroups(t.allTrips, t.today).past;
    const years = Object.entries(s.byYear).sort();
    const maxY = Math.max(1, ...years.map(([, v]) => v));
    const cats = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
    const maxC = Math.max(1, ...cats.map(([, v]) => v));
    if (!s.trips) return `${header(ctx, { title: "Travel history" })}${section("", empty({ ico: "map", title: "No completed trips yet", text: "When a trip ends, mark it complete and it counts here: places, days away, what it cost and who came along." }))}`;
    return `${header(ctx, { title: "Travel history" })}
    <div class="thx-hero">${[["Trips", s.trips], ["Days away", s.days], ["Countries", s.countries.length], ["Cities", s.cities.length]].map(([l, v]) => `<div class="thx-n"><b data-count="${v}">${v}</b><span>${esc(l)}</span></div>`).join("")}</div>
    <div class="tw-cols">
      ${section("Spending by year", years.length ? `<div class="tm-days thx-y">${years.map(([y, v]) => `<span title="${esc(`${y}: ${money(v, t.cur)}`)}"><i style="--h:${(v / maxY) * 100}%" data-fill></i><small>${y}</small></span>`).join("")}</div><p class="hint small">Average trip ${money(s.avgTrip, t.cur, { cents: false })} · average day ${money(s.avgDay, t.cur, { cents: false })}${s.missingRates ? ` · ${plural(s.missingRates, "cost")} without a rate not counted` : ""}</p>` : `<p class="hint small">No costs recorded.</p>`, { ico: "trend" })}
      ${section("By category", cats.length ? `<ul class="tm-cats">${cats.map(([k, v]) => `<li><span class="tm-cat static"><span>${esc(k)}</span><i style="--w:${(v / maxC) * 100}%"></i><b>${money(v, t.cur, { cents: false })}</b></span></li>`).join("")}</ul>` : `<p class="hint small">No costs recorded.</p>`, { ico: "pie" })}
    </div>
    <div class="tw-cols">
      ${section("Places", `<p><b>Countries:</b> ${s.countries.map(esc).join(", ") || "—"}</p>${s.selfCountries.length ? `<p class="hint small">You've also marked ${s.selfCountries.map(esc).join(", ")} as visited (self-reported, not from a trip here).</p>` : ""}<p><b>Cities:</b> ${s.cities.map(esc).join(", ") || "—"}</p>${s.favorites.length ? `<p><b>Favourites:</b> ${s.favorites.map((p) => esc(p.name)).join(", ")}</p>` : ""}`, { ico: "pin" })}
      ${section("Travel companions", s.companions.length ? `<ul class="thx-c">${s.companions.map((c) => `<li>${avatar({ id: c.id, name: c.name }, "sm")}<b>${esc(c.name)}</b><span>${plural(c.n, "trip")}</span></li>`).join("")}</ul>` : `<p class="hint small">Trips with people on them show here.</p>`, { ico: "people" })}
    </div>
    ${s.accuracy.length ? section("Budget accuracy", `<ul class="hq-list">${s.accuracy.map((a) => `<li><span class="hq-row"><span class="rt"><b>${esc(a.name)}</b><span>Budget ${money(a.budget, t.cur, { cents: false })} · spent ${money(a.actual, t.cur, { cents: false })}</span></span><span class="hq-chip ${a.diff > 0 ? "warn" : "ok"}">${a.diff > 0 ? "+" : ""}${money(a.diff, t.cur, { cents: false })}</span></span></li>`).join("")}</ul><p class="hint small">Only trips whose costs are all recorded (no estimates) are compared.</p>`, { ico: "target" }) : ""}
    ${section("Past trips", `<div class="tc-grid">${past.map((tr) => `<a class="trc" href="#/trip?id=${encodeURIComponent(tr.id)}&tab=memories" style="${coverStyle(tr)}"><span class="tc-cover${tr.cover ? " img" : ""}" aria-hidden="true"></span><span class="tc-b"><b class="tc-n">${esc(tr.name)}</b><span class="tc-w">${esc((tr.destinations || []).map((d) => d.name).join(" · ") || tr.destination || "")}</span><span class="tc-m"><span>${icon("calendar")}${esc(tr.start ? `${shortDate(tr.start)} ${tr.start.slice(0, 4)}` : "")}</span>${(tr.highlights || []).length ? `<span>${icon("spark")}${plural(tr.highlights.length, "highlight")}</span>` : ""}${tr.wouldReturn === "yes" ? `<span>Would go back</span>` : ""}</span></span></a>`).join("")}</div>`, { ico: "camera" })}`;
  },
};

/* ══ the Travel widget on the Overview (Sprint 07, milestone 31): Travel Mode during a trip, countdown before ══ */
import { frame } from "./widgets.js";
import { travelModeNow } from "./tripplan.js";
import { bookingProgress, packProgress, deadlines as tripDeadlines2 } from "./travel.js";
import { resItems } from "./calitems.js";
import { daysBetween as daysB, addDays as addD } from "./recur.js";
import { timeText } from "./kit.js";
R.widgets.travel = {
  label: "Travel", dept: "travel", ico: "travel", sizes: [1, 2, 4],
  render: (ctx, w) => {
    const st = ctx.state, today = ctx.today;
    const res = list(st, "reservation");
    const g = tripGroups(list(st, "trip"), today);
    const mode = travelModeNow(st, today);
    const t = mode?.trip || g.active[0] || g.upcoming[0];
    if (!t) return frame("travel", w, { label: "Travel", ico: "travel", href: "#/travel", body: `<p class="w-empty">${icon("travel")}<span>No trips planned. ${g.ideas.length ? `${plural(g.ideas.length, "idea")} waiting on the Travel page.` : "Ideas live on the Travel page."}</span></p>` });
    const active = t.start <= today && (t.end || t.start) >= today;
    const len = daysB(t.start, t.end || t.start) + 1;
    const mine = res.filter((r) => r.tripId === t.id && r.status !== "cancelled");
    const bp = bookingProgress(t, res), pp = packProgress(t);
    const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    const next = mine.flatMap((r) => resItems(r).map((x) => ({ ...x, r }))).filter((x) => x.date > today || (x.date === today && (x.s == null || x.s >= nowMin))).sort((a, b) => a.date.localeCompare(b.date) || (a.s ?? 1441) - (b.s ?? 1441))[0]; // timed things first on a day (the flight before the stay)
    const dl = tripDeadlines2(t, res, today, { docs: list(st, "doc") }).sort((a, b) => a.date.localeCompare(b.date))[0];
    const n = daysB(today, t.start);
    const body = `<a class="tw2" href="#/trip?id=${encodeURIComponent(t.id)}" style="${coverStyle(t)}">
        <span class="tw2-n">${active ? `<b>Day ${daysB(t.start, today) + 1}</b><span>of ${len}</span>` : `<b data-count>${n}</b><span>${n === 1 ? "day to go" : "days to go"}</span>`}</span>
        <span class="tw2-t"><b>${esc(t.name || "Trip")}</b><em>${esc(shortDate(t.start))}${t.end && t.end !== t.start ? ` – ${esc(shortDate(t.end))}` : ""}${(t.destinations || [])[0]?.name ? ` · ${esc(t.destinations[0].name)}` : ""}</em></span>
      </a>
      ${next ? `<p class="w-line tw2-next">${icon(next.ico || "ticket")}<span>${active ? "Next" : "First"}: <b>${esc(next.title)}</b> · ${esc(relDays(next.date, today))}${next.s != null ? `, ${esc(timeText(`${String(Math.floor(next.s / 60)).padStart(2, "0")}:${String(next.s % 60).padStart(2, "0")}`))}` : ""}</span></p>` : ""}
      ${!active && w >= 2 ? `<div class="tw2-prog">${bp.total ? ring(bp.frac, "Booked", `${bp.confirmed} of ${bp.total}`) : ""}${pp.total ? ring(pp.frac, "Packed", `${pp.done} of ${pp.total}`) : ""}</div>` : ""}
      ${dl && !active ? `<p class="w-line">${icon("alert")}<span>${esc(dl.text)} · ${esc(relDays(dl.date, today))}</span></p>` : ""}
      ${mode && active ? `<p class="w-src">${icon("travel")} Travel Mode is on</p>` : ""}`;
    return frame("travel", w, { label: active ? "On your trip" : "Travel", ico: "travel", href: `#/trip?id=${encodeURIComponent(t.id)}`, body });
  },
};
