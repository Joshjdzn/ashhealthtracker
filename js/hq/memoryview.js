/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Memory (#/memory) in Mind.
   Ask about a person, a place or a record and see what you recorded: the
   last time together, the places you went, what happened around a trip,
   and what happened on this day in earlier years. Every memory opens its
   record and says why it came up (linked, with them, matched by the place
   words you typed, same day). You can say a connection isn't related
   (hidden from then on), keep a record out of memory altogether, and
   choose which kinds it may draw on. Journals and medical records are
   never used. Logic in memory.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays } from "./kit.js";
import { R, H, list, byId } from "./registry.js";
import { hqOf, cleanHQ } from "./records.js";
import { saveHQ } from "./overview.js";
import { hue, initials } from "./ix.js";
import { MEMORY_KINDS, MEMORY_OPT_IN, mayUse, moments, recallPerson, recallPlace, placeList, onThisDay, around, hideKey } from "./memory.js";

const ICO = { interaction: "users", experience: "sparkles", restaurant: "utensils", trip: "plane", cook: "fork", event: "calendar", reservation: "ticket", note: "bulb", goal: "flag", project: "folder", place: "pin", purchase: "box", txn: "card", doc: "file", decision: "decision" };
const WHY = { linked: "Linked", with: "With them", place: "Place words", "same day": "Same day" };
const WHY_TIP = { linked: "A link or reference field points at it", with: "The person is on it", place: "Its place words contain what you typed: check it's the same place", "same day": "It happened the same day" };

/** Where a memory opens. */
function hrefOf(m) {
  const id = encodeURIComponent(m.id);
  switch (m.k) {
    case "interaction": return m.people[0] ? `#/person?id=${encodeURIComponent(m.people[0])}` : "#/people";
    case "experience": return `#/archive?y=${String(m.date || "").slice(0, 4)}`;
    case "restaurant": return "#/food";
    case "trip": return `#/trip?id=${id}`;
    case "cook": return "#/food?t=cooking";
    case "event": return `#/calendar?v=day&d=${m.date}`;
    case "reservation": return m.tripId ? `#/trip?id=${encodeURIComponent(m.tripId)}` : "#/travel";
    case "note": return `#/note?id=${id}`;
    case "goal": return "#/goals";
    case "project": return "#/projects";
    case "place": return "#/destinations";
    case "purchase": return "#/purchases";
    case "txn": return `#/transactions?q=${encodeURIComponent(m.title)}`;
    case "doc": return "#/documents";
    case "decision": return `#/decision?id=${id}`;
    default: return "#/memory";
  }
}
const settings = (st) => hqOf(st).memory;

function rows(items, st, context, { showWhy = true, limit = 60, self = null } = {}) {
  if (!items.length) return "";
  const byYear = new Map();
  for (const m of items.slice(0, limit)) { const y = m.date ? m.date.slice(0, 4) : "Undated"; if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(m); }
  const name = (id) => byId(st, "person", id)?.name || "";
  return [...byYear.entries()].map(([y, ms]) => `<h3 class="mem-y">${esc(y)}</h3><ul class="mem-list">${ms.map((m) => `<li class="mem-i" style="--h:${hue(m.k)}">
    <span class="mem-ico">${icon(ICO[m.k] || "dot")}</span>
    <a class="mem-b" href="${hrefOf(m)}"><b>${esc(m.title)}</b><small>${esc([m.date ? shortDate(m.date) : "", MEMORY_KINDS[m.k], m.place, m.people.filter((id) => id !== self).map(name).filter(Boolean).join(", ")].filter(Boolean).join(" · "))}</small></a>
    ${showWhy ? `<em class="mem-why ${m.why.replace(" ", "-")}" title="${esc(WHY_TIP[m.why] || "")}">${WHY[m.why] || m.why}</em>` : ""}
    <span class="mem-act">${context && m.why !== "linked" ? `<button type="button" class="linkbtn" data-act="mem-hide" data-c="${esc(context)}" data-k="${m.k}" data-id="${esc(m.id)}" title="Don't show this here again">Not related</button>` : ""}<button type="button" class="linkbtn" data-act="mem-restrict" data-k="${m.k}" data-id="${esc(m.id)}" title="Never use this record in memory">Keep out</button></span>
  </li>`).join("")}</ul>`).join("");
}

R.pages.memory = {
  title: "Memory",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, p = ctx.params || {}, s = settings(st);
    const lib = st.library || {};
    const head = header(ctx, { title: "Memory", sub: "Ask about a person, a place or a day and see what you recorded. Every memory opens its record and says why it came up. Nothing is generated; journals and medical records are never used." });
    const search = `<form class="mem-q card" data-form="mem-q" role="search"><span class="kx-sv">${icon("search")}<input name="q" value="${esc(p.pl || (p.p ? byId(st, "person", p.p)?.name || "" : ""))}" placeholder="A person or a place: “Sam”, “Lisbon”" aria-label="Ask memory" list="mem-names" autocomplete="off"></span><datalist id="mem-names">${list(st, "person").map((x) => `<option value="${esc(x.name)}">`).join("")}</datalist><button type="submit" class="btn primary">Recall</button></form>`;

    if (p.p) {
      const person = byId(st, "person", p.p);
      if (!person) return `${head}${search}${empty({ ico: "user", title: "That person isn't in People" })}`;
      const r = recallPerson(person.id, lib, s, k);
      return `${head}${search}
        <section class="card mem-hero" style="--h:${hue(person.id)}"><span class="kx-av lg" style="--h:${hue(person.id)}">${esc(initials(person.name))}</span>
          <div><div class="mem-h" role="heading" aria-level="2">${esc(person.name)}</div>${r.last ? `<p>Last time together: <a href="${hrefOf(r.last)}">${esc(r.last.title)}</a>, ${esc(relDays(r.last.date, k))} (${esc(shortDate(r.last.date))})</p>` : `<p class="hint">Nothing recorded with ${esc(person.preferred || person.name.split(" ")[0])} yet.</p>`}
            ${r.places.length ? `<div class="mem-chips">${r.places.slice(0, 8).map((x) => `<a class="srcchip" href="#/memory?pl=${encodeURIComponent(x.place)}">${icon("pin")}${esc(x.place)} <small>${x.n}</small></a>`).join("")}</div>` : ""}</div>
          <a class="btn" href="#/person?id=${encodeURIComponent(person.id)}">${icon("user")}<span>Profile</span></a></section>
        ${r.items.length ? `<section class="card">${rows(r.items, st, `person:${person.id}`, { self: person.id })}</section>` : ""}
        ${foot(st)}`;
    }
    if (p.pl) {
      const r = recallPlace(p.pl, lib, s, k);
      const ctxKey = `place:${p.pl.toLowerCase().trim().split(/\s+/).join(" ")}`;
      return `${head}${search}
        <section class="card mem-hero place"><span class="mem-pin">${icon("pin")}</span><div><div class="mem-h" role="heading" aria-level="2">${esc(p.pl)}</div>
          ${r.last ? `<p>Last time: <a href="${hrefOf(r.last)}">${esc(r.last.title)}</a>, ${esc(relDays(r.last.date, k))} (${esc(shortDate(r.last.date))})</p>` : `<p class="hint">No past moments mention “${esc(p.pl)}” yet. Plans ahead aren't memories until they happen.</p>`}
          <p class="hint small">${plural(r.trips.length, "trip")} · ${plural(r.restaurants.length, "restaurant visit")} · matched by the place words you typed, so check each is the same ${esc(p.pl)}.</p></div></section>
        ${r.items.length ? `<section class="card">${rows(r.items, st, ctxKey, { showWhy: false })}</section>` : ""}
        ${foot(st)}`;
    }
    if (p.k && p.id) {
      const rec = byId(st, p.k, p.id);
      const r = around(p.k, p.id, lib, s, k);
      return `${head}${search}
        <section class="card mem-hero"><span class="mem-pin">${icon(ICO[p.k] || "dot")}</span><div><div class="mem-h" role="heading" aria-level="2">Around ${esc(rec?.name || rec?.title || rec?.dish || "this")}</div><p class="hint small">What it links to, what links to it, moments with the same people and on the same day.</p></div></section>
        ${r.items.length ? `<section class="card">${rows(r.items, st, `rec:${p.k}:${p.id}`)}</section>` : `<section class="card">${empty({ ico: "network", title: "Nothing connected yet" })}</section>`}
        ${foot(st)}`;
    }

    // home: on this day, people and places to ask about
    const otd = onThisDay(lib, s, k);
    const ms = moments(lib, s, k);
    const freq = new Map();
    for (const m of ms) for (const id of m.people) freq.set(id, (freq.get(id) || 0) + 1);
    const people = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([id, n]) => ({ p: byId(st, "person", id), n })).filter((x) => x.p);
    const places = placeList(lib, s, k).slice(0, 14);
    return `${head}${search}
      <div class="mem-grid">
        ${section("On this day", otd.length ? `<ul class="mem-list">${otd.map((m) => `<li class="mem-i" style="--h:${hue(m.k)}"><span class="mem-ico">${icon(ICO[m.k] || "dot")}</span><a class="mem-b" href="${hrefOf(m)}"><b>${esc(m.title)}</b><small>${m.yearsAgo === 1 ? "A year ago" : `${m.yearsAgo} years ago`} · ${esc(MEMORY_KINDS[m.k])}</small></a></li>`).join("")}</ul>` : `<p class="hint">Nothing you recorded happened on ${esc(shortDate(k))} in earlier years.</p>`, { ico: "history" })}
        ${section("People", people.length ? `<div class="mem-chips">${people.map(({ p: x, n }) => `<a class="srcchip" href="#/memory?p=${encodeURIComponent(x.id)}"><span class="kx-av" style="--h:${hue(x.id)}">${esc(initials(x.name))}</span>${esc(x.preferred || x.name)} <small>${n}</small></a>`).join("")}</div>` : `<p class="hint">Moments with people you log appear here.</p>`, { ico: "users", sub: "by moments recorded, not a ranking" })}
        ${section("Places", places.length ? `<div class="mem-chips">${places.map((x) => `<a class="srcchip" href="#/memory?pl=${encodeURIComponent(x.place)}">${icon("pin")}${esc(x.place)} <small>${x.n}</small></a>`).join("")}</div>` : `<p class="hint">Places you type on trips, visits and moments appear here.</p>`, { ico: "pin" })}
      </div>
      ${foot(st)}`;
  },
};

/** What memory may use, and what you kept out: changeable here. */
function foot(st) {
  const s = settings(st);
  const kinds = Object.keys(MEMORY_KINDS);
  const restricted = s.restricted || [];
  return `<details class="card mem-set"><summary>${icon("shield")} What memory may use${restricted.length ? ` · ${plural(restricted.length, "record")} kept out` : ""}</summary>
    <p class="hint small">Journals, medical records, your values and reviews are never used. Money, documents and private decisions only if you switch them on.</p>
    <div class="mem-chips" role="group" aria-label="Kinds memory may use">${kinds.map((k) => { const on = mayUse(k, s); return `<button type="button" class="srcchip${on ? " on" : ""}" aria-pressed="${on}" data-act="mem-kind" data-k="${k}">${icon(ICO[k] || "dot")}${esc(MEMORY_KINDS[k])}${MEMORY_OPT_IN.has(k) ? " <small>opt-in</small>" : ""}</button>`; }).join("")}</div>
    ${restricted.length ? `<h3 class="mem-y">Kept out</h3><ul class="mem-list">${restricted.map((key) => { const [k, id] = key.split(":"); const r = byId(st, k, id); return `<li class="mem-i"><span class="mem-b"><b>${esc(r?.name || r?.title || r?.dish || r?.merchant || key)}</b><small>${esc(MEMORY_KINDS[k] || k)}</small></span><span class="mem-act"><button type="button" class="linkbtn" data-act="mem-unrestrict" data-key="${esc(key)}">Allow again</button></span></li>`; }).join("")}</ul>` : ""}
    ${(s.hidden || []).length ? `<p class="hint small">${plural(s.hidden.length, "connection")} you marked “not related” stay hidden. <button type="button" class="linkbtn" data-act="mem-unhide">Show them again</button></p>` : ""}
  </details>`;
}

// while exploring sample data, what you hide or keep out stays on this page (sample ids never reach your settings)
const saveMem = (patch) => {
  const st = H.state(), hq = hqOf(st), next = { ...hq, memory: { ...hq.memory, ...patch } };
  // first-run samples: what you hide or keep out here names sample records, so it stays on the page
  if (st.demo && !st.explore) { st.hq = cleanHQ(next); H.render(); return; }
  saveHQ(next); // while exploring, saveHQ keeps it in this tab
};
R.forms["mem-q"] = (f) => {
  const q = f.elements.q.value.trim();
  if (!q) { H.setRouteParams({ p: null, pl: null, k: null, id: null }); return false; }
  const low = q.toLowerCase();
  const person = list(H.state(), "person").find((x) => x.name.toLowerCase() === low || (x.preferred || "").toLowerCase() === low) || list(H.state(), "person").find((x) => x.name.toLowerCase().split(/\s+/)[0] === low);
  H.setRouteParams(person ? { p: person.id, pl: null, k: null, id: null } : { pl: q, p: null, k: null, id: null });
  return false;
};
R.acts["mem-hide"] = (el) => {
  const s = settings(H.state());
  saveMem({ hidden: [...new Set([...(s.hidden || []), hideKey(el.dataset.c, { k: el.dataset.k, id: el.dataset.id })])] });
  H.toast("Won't show here again", { label: "Undo", run: () => saveMem({ hidden: settings(H.state()).hidden.filter((x) => x !== hideKey(el.dataset.c, { k: el.dataset.k, id: el.dataset.id })) }) });
  return false;
};
R.acts["mem-restrict"] = (el) => {
  const key = `${el.dataset.k}:${el.dataset.id}`, s = settings(H.state());
  saveMem({ restricted: [...new Set([...(s.restricted || []), key])] });
  H.toast("Kept out of memory. The record itself is unchanged.", { label: "Undo", run: () => saveMem({ restricted: settings(H.state()).restricted.filter((x) => x !== key) }) });
  return false;
};
R.acts["mem-unrestrict"] = (el) => { saveMem({ restricted: settings(H.state()).restricted.filter((x) => x !== el.dataset.key) }); return false; };
R.acts["mem-unhide"] = () => { saveMem({ hidden: [] }); return false; };
R.acts["mem-kind"] = (el) => {
  const s = settings(H.state()), k = el.dataset.k;
  saveMem({ kinds: { ...(s.kinds || {}), [k]: !mayUse(k, s) } });
  return false;
};
