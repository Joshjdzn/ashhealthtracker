/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §12: purchase research (#/research, Lifestyle).
   What you're considering, each with its options side by side: the price
   (the latest you saw, or what you entered), the cost of ownership worked
   out from your own numbers, features in one matrix, pros and cons,
   warranty, and prices you logged over time. Similar things you already
   own are shown. Choosing is yours, and "I bought it" records a purchase
   you made (and, if you like, a Home item). Nothing is ever bought.
   Logic in research.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays, money } from "./kit.js";
import { R, H, list, byId, saveRecord, deleteRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { LAYOUTS } from "./forms.js";
import { more } from "./ix.js";
import { RESEARCH_STATUS, compareOptions, ownershipCost, priceTrend, similarOwned, researchState, purchaseFrom, assetFrom } from "./research.js";

const lines = (a) => (a || []).join("\n");
const splitLines = (v) => String(v || "").split("\n").map((s) => s.trim()).filter(Boolean);

R.pages.research = {
  title: "Research",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, p = ctx.params || {};
    if (p.id) return detail(ctx, p.id);
    const all = list(st, "research");
    const cur = hqOf(st).wealth.currency;
    const open = all.filter((r) => !["bought", "dropped"].includes(r.status)).sort((a, b) => String(a.decideBy || "9999").localeCompare(String(b.decideBy || "9999")));
    const done = all.filter((r) => ["bought", "dropped"].includes(r.status));
    const card = (r) => { const s = researchState(r, k), c = compareOptions(r); const low = c.rows.filter((x) => x.price != null).sort((a, b) => a.price - b.price)[0];
      return `<li><a class="card rsx-c${s.late ? " late" : ""}" href="#/research?id=${encodeURIComponent(r.id)}"><span class="rsx-b"><b>${esc(r.title)}</b><small>${esc([RESEARCH_STATUS[r.status], s.line, r.decideBy ? `decide by ${shortDate(r.decideBy)}` : ""].filter(Boolean).join(" · "))}</small></span>
        <span class="rsx-amt">${low ? `<b>${esc(money(low.price, low.o.currency || r.currency || cur))}</b><small>lowest option</small>` : ""}${r.budget != null ? `<small>budget ${esc(money(r.budget, r.currency || cur))}</small>` : ""}</span></a></li>`; };
    return `${header(ctx, { title: "Purchase research", sub: "Compare the options before you buy: prices you've seen, what it really costs to own, and why you chose. Ash HQ never buys anything.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="research">${icon("plus")}<span>Research something</span></button>` })}
    ${all.length ? `${open.length ? section("Considering", `<ul class="rsx-list">${open.map(card).join("")}</ul>`, { ico: "search" }) : ""}${done.length ? section("Decided", `<ul class="rsx-list">${done.map(card).join("")}</ul>`, { ico: "check" }) : ""}`
      : section("", empty({ ico: "search", title: "Thinking of buying something?", text: "Add what you're considering and the options you've found. Log prices as you see them and Ash HQ lays them side by side, with the cost of owning each over its life.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="research">Research something</button>` }))}`;
  },
};

function detail(ctx, id) {
  const st = ctx.state, k = ctx.today;
  const r = byId(st, "research", id);
  if (!r) return `${header(ctx, { title: "Not found" })}${section("", `<p class="hint">It may have been deleted. <a class="linkish" href="#/research">All research</a></p>`)}`;
  const cur = r.currency || hqOf(st).wealth.currency;
  const c = compareOptions(r), s = researchState(r, k);
  const sim = similarOwned(r, { assets: list(st, "asset"), garments: list(st, "garment"), collectibles: list(st, "collectible"), digitals: list(st, "digital"), purchases: list(st, "purchase") });
  const m = (v, o) => (v == null ? "—" : esc(money(v, o?.currency || cur)));
  const col = (x, i) => {
    const o = x.o, cc = x.cost;
    return `<div class="rsx-opt${o.chosen ? " chosen" : ""}${x.overBudget ? " over" : ""}">
      <header><b>${esc(o.name)}</b><small>${esc([o.brand, o.store].filter(Boolean).join(" · ") || " ")}</small>${o.chosen ? `<em class="hq-chip ok">${icon("check")}Your choice</em>` : ""}</header>
      <div class="rsx-price"><b>${m(x.price, o)}</b><small>${esc(x.priceFrom ? x.priceFrom.replace(/\d{4}-\d{2}-\d{2}/, (d2) => shortDate(d2)) : "no price yet")}${x.overBudget ? " · over budget" : ""}</small>${x.trend.change != null ? `<small class="${x.trend.change < 0 ? "dn" : "up"}">${x.trend.change < 0 ? "▼" : "▲"} ${esc(money(Math.abs(x.trend.change), o.currency || cur))} since first seen</small>` : ""}</div>
      <dl class="rsx-own"><div><dt>To own${cc.years ? `, ${cc.years} yr` : ""}</dt><dd>${m(cc.total, o)}</dd></div><div><dt>Per year</dt><dd>${cc.perYear != null ? m(cc.perYear, o) : `<span class="hint">needs a lifespan</span>`}</dd></div>
        <div><dt>Warranty</dt><dd>${o.warrantyMonths ? `${o.warrantyMonths} months` : "—"}</dd></div>${o.rating ? `<div><dt>Your rating</dt><dd>${"★".repeat(o.rating)}</dd></div>` : ""}</dl>
      ${(o.pros || []).length ? `<ul class="rsx-pc pro">${o.pros.map((x2) => `<li>${esc(x2)}</li>`).join("")}</ul>` : ""}${(o.cons || []).length ? `<ul class="rsx-pc con">${o.cons.map((x2) => `<li>${esc(x2)}</li>`).join("")}</ul>` : ""}
      ${o.financing ? `<p class="hint small">${icon("card")} ${esc(o.financing)}</p>` : ""}
      <footer>${o.url ? `<a class="btn sm ghost" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">${icon("globe")}<span>Page</span></a>` : ""}<button type="button" class="btn sm ghost" data-act="rsx-opt" data-id="${esc(r.id)}" data-i="${i}">Edit</button>${!o.chosen && !["bought", "dropped"].includes(r.status) ? `<button type="button" class="btn sm" data-act="rsx-choose" data-id="${esc(r.id)}" data-i="${i}">Choose</button>` : ""}</footer>
    </div>`;
  };
  const chosenIdx = (r.options || []).findIndex((o) => o.chosen);
  return `${header(ctx, { title: r.title, sub: [RESEARCH_STATUS[r.status], r.budget != null ? `budget ${money(r.budget, cur)}` : "", r.decideBy ? `decide by ${shortDate(r.decideBy)} (${relDays(r.decideBy, k)})` : ""].filter(Boolean).join(" · "), actions: `<a class="btn ghost" href="#/research">${icon("back")}<span>All research</span></a><button type="button" class="btn" data-act="hq-edit" data-kind="research" data-id="${esc(r.id)}">${icon("edit")}<span>Edit</span></button>` })}
  ${r.status === "bought" ? `<section class="card rsx-done">${icon("check")}<div><b>Bought${chosenIdx >= 0 ? `: ${esc(r.options[chosenIdx].name)}` : ""}</b><p class="hint small">${r.purchaseId ? `<a class="linkish" href="#/purchases">The purchase record</a>` : "Recorded"}${r.assetId ? ` · <a class="linkish" href="#/home">In Home</a>` : ""}</p></div>${!r.assetId && chosenIdx >= 0 ? `<button type="button" class="btn sm" data-act="rsx-asset" data-id="${esc(r.id)}">Add it to Home</button>` : ""}</section>` : ""}
  ${r.need ? `<p class="rsx-need">${icon("quote")} ${esc(r.need)}</p>` : ""}
  <section class="card"><div class="cardhead"><h2 data-ico="layers">Options</h2><button type="button" class="btn sm primary" data-act="rsx-opt" data-id="${esc(r.id)}" data-i="-1">${icon("plus")}<span>Add an option</span></button></div>
    ${c.rows.length ? `<div class="rsx-cmp" style="--n:${c.rows.length}">${c.rows.map(col).join("")}</div>
      ${c.rows.length > 1 ? `<p class="hint small">${[c.cheapest ? `Lowest price: ${esc(c.cheapest)}.` : "", c.cheapestPerYear ? `Lowest per year of use: ${esc(c.cheapestPerYear)}.` : "", "Costs of ownership are worked out from the prices, subscriptions, resale and lifespans you entered."].filter(Boolean).join(" ")}</p>` : ""}`
      : `<p class="hint">Add the options you're weighing up: the price, where, warranty, how long it should last and any subscription.</p>`}
  </section>
  <div class="rsx-grid"><div class="rsx-main">
    ${c.matrix.length ? `<section class="card"><div class="cardhead"><h2 data-ico="grid">Features</h2></div><div class="rsx-mx-wrap"><table class="rsx-mx"><thead><tr><th scope="col"><span class="sr-only">Feature</span></th>${c.rows.map((x) => `<th scope="col">${esc(x.o.name)}</th>`).join("")}</tr></thead><tbody>${c.matrix.map((row) => `<tr class="${row.same ? "same" : ""}"><th scope="row">${esc(row.key)}</th>${row.cells.map((v) => `<td>${v == null ? `<span class="hint" title="Not recorded">—</span>` : esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="hint small">A dash means not recorded, not "no". Rows that are the same for every option are dimmed.</p></section>` : ""}
    <section class="card"><div class="cardhead"><h2 data-ico="trend">Prices you've seen</h2></div>
      ${(r.prices || []).length ? `<ol class="rsx-obs">${(r.prices || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20).map((o) => `<li><time>${esc(shortDate(o.date))}</time><span><b>${esc(o.option || "—")}</b>${o.store ? ` at ${esc(o.store)}` : ""}${o.note ? `<small>${esc(o.note)}</small>` : ""}</span><b class="rsx-op">${m(o.price)}</b></li>`).join("")}</ol>` : `<p class="hint small">Log a price whenever you see one. Ash HQ keeps the history; it never checks prices itself.</p>`}
      ${c.rows.length ? `<form class="rsx-pf" data-form="rsx-price" data-id="${esc(r.id)}"><select name="option" aria-label="Option">${c.rows.map((x) => `<option>${esc(x.o.name)}</option>`).join("")}</select><input name="price" inputmode="decimal" placeholder="Price" aria-label="Price" required><input name="store" placeholder="Where" aria-label="Where"><input type="date" name="date" value="${esc(k)}" max="${esc(k)}" aria-label="Date"><button class="btn sm primary">Log price</button></form>` : ""}
    </section>
  </div><div class="rsx-side" role="complementary" aria-label="Decision">
    <section class="card"><div class="cardhead"><h2 data-ico="decision">Decision</h2></div>
      <form data-form="rsx-why" data-id="${esc(r.id)}"><label class="kxf wide"><span class="kxf-l">Why this one</span><textarea name="rationale" rows="4" maxlength="4000" placeholder="What tipped it">${esc(r.rationale || "")}</textarea></label><button class="btn sm">Save</button></form>
      ${r.status !== "bought" && r.status !== "dropped" ? `<div class="rsx-acts">${chosenIdx >= 0 ? `<button type="button" class="btn primary" data-act="rsx-bought" data-id="${esc(r.id)}">${icon("check")}<span>I bought it</span></button>` : `<p class="hint small">Choose an option first, then record the purchase when you've made it.</p>`}<button type="button" class="btn ghost" data-act="rsx-drop" data-id="${esc(r.id)}">Not buying</button></div>
        <p class="hint small">${icon("lock")} "I bought it" only records a purchase you made yourself. Ash HQ never buys, orders or pays for anything.</p>` : ""}
    </section>
    ${(r.criteria || []).length ? `<section class="card"><div class="cardhead"><h2 data-ico="check">What matters</h2></div><ul class="prs-chipl">${r.criteria.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></section>` : ""}
    ${sim.length ? `<section class="card"><div class="cardhead"><h2 data-ico="box">You already have</h2></div><ul class="rsx-sim">${sim.map((x) => `<li><a class="linkish" href="${x.href}">${esc(x.name)}</a><small>${esc(x.why)}</small></li>`).join("")}</ul><p class="hint small">Matched by words in the name, so check it's really similar.</p></section>` : ""}
  </div></div>`;
}

/* ── options editor ── */
R.acts["rsx-opt"] = (el) => { const r = byId(H.state(), "research", el.dataset.id); if (!r) return false; const i = Number(el.dataset.i); H.openPanel({ kind: "rsx-opt", id: r.id, i, draft: i >= 0 ? structuredClone(r.options[i]) : { name: "", currency: r.currency || "" } }); return false; };
R.panels["rsx-opt"] = (ctx, p) => {
  const d = p.draft, num = (n, label, v, extra = "") => `<label class="kxf"><span class="kxf-l">${label}</span><span class="kx-sv"><input name="${n}" inputmode="decimal" value="${esc(v ?? "")}" ${extra}></span></label>`;
  return `<form class="rse" data-form="rsx-opt">
    <header class="rse-h"><div><div class="eyebrow">Option</div><h2>${p.i >= 0 ? esc(d.name) : "Add an option"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="kxf"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="name" value="${esc(d.name || "")}" required maxlength="200" data-focus></span></label>
    <div class="rse-g"><label class="kxf"><span class="kxf-l">Brand</span><span class="kx-sv wide"><input name="brand" value="${esc(d.brand || "")}"></span></label><label class="kxf"><span class="kxf-l">Store</span><span class="kx-sv wide"><input name="store" value="${esc(d.store || "")}"></span></label></div>
    <div class="rse-g">${num("price", "Price", d.price)}${num("currency", "Currency", d.currency, 'maxlength="3" placeholder="USD"')}${num("rating", "Your rating (0–5)", d.rating, 'type="number" min="0" max="5"')}</div>
    <div class="rse-g">${num("warrantyMonths", "Warranty (months)", d.warrantyMonths, 'type="number" min="0"')}${num("lifespanYears", "Should last (years)", d.lifespanYears, 'type="number" min="1"')}${num("subMonthly", "Subscription per month", d.subMonthly)}${num("resale", "Expected resale", d.resale)}</div>
    <label class="kxf wide"><span class="kxf-l">Features <small>(one per line, “Key: value”)</small></span><textarea name="features" rows="4">${esc(lines(d.features))}</textarea></label>
    <div class="rse-g"><label class="kxf wide"><span class="kxf-l">Pros <small>(one per line)</small></span><textarea name="pros" rows="3">${esc(lines(d.pros))}</textarea></label><label class="kxf wide"><span class="kxf-l">Cons <small>(one per line)</small></span><textarea name="cons" rows="3">${esc(lines(d.cons))}</textarea></label></div>
    ${more("Link, financing, reviews and notes", `<label class="kxf"><span class="kxf-l">Link (https)</span><span class="kx-sv wide"><input type="url" name="url" value="${esc(d.url || "")}"></span></label><label class="kxf wide"><span class="kxf-l">Financing</span><span class="kx-sv wide"><input name="financing" value="${esc(d.financing || "")}" placeholder="e.g. 0% for 12 months"></span></label><label class="kxf wide"><span class="kxf-l">Reviews you read</span><textarea name="reviews" rows="2">${esc(d.reviews || "")}</textarea></label><label class="kxf wide"><span class="kxf-l">Notes</span><textarea name="notes" rows="2">${esc(d.notes || "")}</textarea></label>`)}
    <footer class="rse-f">${p.i >= 0 ? `<button type="button" class="btn danger ghost" data-act="rsx-opt-del">Remove</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer></form>`;
};
const numOf = (v) => { const s = String(v ?? "").replace(/[^\d.]/g, ""); return s ? Number(s) : undefined; };
R.forms["rsx-opt"] = (f) => {
  const p = H.panel(); if (!p) return;
  const r = byId(H.state(), "research", p.id); if (!r) return;
  const fd = new FormData(f), g = (n) => String(fd.get(n) || "").trim();
  const opt = { ...(p.i >= 0 ? r.options[p.i] : {}), name: g("name"), brand: g("brand") || undefined, store: g("store") || undefined, price: numOf(g("price")), currency: g("currency").toUpperCase() || undefined, rating: numOf(g("rating")),
    warrantyMonths: numOf(g("warrantyMonths")), lifespanYears: numOf(g("lifespanYears")), subMonthly: numOf(g("subMonthly")), resale: numOf(g("resale")), url: g("url") || undefined, financing: g("financing") || undefined,
    features: splitLines(fd.get("features")), pros: splitLines(fd.get("pros")), cons: splitLines(fd.get("cons")), reviews: g("reviews") || undefined, notes: g("notes") || undefined };
  if (!opt.name) { H.toast("Give the option a name"); return; }
  const options = [...(r.options || [])]; if (p.i >= 0) options[p.i] = opt; else options.push(opt);
  if (saveRecord("research", { ...r, options })) { H.closePanel(); H.toast(p.i >= 0 ? "Saved" : "Option added"); }
};
R.acts["rsx-opt-del"] = () => { const p = H.panel(); const r = p && byId(H.state(), "research", p.id); if (!r) return false; const options = r.options.filter((_, i) => i !== p.i); if (saveRecord("research", { ...r, options })) { H.closePanel(); H.toast("Option removed", { label: "Undo", run: () => saveRecord("research", r) }); } return false; };
R.acts["rsx-choose"] = (el) => { const r = byId(H.state(), "research", el.dataset.id); if (!r) return false; const i = Number(el.dataset.i); saveRecord("research", { ...r, status: "decided", options: r.options.map((o, j) => ({ ...o, chosen: j === i })) }); H.toast(`Chose ${r.options[i].name}`, { label: "Undo", run: () => saveRecord("research", r) }); return false; };
R.acts["rsx-drop"] = (el) => { const r = byId(H.state(), "research", el.dataset.id); if (!r) return false; saveRecord("research", { ...r, status: "dropped" }); H.toast("Marked as not buying", { label: "Undo", run: () => saveRecord("research", r) }); return false; };
R.forms["rsx-price"] = (f) => {
  const r = byId(H.state(), "research", f.dataset.id); if (!r) return;
  const fd = new FormData(f), price = numOf(fd.get("price"));
  if (price == null) { H.toast("Enter the price you saw"); return; }
  const date = String(fd.get("date") || H.ctx().today); if (date > H.ctx().today) { H.toast("Pick today or an earlier day"); return; }
  if (saveRecord("research", { ...r, prices: [...(r.prices || []), { date, option: String(fd.get("option") || ""), price, store: String(fd.get("store") || "").trim() || undefined }] })) H.toast("Price logged");
};
R.forms["rsx-why"] = (f) => { const r = byId(H.state(), "research", f.dataset.id); if (!r) return; if (saveRecord("research", { ...r, rationale: String(new FormData(f).get("rationale") || "").trim() || undefined })) H.toast("Saved"); };
R.acts["rsx-bought"] = (el) => {
  const st = H.state(), r = byId(st, "research", el.dataset.id); if (!r) return false;
  const opt = (r.options || []).find((o) => o.chosen); if (!opt) return false;
  const k = H.ctx().today, cur = r.currency || hqOf(st).wealth.currency;
  const trend = priceTrend(r.prices, opt.name);
  const purchase = saveRecord("purchase", purchaseFrom(r, { ...opt, price: trend.latest?.price ?? opt.price, currency: opt.currency || cur }, k));
  if (!purchase) return false;
  saveRecord("research", { ...r, status: "bought", purchaseId: purchase.id });
  H.toast("Purchase recorded", { label: "Undo", run: () => { saveRecord("research", r); deleteRecord("purchase", purchase.id); } });
  return false;
};
R.acts["rsx-asset"] = (el) => {
  const st = H.state(), r = byId(st, "research", el.dataset.id); if (!r) return false;
  const opt = (r.options || []).find((o) => o.chosen); if (!opt) return false;
  const a = saveRecord("asset", assetFrom(r, opt, H.ctx().today));
  if (a) { saveRecord("research", { ...r, assetId: a.id }); H.toast("Added to Home"); }
  return false;
};

LAYOUTS.research = () => [
  { f: "title", label: "What are you considering?", focus: true, wide: true },
  { f: "category", label: "Kind", opts: [["", "—"], ["appliance", "Appliance"], ["electronics", "Electronics"], ["furniture", "Furniture"], ["equipment", "Equipment"], ["vehicle", "Vehicle"], ["clothing", "Clothing"], ["collectible", "Collectible"], ["digital", "Digital"], ["home", "Home"], ["travel", "Travel"], ["other", "Other"]] },
  { f: "status", label: "Status", opts: Object.entries(RESEARCH_STATUS) },
  { f: "budget", label: "Budget" }, { f: "currency", label: "Currency", ph: "USD" }, { f: "decideBy", label: "Decide by" },
  { f: "need", label: "Why you need it", rows: 2 }, { f: "criteria", label: "What matters (one per line)", rows: 3 },
];

R.quick.push({ id: "research", label: "Research a purchase", icon: "search", dept: "lifestyle", act: "hq-new", data: { kind: "research" }, words: "buy compare options price research shopping" });
export { ownershipCost };
