/* Search (#/search?q=): everything, from the server, a page at a time:
   your records and your email. Nothing is loaded into the page just to
   search it. Private groups follow Settings → "Private items in search". */
import { esc, icon, header, empty, plural } from "./kit.js";
import { R, H } from "./registry.js";
import { hqOf } from "./records.js";

const cache = new Map(); // q → { records: {rows, next, total}, mail: {rows, next}, loading }
function load(q, scope = "all", cursor) {
  const cur = cache.get(q) || { records: null, mail: null };
  cur.loading = true;
  cache.set(q, cur);
  return H.api.search(q, scope, cursor).then((r) => {
    if (scope !== "mail" && r.records) cur.records = cursor && cur.records ? { ...r.records, rows: [...cur.records.rows, ...r.records.rows] } : r.records;
    if (scope !== "records" && r.mail) cur.mail = cursor && cur.mail ? { ...r.mail, rows: [...cur.mail.rows, ...r.mail.rows] } : r.mail;
    if (r.eco) cur.eco = r.eco;
  }).catch((e) => { cur.error = e.message; }).finally(() => { cur.loading = false; if (H.ctx().page === "search") H.render(); });
}
const when = (d) => (d ? new Date(d).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "");

/** Sprint 11: what Specular HQ and Entertainment OS shared (received copies), with where each came from. */
const AVAIL = { connected: "connected", paused: "paused", disconnected: "not connected now", unreachable: "couldn't be reached last time", "not synced yet": "not synced yet" };
function ecoSection(eco) {
  if (!eco?.rows?.length) return "";
  return `<section class="card hq-sec"><div class="cardhead"><h2 data-ico="link">From your other apps · ${eco.total}</h2><a class="linkbtn" href="#/ecosystem">Ecosystem</a></div>
    <ul class="sr-list sr-eco">${eco.rows.map((x) => `<li><a href="${esc(x.href)}"><b>${esc(x.title)}</b><span>${esc(x.source)} · ${esc(x.category)}${x.date ? ` · ${esc(when(x.date))}` : ""}</span><em>Copy from ${esc(when(x.synced))}; ${esc(AVAIL[x.avail] || x.avail)}</em></a>${x.ext && /^https:\/\//.test(x.ext) ? `<a class="btn xs ghost" href="${esc(x.ext)}" target="_blank" rel="noopener noreferrer">Open in ${esc(x.source)}</a>` : ""}</li>`).join("")}</ul>
  </section>`;
}

R.pages.search = {
  title: "Search",
  render: (ctx) => {
    const q = String(ctx.params?.q || "").trim();
    const r = q ? cache.get(q) : null;
    const form = `<form class="hq-search sr-form" data-form="sr-search" role="search">${icon("search")}<input name="q" value="${esc(q)}" placeholder="Search records and email" aria-label="Search" autofocus></form>`;
    if (!q) return `${header(ctx, { title: "Search", sub: "Your records and your email, searched on the server." })}${form}`;
    if (!r || (!r.records && !r.mail)) return `${header(ctx, { title: "Search" })}${form}<div class="ix-skel">${"<i></i>".repeat(3)}</div>`;
    const recs = r.records?.rows || [], mail = r.mail?.rows || [];
    const sens = hqOf(ctx.state).privacy.searchSensitive;
    return `${header(ctx, { title: "Search", sub: `Results for “${q}”` })}${form}
      <div class="hq-cols sr-cols"><div class="col">
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="grid">Your records${r.records?.total ? ` · ${r.records.total}` : ""}</h2></div>
          ${recs.length ? `<ul class="sr-list">${recs.map((x) => `<li><a href="${esc(x.href)}"${x.kind && x.id ? ` data-act="sr-open" data-kind="${esc(x.kind)}" data-id="${esc(x.id)}" data-href="${esc(x.href)}"` : ""}><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></a></li>`).join("")}</ul>${r.records?.next ? `<button type="button" class="btn sm" data-act="sr-more" data-scope="records" data-cursor="${esc(r.records.next)}">Show more</button>` : ""}`
            : empty({ ico: "search", title: "No records match", text: sens ? "Search looks at titles, names, notes and places. Journal text is never searched." : "Private groups (journal, money, people, trips, documents) are left out: Settings → Privacy & data." })}
        </section>
      </div><div class="col">
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="mail">Email</h2><a class="linkbtn" href="#/inbox?q=${encodeURIComponent(q)}">In Inbox</a></div>
          ${mail.length ? `<ul class="sr-list">${mail.map((t) => `<li><a href="#/inbox?t=${encodeURIComponent(t.id)}"><b>${esc(t.subject || "(no subject)")}</b><span>${esc(t.from?.name || t.from?.email || "")} · ${esc(when(t.date))}</span><em>${esc(t.snippet)}</em></a></li>`).join("")}</ul>${r.mail?.next ? `<button type="button" class="btn sm" data-act="sr-more" data-scope="mail" data-cursor="${esc(r.mail.next)}">Show more</button>` : ""}`
            : empty({ ico: "mail", title: "No email matches", text: "Searches the subject, sender and preview of synced mail." })}
        </section>
        ${ecoSection(r.eco)}
      </div></div>`;
  },
  mount: (view, ctx) => {
    const q = String(ctx.params?.q || "").trim();
    if (q && !cache.has(q)) load(q);
  },
};
R.forms["sr-search"] = (f) => { const q = f.elements.q.value.trim(); if (q) cache.delete(q); H.setRouteParams(q ? { q } : {}); };
R.acts["sr-more"] = (el) => { const q = String(H.ctx().params?.q || "").trim(); load(q, el.dataset.scope, el.dataset.cursor); return false; };
R.acts["sr-open"] = (el) => {
  // a record opens on its page, with its form
  const go = () => H.runAct("hq-edit", { kind: el.dataset.kind, id: el.dataset.id });
  if (["trip", "journal", "event"].includes(el.dataset.kind)) { location.hash = el.dataset.href; return false; }
  addEventListener("hashchange", () => setTimeout(go, 0), { once: true });
  location.hash = el.dataset.href;
  return false;
};
export const searchCount = (q) => cache.get(q)?.records?.total ?? null;
void plural;
