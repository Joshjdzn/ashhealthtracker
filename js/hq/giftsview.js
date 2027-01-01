/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §13: gifts (#/gifts, People) and what you share with someone.
   Gifts: occasions coming up and where each gift is up to, gifts in progress
   with budget and delivery, ideas per person (what you noted, then
   suggestions from their recorded interests, each with its source), and
   what you've given and received. Private: nothing is shared or sent, and
   nobody is ranked or scored.
   On a person's page: their gifts and ideas, and "Shared experiences", the
   kinds of things you've done together from your own records (counts only,
   never a ranking).
   Logic in gifts.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays, money } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { LAYOUTS } from "./forms.js";
import { avatar } from "./ix.js";
import { recallPerson } from "./memory.js";
import { addDays } from "./recur.js";
import { GIFT_OCCASIONS, GIFT_STATUS, GIFT_STEPS, nextStep, deliveryOf, occasionsAhead, giftHistory, ideasFor, giftSpend, inProgress, planFor } from "./gifts.js";

const STATE_LABEL = { none: "Nothing planned", idea: "An idea", planned: "Planned", bought: "Bought", wrapped: "Wrapped", given: "Given" };
const DELIVERY = { ordered: "Ordered", shipped: "On its way", delivered: "Delivered", returned: "Returned", cancelled: "Cancelled", unknown: "Unknown", wishlist: "Not ordered" };
const names = (st, ids = []) => ids.map((id) => byId(st, "person", id)?.name).filter(Boolean).join(", ");
const newGift = (prefill) => `data-act="hq-new" data-kind="gift" data-preset='${esc(JSON.stringify(prefill))}'`;

function steps(g) {
  const at = GIFT_STEPS.indexOf(g.status);
  return `<ol class="gfx-steps" aria-label="Progress: ${esc(GIFT_STATUS[g.status] || g.status)}">${GIFT_STEPS.slice(1).map((s, i) => `<li class="${i + 1 <= at ? "on" : ""}">${esc(GIFT_STATUS[s])}</li>`).join("")}</ol>`;
}

R.pages.gifts = {
  title: "Gifts",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const people = list(st, "person"), gifts = list(st, "gift"), ix = list(st, "interaction"), purchases = list(st, "purchase");
    const cur = hqOf(st).wealth.currency;
    const ahead = occasionsAhead(people, gifts, k, 90);
    const doing = inProgress(gifts, k);
    const spend = giftSpend(gifts, addDays(k, -365), k);
    const withIdeas = people.filter((p) => !p.archived && !p.private).map((p) => ({ p, ideas: ideasFor(p, gifts, ix, 5) })).filter((x) => x.ideas.length)
      .sort((a, b) => (ahead.findIndex((o) => o.p.id === a.p.id) + 1 || 999) - (ahead.findIndex((o) => o.p.id === b.p.id) + 1 || 999) || a.p.name.localeCompare(b.p.name)).slice(0, 12);
    const recent = gifts.filter((g) => !g.archived && (g.status === "given" || g.dir === "received")).sort((a, b) => String(b.givenOn || b.occasionDate || "").localeCompare(String(a.givenOn || a.occasionDate || ""))).slice(0, 8);
    if (!people.length && !gifts.length) return `${header(ctx, { title: "Gifts" })}${section("", empty({ ico: "gift", title: "Gifts, thought through", text: "Add people and their birthdays, and the ideas you have for them. Occasions, budgets and what you've given show up here. Private to you.", action: `<a class="btn primary" href="#/people">Go to People</a>` }))}`;
    return `${header(ctx, { title: "Gifts", sub: "Occasions coming up, ideas from what you know they like, and what you've given. Private to you: nothing is shared or sent.", actions: `<button type="button" class="btn primary" ${newGift({ status: "idea", dir: "give" })}>${icon("plus")}<span>Add a gift idea</span></button>` })}
    <div class="gfx-grid"><div class="gfx-main">
      <section class="card"><div class="cardhead"><h2 data-ico="calendar">Coming up</h2><span class="hint small">next 90 days</span></div>
        ${ahead.length ? `<ul class="gfx-occ">${ahead.map((o) => `<li class="st-${o.state}">${avatar(o.p)}<span class="gfx-ob"><b>${esc(o.p.name)}</b><small>${esc(o.label)} · ${esc(shortDate(o.date))} · ${esc(o.days === 0 ? "today" : relDays(o.date, k))}</small></span>
          <span class="gfx-os"><em>${esc(STATE_LABEL[o.state])}</em>${o.budget ? `<small>budget ${esc(money(o.budget, cur))}</small>` : ""}</span>
          ${o.state === "none" || o.state === "idea" ? `<button type="button" class="btn sm" ${newGift(planFor(o))}>Plan a gift</button>` : `<button type="button" class="btn sm ghost" data-act="hq-edit" data-kind="gift" data-id="${esc(o.gifts[0].id)}">Open</button>`}</li>`).join("")}</ul>`
          : `<p class="hint small">No birthdays, anniversaries or dates you've saved fall in the next 90 days. Add them on a person's About tab.</p>`}
      </section>
      ${doing.length ? `<section class="card"><div class="cardhead"><h2 data-ico="gift">In progress</h2></div><ul class="gfx-prog">${doing.map(({ g, over, late, days }) => { const dl = deliveryOf(g, purchases); return `<li class="${late ? "late" : ""}"><div class="gfx-ph"><b>${esc(g.title)}</b><small>${esc([names(st, g.people) ? `for ${names(st, g.people)}` : "", GIFT_OCCASIONS[g.occasion], g.occasionDate ? `${shortDate(g.occasionDate)}${late ? " (passed)" : days != null ? `, ${relDays(g.occasionDate, k)}` : ""}` : ""].filter(Boolean).join(" · "))}</small></div>
        ${steps(g)}
        <div class="gfx-pm">${g.budget != null || g.cost != null ? `<span class="${over ? "over" : ""}">${g.cost != null ? esc(money(g.cost, g.currency || cur)) : "No cost yet"}${g.budget != null ? ` of ${esc(money(g.budget, g.currency || cur))}` : ""}${over ? " · over budget" : ""}</span>` : ""}${dl ? `<span>${icon("box")} ${esc(DELIVERY[dl.state] || dl.state)}${dl.source === "purchase" ? "" : " (you noted)"}</span>` : ""}
          <span class="gfx-pa">${nextStep(g.status) ? `<button type="button" class="btn sm primary" data-act="gift-step" data-id="${esc(g.id)}">Mark ${esc(GIFT_STATUS[nextStep(g.status)].toLowerCase())}</button>` : ""}<button type="button" class="btn sm ghost" data-act="hq-edit" data-kind="gift" data-id="${esc(g.id)}">Edit</button></span></div></li>`; }).join("")}</ul></section>` : ""}
      <section class="card"><div class="cardhead"><h2 data-ico="bulb">Ideas</h2></div>
        ${withIdeas.length ? `<div class="gfx-ideas">${withIdeas.map(({ p, ideas }) => `<div class="gfx-ip"><a class="gfx-ipn" href="#/person?id=${encodeURIComponent(p.id)}">${avatar(p)}<b>${esc(p.name)}</b></a><ul>${ideas.map((x) => `<li class="k-${x.kind}"><span><b>${esc(x.text)}</b><small>${esc(x.source)}</small></span>${x.kind === "idea" ? `<button type="button" class="btn sm ghost" data-act="hq-edit" data-kind="gift" data-id="${esc(x.id)}">Open</button>` : `<button type="button" class="btn sm ghost" ${newGift({ title: x.kind === "noted" ? x.text : "", people: [p.id], status: "idea", dir: "give", ...(x.pref ? { fromPref: x.pref, notes: x.text } : {}) })}>Keep</button>`}</li>`).join("")}</ul></div>`).join("")}</div>
          <p class="hint small">${icon("info")} Suggestions come from the interests you recorded on each person, with the source shown. Nothing is guessed from the kind of relationship, and gifts you've already given aren't suggested again.</p>`
          : `<p class="hint small">Write gift ideas or interests on a person's record and they'll show here.</p>`}
      </section>
    </div><div class="gfx-side" role="complementary" aria-label="Gift history">
      <section class="card"><div class="cardhead"><h2 data-ico="coins">Past 12 months</h2></div>
        <div class="gfx-sum"><div><b>${spend.n}</b><small>${spend.n === 1 ? "gift given" : "gifts given"}</small></div><div><b>${spend.costed ? esc(money(spend.total, spend.currency || cur)) : "—"}</b><small>${spend.costed ? `recorded on ${plural(spend.costed, "gift")}` : "no costs recorded"}</small></div></div>
        ${Object.keys(spend.byOccasion).length ? `<ul class="gfx-by">${Object.entries(spend.byOccasion).sort((a, b) => b[1] - a[1]).map(([o, v]) => `<li><span>${esc(GIFT_OCCASIONS[o] || "Other")}</span><b>${esc(money(v, spend.currency || cur))}</b></li>`).join("")}</ul>` : ""}
      </section>
      <section class="card"><div class="cardhead"><h2 data-ico="history">Given and received</h2></div>
        ${recent.length ? `<ul class="gfx-hist">${recent.map((g) => `<li class="${g.dir === "received" ? "in" : "out"}"><span>${icon(g.dir === "received" ? "download" : "gift")}</span><span><b>${esc(g.title)}</b><small>${esc([g.dir === "received" ? `from ${names(st, g.people) || "someone"}` : `to ${names(st, g.people) || "someone"}`, g.givenOn || g.occasionDate ? shortDate(g.givenOn || g.occasionDate) : ""].filter(Boolean).join(" · "))}</small></span></li>`).join("")}</ul>` : `<p class="hint small">Gifts you mark as given, and ones you receive, are kept here.</p>`}
        <button type="button" class="btn sm ghost" ${newGift({ status: "received", dir: "received", givenOn: k })}>${icon("plus")}<span>Log a gift you received</span></button>
      </section>
    </div></div>`;
  },
};

R.acts["gift-step"] = (el) => {
  const st = H.state(), g = byId(st, "gift", el.dataset.id); if (!g) return false;
  const to = nextStep(g.status); if (!to) return false;
  const next = { ...g, status: to, ...(to === "given" && !g.givenOn ? { givenOn: H.ctx().today } : {}) };
  if (saveRecord("gift", next)) H.toast(`Marked ${GIFT_STATUS[to].toLowerCase()}`, { label: "Undo", run: () => saveRecord("gift", g) });
  return false;
};

LAYOUTS.gift = (ctx) => [
  { f: "title", label: "Gift", focus: true, wide: true },
  { f: "people", label: "For (or from)", opts: (ctx.state?.library?.persons || []).filter((p) => !p.archived).map((p) => [p.id, p.name]) },
  { f: "status", label: "Where it's up to", opts: Object.entries(GIFT_STATUS) },
  { f: "dir", label: "Direction", opts: [["give", "I'm giving it"], ["received", "I received it"]] },
  { f: "occasion", label: "Occasion", opts: [["", "—"], ...Object.entries(GIFT_OCCASIONS)] }, { f: "occasionDate", label: "Occasion date" },
  { f: "budget", label: "Budget" }, { f: "cost", label: "Cost" }, { f: "currency", label: "Currency", ph: "USD" },
  { f: "store", label: "Store" }, { f: "url", label: "Link" }, { f: "category", label: "Category" },
  { f: "delivery", label: "Delivery (if not a linked purchase)", opts: [["", "—"], ["ordered", "Ordered"], ["shipped", "Shipped"], ["delivered", "Delivered"]] },
  { f: "givenOn", label: "Given or received on" }, { f: "notes", label: "Notes", rows: 3 },
];

/* ── on a person's page: gifts and shared experiences ── */
const KIND_NAME = { trip: ["Trips", "travel"], restaurant: ["Restaurants", "fork"], experience: ["Experiences", "star"], interaction: ["Moments", "people"], note: ["Notes", "file"], event: ["Events", "calendar"], project: ["Projects", "briefcase"], place: ["Places", "pin"], journal: ["Journal", "journal"], goal: ["Goals", "goals"] };
export function personGifts(ctx, p) {
  const st = ctx.state, gifts = list(st, "gift"), ix = list(st, "interaction");
  const ideas = ideasFor(p, gifts, ix, 6), hist = giftHistory(p.id, gifts, ix).slice(0, 4);
  const open = gifts.filter((g) => !g.archived && (g.people || []).includes(p.id) && ["planned", "bought", "wrapped"].includes(g.status));
  if (!ideas.length && !hist.length && !open.length) return "";
  const cur = hqOf(st).wealth.currency;
  return section("Gifts", `${open.map((g) => `<p class="gfx-pl"><b>${esc(g.title)}</b> <span class="hq-chip">${esc(GIFT_STATUS[g.status])}</span>${g.occasionDate ? ` <small>${esc(shortDate(g.occasionDate))}</small>` : ""}</p>`).join("")}
    ${ideas.length ? `<ul class="prs-chipl">${ideas.map((x) => `<li title="${esc(x.source)}">${esc(x.text)}</li>`).join("")}</ul>` : ""}
    ${hist.length ? `<ul class="gfx-hist sm">${hist.map((h) => `<li class="${h.dir === "received" ? "in" : "out"}"><span>${icon(h.dir === "received" ? "download" : "gift")}</span><span><b>${esc(h.item)}</b><small>${esc([h.dir === "received" ? "received" : "given", h.date ? shortDate(h.date) : "", h.cost != null ? money(h.cost, h.currency || cur) : ""].filter(Boolean).join(" · "))}</small></span></li>`).join("")}</ul>` : ""}
    <a class="linkish small" href="#/gifts">All gifts</a>`, { ico: "gift" });
}
export function sharedExperiences(ctx, p) {
  const st = ctx.state, lib = st.library || {};
  const r = recallPerson(p.id, lib, hqOf(st).memory || {}, ctx.today);
  const kinds = Object.entries(r.byKind).filter(([k2]) => KIND_NAME[k2]);
  if (!kinds.length) return "";
  return section("Shared experiences", `<ul class="gfx-shared">${kinds.map(([k2, n]) => `<li>${icon(KIND_NAME[k2][1])}<b>${n}</b><span>${esc(KIND_NAME[k2][0].toLowerCase())}</span></li>`).join("")}</ul>
    ${r.places.length ? `<p class="hint small">Places you went together: ${esc(r.places.slice(0, 5).map((x) => x.place).join(", "))}</p>` : ""}
    <a class="linkish small" href="#/memory?p=${encodeURIComponent(p.id)}">Everything in memory</a>`, { ico: "camera", sub: "From your own records. Counts only: nothing is ranked." });
}

R.quick.push({ id: "gift", label: "Add a gift idea", icon: "gift", dept: "people", act: "hq-new", data: { kind: "gift" }, words: "gift present birthday idea wrap" });
