/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Wardrobe (#/wardrobe?t=) in Appearance.
   Closet (pieces with photos made on this device), Outfits (a visual builder,
   "Wore it today", pack for a trip), Calendar (what you wore by day),
   Wishlist, and Hair (haircuts and appointments with the rhythm worked out
   from your dates). Cost per wear comes from wears you record. Nothing is
   scored. Logic in wardrobe.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, relDays, shortDate, money, MO } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { hue } from "./ix.js";
import { CATEGORY, ORDER, wearCounts, costPerWear, notWornLately, outfitCalendar, wardrobeStats, haircutRhythm, packOutfit, piecesOf } from "./wardrobe.js";
import { parseKey } from "./recur.js";

const TABS = [["", "Closet", "shirt"], ["outfits", "Outfits", "layers"], ["calendar", "Calendar", "calendar"], ["wishlist", "Wishlist", "gift"], ["hair", "Hair & appointments", "sparkles"]];
// the first colour you named, drawn as itself when it's a common one (otherwise a steady tint from its name)
const COLOR = { black: "#1d1d1f", white: "#f1efe9", cream: "#efe6d2", ivory: "#f3eddc", beige: "#d9c7a7", tan: "#b08a62", camel: "#c19a6b", brown: "#6b4a33", chocolate: "#4a3123", grey: "#8d9096", gray: "#8d9096", charcoal: "#3b3e44", silver: "#c3c7cc", gold: "#c9a646", navy: "#1f2b4a", blue: "#2f5fa8", indigo: "#2e3a6e", denim: "#3c5a86", sky: "#8fb8e0", teal: "#2b7b7a", green: "#3f7a4d", olive: "#6f7040", khaki: "#b2a475", red: "#b3302d", burgundy: "#6d1f2b", maroon: "#64202a", pink: "#e59bb4", purple: "#6a4a8c", lilac: "#b9a3d6", yellow: "#e3c344", orange: "#d9762b", rust: "#9c4a25" };
const inkOn = (hex) => { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#24252a" : "#f4f2ec"; };
const swatch = (g) => {
  if (g.photo) return `<span class="wdr-ph" style="background-image:url('${esc(g.photo)}')" role="img" aria-label=""></span>`;
  const c = COLOR[String(g.colors?.[0] || "").toLowerCase().trim()];
  return c ? `<span class="wdr-ph none real" style="--sw:${c};--ink:${inkOn(c)}">${icon(CATEGORY[g.category]?.[1] || "shirt")}</span>` : `<span class="wdr-ph none" style="--h:${hue(g.colors?.[0] || g.name)}">${icon(CATEGORY[g.category]?.[1] || "shirt")}</span>`;
};

R.pages.wardrobe = {
  title: "Wardrobe",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const t = TABS.some(([v]) => v === (ctx.params?.t || "")) ? ctx.params?.t || "" : "";
    const garments = list(st, "garment"), outfits = list(st, "outfit"), wears = list(st, "wear");
    const counts = wearCounts(wears, outfits);
    const nav = `<div class="kx-seg sm mdr-tabs" role="group" aria-label="Sections">${TABS.map(([v, l, ico]) => `<button type="button" class="kx-sgb${t === v ? " on" : ""}" aria-pressed="${t === v}" data-act="wdr-t" data-v="${v}">${icon(ico)}<span>${l}</span></button>`).join("")}</div>`;
    const actions = `<button type="button" class="btn" data-act="wdr-outfit">${icon("layers")}<span>Build an outfit</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="garment">${icon("plus")}<span>Add a piece</span></button>`;
    return `${header(ctx, { title: "Wardrobe", sub: "What you own, what you wear together, and what it's really cost per wear.", actions })}${nav}${(PANES[t] || PANES[""])(ctx, { garments, outfits, wears, counts, k, cur: hqOf(st).wealth.currency })}`;
  },
};
R.acts["wdr-t"] = (el) => { H.setRouteParams(el.dataset.v ? { t: el.dataset.v } : {}); return false; };
R.acts["wdr-cat"] = (el) => { const p = { ...(H.ctx().params || {}) }; if (el.dataset.v && p.c !== el.dataset.v) p.c = el.dataset.v; else delete p.c; H.setRouteParams(p); return false; };

const PANES = {};
PANES[""] = (ctx, d) => {
  const owned = d.garments.filter((g) => (g.status || "owned") === "owned");
  if (!owned.length) return section("", empty({ ico: "shirt", title: "Your closet, at a glance", text: "Add the pieces you wear most. A photo helps; so does the price, if you'd like to see cost per wear.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="garment">Add a piece</button>` }));
  const c = ctx.params?.c || "";
  const stats = wardrobeStats(d.garments, d.cur), quiet = notWornLately(d.garments, d.counts, d.k, 180);
  const shown = owned.filter((g) => !c || (g.category || "other") === c);
  const cats = ORDER.filter((x) => stats.byCat[x]);
  return `<div class="wdr-stats">${[["Pieces", stats.owned], ["Outfits", d.outfits.length], ["Wears logged", d.wears.length], ["Wishlist", stats.wishlist]].map(([l, v]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>
    <div class="prs-chips" role="group" aria-label="Category"><button type="button" class="srcchip${c ? "" : " on"}" data-act="wdr-cat" data-v="" aria-pressed="${!c}">All</button>${cats.map((x) => `<button type="button" class="srcchip${c === x ? " on" : ""}" aria-pressed="${c === x}" data-act="wdr-cat" data-v="${x}">${esc(CATEGORY[x][0])} · ${stats.byCat[x]}</button>`).join("")}</div>
    <div class="wdr-grid" data-flip-list>${shown.map((g) => { const cw = costPerWear(g, d.counts, d.cur); return `<article class="wdr-c" data-flip="g:${esc(g.id)}">
      <button type="button" class="wdr-open" data-act="hq-edit" data-kind="garment" data-id="${esc(g.id)}" aria-label="Edit ${esc(g.name)}">${swatch(g)}</button>
      <div class="wdr-m"><b>${esc(g.name)}</b><small>${esc([g.brand, g.size, (g.colors || []).join(", ")].filter(Boolean).join(" · "))}</small>
        <span class="wdr-cw">${cw.basis === "price" ? `${money(cw.perWear, cw.currency)} a wear <em>${plural(cw.wears, "wear")}</em>` : cw.basis === "not-worn" ? "not worn yet" : `${plural(cw.wears, "wear")}`}</span></div>
      <button type="button" class="wdr-pbtn" data-act="wdr-photo" data-id="${esc(g.id)}" aria-label="${g.photo ? "Change" : "Add"} a photo of ${esc(g.name)}">${icon("camera")}</button>
    </article>`; }).join("")}</div>
    ${Object.keys(stats.spent).length ? `<p class="hint small">Recorded prices: ${Object.entries(stats.spent).map(([cc, v]) => money(v, cc)).join(" + ")} across ${plural(stats.priced, "piece")}. Cost per wear is the price divided by the wears you logged.</p>` : ""}
    ${quiet.length ? section("Not worn lately", `<div class="prs-chips">${quiet.slice(0, 16).map((x) => `<button type="button" class="srcchip" data-act="hq-edit" data-kind="garment" data-id="${esc(x.g.id)}">${esc(x.g.name)}${x.last ? ` · ${esc(shortDate(x.last))}` : ""}</button>`).join("")}</div><p class="hint small">No wear recorded in six months. That's just your log: keep, lend, donate or forget it, your call.</p>`, { ico: "clock" }) : ""}`;
};
PANES.outfits = (ctx, d) => {
  const trips = list(ctx.state, "trip").filter((t) => t.start && (t.end || t.start) >= d.k && !["done", "cancelled"].includes(t.status));
  return d.outfits.length ? `<div class="wdr-ogrid">${d.outfits.slice().sort((a, b) => (Number(!!b.favorite) - Number(!!a.favorite)) || a.name.localeCompare(b.name)).map((o) => {
    const pcs = (o.items || []).map((id) => d.garments.find((g) => g.id === id)).filter(Boolean);
    const worn = d.wears.filter((w) => w.outfitId === o.id).map((w) => w.date).sort();
    return `<article class="wdr-o"><div class="wdr-ostrip">${pcs.slice(0, 5).map(swatch).join("") || `<span class="hint small">No pieces yet</span>`}</div>
      <header><b>${o.favorite ? `${icon("star")} ` : ""}${esc(o.name)}</b><small>${esc([(o.occasions || []).join(", "), worn.length ? `worn ${plural(worn.length, "time")}, last ${shortDate(worn.at(-1))}` : "not worn yet"].filter(Boolean).join(" · "))}</small></header>
      <footer><button type="button" class="btn xs primary" data-act="wdr-wore" data-id="${esc(o.id)}">${icon("check")}<span>Wore it today</span></button><button type="button" class="btn xs" data-act="wdr-outfit" data-id="${esc(o.id)}">${icon("edit")}<span>Edit</span></button>${trips.length ? `<select class="wdr-pack" data-act-change="wdr-pack" data-id="${esc(o.id)}" aria-label="Pack ${esc(o.name)} for a trip"><option value="">Pack for…</option>${trips.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select>` : ""}</footer>
    </article>`; }).join("")}</div>` : section("", empty({ ico: "layers", title: "No outfits yet", text: "Put pieces together once, then log a wear in one tap.", action: `<button type="button" class="btn primary" data-act="wdr-outfit">Build an outfit</button>` }));
};
PANES.calendar = (ctx, d) => {
  const month = /^\d{4}-\d{2}$/.test(ctx.params?.m || "") ? ctx.params.m : d.k.slice(0, 7);
  const cal = outfitCalendar(d.wears, month);
  const first = parseKey(`${month}-01`), startDow = (first.getDay() + 6) % 7, daysIn = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const prev = (() => { const [y, m] = month.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; })();
  const next = (() => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; })();
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(`<span class="wdr-day pad"></span>`);
  for (let day = 1; day <= daysIn; day++) {
    const key = `${month}-${String(day).padStart(2, "0")}`, ws = cal[key] || [];
    const pcs = ws.flatMap((w) => piecesOf(w, d.outfits)).map((id) => d.garments.find((g) => g.id === id)).filter(Boolean);
    const label = ws.map((w) => d.outfits.find((o) => o.id === w.outfitId)?.name || w.occasion || "Worn").join(", ");
    cells.push(`<button type="button" class="wdr-day${key === d.k ? " today" : ""}${ws.length ? " on" : ""}" data-act="wdr-day" data-d="${key}" aria-label="${esc(`${shortDate(key)}${label ? `: ${label}` : ": nothing logged"}`)}"><em>${day}</em>${pcs.slice(0, 3).map(swatch).join("")}</button>`);
  }
  return section(`${MO[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`, `<div class="wdr-calnav"><button type="button" class="btn xs ghost" data-act="wdr-m" data-v="${prev}" aria-label="Previous month">${icon("chevl")}</button><button type="button" class="btn xs ghost" data-act="wdr-m" data-v="${next}" aria-label="Next month">${icon("chevr")}</button></div>
    <div class="wdr-cal"><div class="wdr-dow">${["M", "T", "W", "T", "F", "S", "S"].map((x) => `<span>${x}</span>`).join("")}</div><div class="wdr-days">${cells.join("")}</div></div>
    <p class="hint small">Tap a day to log what you wore. Days with nothing logged are just that: nothing logged.</p>`, { ico: "calendar" });
};
R.acts["wdr-m"] = (el) => { H.setRouteParams({ t: "calendar", m: el.dataset.v }); return false; };
PANES.wishlist = (ctx, d) => {
  const wish = d.garments.filter((g) => g.status === "wishlist");
  return section("Wishlist", wish.length ? `<div class="wdr-grid">${wish.map((g) => `<article class="wdr-c"><button type="button" class="wdr-open" data-act="hq-edit" data-kind="garment" data-id="${esc(g.id)}" aria-label="Edit ${esc(g.name)}">${swatch(g)}</button><div class="wdr-m"><b>${esc(g.name)}</b><small>${esc([g.brand, g.price != null ? money(g.price, g.currency || d.cur) : ""].filter(Boolean).join(" · "))}</small>${g.link ? `<a class="linkish small" href="${esc(g.link)}" target="_blank" rel="noopener noreferrer nofollow">Open ${icon("external")}</a>` : ""}</div></article>`).join("")}</div><p class="hint small">A list, not a shopping cart: Ash never buys anything.</p>` : `<p class="hint small">Add a piece with the status “Wishlist” to keep it here.</p>`, { ico: "gift", action: `<button type="button" class="btn sm" data-act="hq-new" data-kind="garment" data-preset='${esc(JSON.stringify({ status: "wishlist" }))}'>${icon("plus")}<span>Add</span></button>` });
};
PANES.hair = (ctx, d) => {
  const looks = list(ctx.state, "look").sort((a, b) => b.date.localeCompare(a.date));
  const rh = haircutRhythm(looks, d.k);
  return `${section("Haircuts", `${rh.last ? `<div class="wdr-stats">${[["Last cut", rh.sinceDays === 0 ? "today" : `${rh.sinceDays} days ago`], ["Usually every", rh.everyDays ? `${Math.round(rh.everyDays / 7)} weeks` : "—"], ["Next, at that pace", rh.nextAround ? relDays(rh.nextAround, d.k) : "—"]].map(([l, v]) => `<div><b>${esc(String(v))}</b><span>${l}</span></div>`).join("")}</div><p class="hint small">${rh.everyDays ? `Worked out from your last ${Math.min(6, rh.count)} haircuts (an estimate). A reminder only if you want one: it's your hair.` : "After three haircuts, Ash works out your usual gap."}</p>` : `<p class="hint small">Log haircuts and Ash works out how often you usually go.</p>`}`, { ico: "sparkles", action: `<button type="button" class="btn sm primary" data-act="hq-new" data-kind="look">${icon("plus")}<span>Log one</span></button>` })}
    ${looks.length ? section("History", `<ul class="mdr-list">${looks.map((l) => `<li><button type="button" class="mdr-row" data-act="hq-edit" data-kind="look" data-id="${esc(l.id)}"><span class="dl-d"><b>${esc(shortDate(l.date))}</b><small>${l.date.slice(0, 4)}</small></span><span><b>${esc({ haircut: "Haircut", color: "Colour", style: "Styling", beard: "Beard", nails: "Nails", brows: "Brows", other: "Appointment" }[l.kind || "haircut"])}${l.where ? ` at ${esc(l.where)}` : ""}</b><small>${esc([l.who, l.cost != null ? money(l.cost, l.currency || d.cur) : "", l.note].filter(Boolean).join(" · "))}</small></span></button></li>`).join("")}</ul>`, { ico: "history" }) : ""}
    <p class="hint small">Skincare, dental and grooming routines, products and replacements live in <a href="#/grooming">Routine</a>.</p>`;
};

/* ── the outfit builder: tap pieces, see them together, save ── */
R.acts["wdr-outfit"] = (el) => {
  const o = el.dataset.id ? byId(H.state(), "outfit", el.dataset.id) : null;
  H.openPanel({ kind: "wdr-build", draft: o ? structuredClone(o) : { name: "", items: [], occasions: [] }, wide: true });
  return false;
};
R.panels["wdr-build"] = (ctx, p) => {
  const d = p.draft, owned = list(ctx.state, "garment").filter((g) => (g.status || "owned") === "owned");
  const chosen = (d.items || []).map((id) => owned.find((g) => g.id === id)).filter(Boolean);
  return `<form class="rse wdr-b" data-form="wdr-build"><header class="rse-h"><div><div class="eyebrow">Wardrobe</div><h2>${d.id ? "Edit outfit" : "Build an outfit"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="wdr-bprev" aria-live="polite">${chosen.length ? chosen.map((g) => `<span class="wdr-bp">${swatch(g)}<small>${esc(g.name)}</small></span>`).join("") : `<span class="hint small">Tap pieces below to put them together.</span>`}</div>
    <div class="kx-grid"><label class="kxf wide"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="name" maxlength="160" required value="${esc(d.name || "")}" placeholder="Sunday brunch"></span></label>
      <label class="kxf wide"><span class="kxf-l">Occasions (commas)</span><span class="kx-sv wide"><input name="occasions" value="${esc((d.occasions || []).join(", "))}" placeholder="work, dinner"></span></label></div>
    ${owned.length ? ORDER.filter((c) => owned.some((g) => (g.category || "other") === c)).map((c) => `<fieldset class="wdr-bcat"><legend>${esc(CATEGORY[c][0])}</legend><div class="wdr-bgrid">${owned.filter((g) => (g.category || "other") === c).map((g) => `<button type="button" class="wdr-bt${(d.items || []).includes(g.id) ? " on" : ""}" data-act="wdr-bt" data-id="${esc(g.id)}" aria-pressed="${(d.items || []).includes(g.id)}">${swatch(g)}<small>${esc(g.name)}</small></button>`).join("")}</div></fieldset>`).join("") : `<p class="hint">Add pieces to your closet first.</p>`}
    <label class="kx-tog"><input type="checkbox" role="switch" name="favorite"${d.favorite ? " checked" : ""}><i aria-hidden="true"></i><span><b>A favourite</b></span></label>
    <footer class="rse-f">${d.id ? `<button type="button" class="btn ghost danger" data-act="hq-del" data-kind="outfit" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${d.id ? "Save" : "Save outfit"}</button></footer></form>`;
};
R.acts["wdr-bt"] = (el) => {
  const p = H.panel(); if (p?.kind !== "wdr-build") return false;
  const f = document.querySelector('form[data-form="wdr-build"]');
  if (f) { p.draft.name = f.elements.name.value; p.draft.occasions = f.elements.occasions.value.split(",").map((x) => x.trim()).filter(Boolean); p.draft.favorite = f.elements.favorite.checked; }
  const s = new Set(p.draft.items || []); s.has(el.dataset.id) ? s.delete(el.dataset.id) : s.add(el.dataset.id); p.draft.items = [...s];
  H.refreshPanel(); return false;
};
R.forms["wdr-build"] = (f) => {
  const p = H.panel(); if (p?.kind !== "wdr-build") return false;
  const rec = saveRecord("outfit", { ...p.draft, name: f.elements.name.value.trim(), occasions: f.elements.occasions.value.split(",").map((x) => x.trim()).filter(Boolean), favorite: f.elements.favorite.checked });
  if (rec) { H.closePanel(); H.toast(p.draft.id ? "Saved" : "Outfit saved"); }
  return false;
};
R.acts["wdr-wore"] = (el) => {
  const o = byId(H.state(), "outfit", el.dataset.id); if (!o) return false;
  const rec = saveRecord("wear", { date: H.ctx().today, outfitId: o.id }, { silent: true });
  if (rec) H.toast(`Logged: ${o.name}`, { label: "Undo", run: () => H.runAct("hq-del", { kind: "wear", id: rec.id }) });
  return false;
};
R.acts["wdr-pack"] = (el) => {
  const tripId = el.value; if (!tripId) return false;
  const st = H.state(), o = byId(st, "outfit", el.dataset.id), trip = byId(st, "trip", tripId);
  if (!o || !trip) return false;
  const lines = packOutfit(trip, o, list(st, "garment"));
  if (!lines.length) { H.toast("Already on that trip's packing list"); el.value = ""; return false; }
  saveRecord("trip", { ...trip, packing: [...(trip.packing || []), ...lines.map((x) => ({ id: newId("pk"), done: false, ...x }))] }, { silent: true });
  H.toast(`Added ${plural(lines.length, "piece")} to ${trip.name}'s packing`); el.value = "";
  return false;
};
R.acts["wdr-day"] = (el) => { H.openPanel({ kind: "wdr-wear", date: el.dataset.d || H.ctx().today }); return false; };
R.panels["wdr-wear"] = (ctx, p) => {
  const outfits = list(ctx.state, "outfit"), ws = list(ctx.state, "wear").filter((w) => w.date === p.date);
  return `<form class="rse" data-form="wdr-wear" data-d="${esc(p.date)}"><header class="rse-h"><div><div class="eyebrow">What you wore</div><h2>${esc(shortDate(p.date))} ${p.date.slice(0, 4)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${ws.length ? `<ul class="mdr-list">${ws.map((w) => `<li><span><b>${esc(outfits.find((o) => o.id === w.outfitId)?.name || w.occasion || "Worn")}</b><small>${esc(w.note || "")}</small></span><button type="button" class="btn xs ghost" data-act="hq-del" data-kind="wear" data-id="${esc(w.id)}">Remove</button></li>`).join("")}</ul>` : ""}
    ${outfits.length ? `<label class="kxf wide"><span class="kxf-l">Outfit</span><span class="kx-sv wide"><select name="outfitId"><option value="">—</option>${outfits.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select></span></label>` : `<p class="hint small">Build an outfit first, or just note the occasion.</p>`}
    <label class="kxf wide"><span class="kxf-l">Occasion (optional)</span><span class="kx-sv wide"><input name="occasion" maxlength="80"></span></label>
    <footer class="rse-f"><button type="button" class="btn" data-close>Close</button><button class="btn primary">Log it</button></footer></form>`;
};
R.forms["wdr-wear"] = (f) => {
  const outfitId = f.elements.outfitId?.value || undefined, occasion = f.elements.occasion.value.trim() || undefined;
  if (!outfitId && !occasion) { H.toast("Choose an outfit or note the occasion"); return false; }
  if (saveRecord("wear", { date: f.dataset.d, outfitId, occasion }, { silent: true })) { H.closePanel(); H.toast("Logged"); }
  return false;
};
// a photo of a piece: made on this device at about 240 px, kept in the record, never uploaded anywhere else
R.acts["wdr-photo"] = (el) => {
  const id = el.dataset.id, inp = document.createElement("input");
  inp.type = "file"; inp.accept = "image/*"; inp.setAttribute("capture", "environment");
  inp.onchange = () => {
    const file = inp.files?.[0]; if (!file) return;
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const S = 240, c = document.createElement("canvas"), s = Math.min(img.width, img.height);
      c.width = S; c.height = S;
      c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, S, S);
      URL.revokeObjectURL(url);
      let data = c.toDataURL("image/jpeg", 0.8);
      if (data.length > 69000) data = c.toDataURL("image/jpeg", 0.6);
      if (data.length > 69000) { H.toast("That photo is too detailed; try another"); return; }
      const g = byId(H.state(), "garment", id); if (g) saveRecord("garment", { ...g, photo: data }, { silent: true }) && H.toast("Photo saved");
    };
    img.onerror = () => { URL.revokeObjectURL(url); H.toast("That file couldn't be read as a picture"); };
    img.src = url;
  };
  inp.click();
  return false;
};

R.quick.push({ id: "wore", label: "What I wore", icon: "shirt", dept: "appearance", act: "wdr-day", data: { d: "" }, words: "outfit wore wardrobe clothes" });
