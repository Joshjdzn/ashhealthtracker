/* Search everything, on the server, a page at a time: records (tasks,
   events, notes, people, purchases, documents' titles…) and email (subject,
   sender and preview, from the synced copies). Nothing is loaded into the
   browser to search it.

   Privacy: with "Private items in search" off (Settings), sensitive groups
   (journal, decisions, money, people, trips, documents) and anything marked
   private are left out, as in the command palette. Journal text is never
   matched, only titles and dates. Document contents are never read. */

import { KINDS, KIND_IDS, cleanHQ } from "../js/hq/records.js";
import { APPS, CATEGORIES, bridgedSummary } from "../js/hq/ecosystem.js";
import { cleanPeers } from "./ecosystem.mjs";
import { customHay } from "../js/hq/customfields.js";

// what each kind is called, where it opens, and which of its fields are searched
const MAP = {
  task: { t: (r) => r.title, sub: (r) => `Task${r.due ? ` · due ${r.due}` : ""}${r.status === "done" ? " · done" : ""}`, href: () => "#/tasks", f: ["title", "notes", "category"] },
  event: { t: (r) => r.title, sub: (r) => `Event · ${r.start}${r.startTime ? ` ${r.startTime}` : ""}${r.feed ? ` · ${r.feed}` : ""}`, href: (r) => `#/calendar?v=day&d=${r.start}`, f: ["title", "location", "notes", "category"] },
  note: { t: (r) => r.title, sub: (r) => r.kind && r.kind !== "note" ? `Note · ${r.kind}` : "Note", href: (r) => `#/note?id=${encodeURIComponent(r.id)}`, f: ["title", "body", "summary", "author", "cite"] },
  // Sprint 10: food, experiments, opportunities
  restaurant: { t: (r) => r.name, sub: (r) => `Restaurant${r.city ? ` · ${r.city}` : ""}`, href: (r) => `#/places?id=${encodeURIComponent(r.id)}&k=restaurant`, f: ["name", "cuisine", "city", "area", "dishes"] },
  gift: { t: (r) => r.title, sub: (r) => `Gift · ${r.status || "idea"}${r.occasion ? ` · ${r.occasion}` : ""}`, href: () => "#/gifts", f: ["title", "store", "notes", "category"] },
  research: { t: (r) => r.title, sub: (r) => `Research · ${r.status || "researching"}`, href: (r) => `#/research?id=${encodeURIComponent(r.id)}`, f: ["title", "need", "rationale"] },
  // Sprint 11 §9: places open their profile in the places library
  place: { t: (r) => r.name, sub: (r) => `Place${r.city ? ` · ${r.city}` : ""}${r.status === "wishlist" ? " · want to visit" : ""}`, href: (r) => `#/places?id=${encodeURIComponent(r.id)}&k=place`, f: ["name", "city", "country", "address", "notes", "review", "favItems"] },
  experiment: { t: (r) => r.title, sub: () => "Experiment", href: () => "#/experiments", f: ["title", "hypothesis"] },
  opportunity: { t: (r) => r.title, sub: (r) => `Opportunity · ${r.type || "other"}`, href: () => "#/radar", f: ["title", "site"] },
  // Sprint 10: simulator scenarios and saved reviews (review text is searched by title only; it's journal-group)
  admincase: { t: (r) => r.title, sub: (r) => `Case · ${r.status || "open"}${r.ref ? ` · ${r.ref}` : ""}`, href: (r) => `#/cases?id=${encodeURIComponent(r.id)}`, f: ["title", "org", "ref"] },
  appt: { t: (r) => r.title, sub: (r) => `Appointment · ${r.date}`, href: () => "#/appointments", f: ["title", "provider", "location"] },
  sop: { t: (r) => r.title, sub: () => "Procedure", href: () => "#/procedures", f: ["title", "description"] },
  soprun: { t: (r) => r.title, sub: (r) => `Procedure run · ${r.anchor || ""}`, href: (r) => `#/procedures?run=${encodeURIComponent(r.id)}`, f: ["title", "notes"] },
  emergency: { t: () => "Emergency information", sub: () => "Who to call, instructions", href: () => "#/emergency", f: ["instructions"] },
  scenario: { t: (r) => r.name, sub: () => "Scenario", href: (r) => `#/simulate?id=${encodeURIComponent(r.id)}`, f: ["name", "notes"] },
  retro: { t: (r) => r.title || `${r.period} review`, sub: () => "Review", href: (r) => `#/story?p=${encodeURIComponent(r.period)}`, f: ["title"] },
  // Sprint 10: projects, collections, digital life (digital notes are never searched: references only)
  project: { t: (r) => r.title, sub: (r) => `Project · ${r.status || "idea"}`, href: () => "#/projects", f: ["title", "notes"] },
  collectible: { t: (r) => r.name, sub: () => "Collection item", href: (r) => `#/collections?c=${encodeURIComponent(r.collectionId || "")}`, f: ["name"] },
  digital: { t: (r) => r.name, sub: (r) => `Digital · ${r.kind || "account"}`, href: () => "#/digital", f: ["name", "provider"] },
  // Sprint 10: wardrobe
  garment: { t: (r) => r.name, sub: (r) => `Wardrobe${r.brand ? ` · ${r.brand}` : ""}${r.status === "wishlist" ? " · wishlist" : ""}`, href: (r) => (r.status === "wishlist" ? "#/wardrobe?t=wishlist" : "#/wardrobe"), f: ["name", "brand", "material"] },
  outfit: { t: (r) => r.name, sub: () => "Outfit", href: () => "#/wardrobe?t=outfits", f: ["name"] },
  // Sprint 10: medical records (privacy group "medical": left out when private items are hidden from search)
  provider: { t: (r) => r.name, sub: (r) => `Care team${r.specialty ? ` · ${r.specialty}` : ""}`, href: () => "#/medical?t=team", f: ["name", "specialty"] },
  appointment: { t: (r) => r.reason || "Appointment", sub: (r) => `Appointment · ${r.date}`, href: () => "#/medical", f: ["reason"] },
  labresult: { t: (r) => r.test, sub: (r) => `Lab result · ${r.date}`, href: (r) => `#/medical?t=labs&test=${encodeURIComponent(r.test)}`, f: ["test", "panel"] },
  medication: { t: (r) => r.name, sub: (r) => (r.kind === "supplement" ? "Supplement" : "Medication"), href: () => "#/medical?t=meds", f: ["name"] },
  vaccination: { t: (r) => r.name, sub: (r) => `Vaccination · ${r.date}`, href: () => "#/medical?t=vaccines", f: ["name"] },
  medhistory: { t: (r) => r.title, sub: () => "Health history", href: () => "#/medical?t=history", f: ["title"] },
  study: { t: (r) => r.what || "Study session", sub: (r) => `Study session · ${r.date}`, href: () => "#/learning", f: ["what"] },
  goal: { t: (r) => r.title, sub: (r) => `Goal · ${r.status}`, href: () => "#/goals", f: ["title", "description"] },
  habit: { t: (r) => r.title, sub: () => "Habit", href: () => "#/habits", f: ["title"] },
  chore: { t: (r) => r.title, sub: () => "Home care", href: () => "#/home", f: ["title", "area"] },
  asset: { t: (r) => r.name, sub: () => "Home", href: () => "#/home", f: ["name", "brand", "model"] },
  supply: { t: (r) => r.name, sub: () => "Supply", href: () => "#/supplies", f: ["name", "category"] },
  renewal: { t: (r) => r.title, sub: (r) => `Admin${r.due ? ` · ${r.due}` : ""}`, href: () => "#/admin", f: ["title", "provider"] },
  trip: { t: (r) => r.name, sub: (r) => `Trip${r.start ? ` · ${r.start}` : ""}`, href: (r) => `#/travel?id=${r.id}`, f: ["name", "destination", "notes"] },
  // never boundaries (private to the person's page); Sprint 10 adds the name they go by, work and place
  person: { t: (r) => r.name, sub: (r) => `Person${r.relation ? ` · ${r.relation}` : ""}`, href: (r) => `#/person?id=${encodeURIComponent(r.id)}`, f: ["name", "preferred", "relation", "notes", "email", "work", "location"] },
  interaction: { t: (r) => r.title || "A moment together", sub: (r) => `People · ${r.date}`, href: (r) => (r.people?.[0] ? `#/person?id=${encodeURIComponent(r.people[0])}&tab=timeline` : "#/people"), f: ["title", "place"] },
  experience: { t: (r) => r.title, sub: () => "Experience", href: () => "#/people", f: ["title", "place"] },
  decision: { t: (r) => r.title, sub: () => "Decision", href: () => "#/decisions", f: ["title", "context"] },
  journal: { t: (r) => r.title || `Journal · ${r.date}`, sub: (r) => `Journal · ${r.date}`, href: (r) => `#/journal?id=${r.id}`, f: ["title"] }, // titles only, never the text
  account: { t: (r) => r.name, sub: (r) => `Account · ${r.type}`, href: () => "#/accounts", f: ["name", "institution"] },
  txn: { t: (r) => r.merchant || r.category || "Transaction", sub: (r) => `Transaction · ${r.date}`, href: (r) => `#/transactions?m=${String(r.date).slice(0, 7)}`, f: ["merchant", "category", "note"] },
  bill: { t: (r) => r.name, sub: () => "Bill", href: () => "#/budget", f: ["name"] },
  holding: { t: (r) => `${r.symbol}${r.name ? ` · ${r.name}` : ""}`, sub: () => "Holding", href: () => "#/portfolio", f: ["symbol", "name"] },
  doc: { t: (r) => r.title, sub: (r) => `Document${r.expires ? ` · expires ${r.expires}` : ""}`, href: () => "#/documents", f: ["title", "issuer", "category"] },
  purchase: { t: (r) => r.item, sub: (r) => `Purchase${r.merchant ? ` · ${r.merchant}` : ""}${r.status ? ` · ${r.status}` : ""}`, href: () => "#/purchases", f: ["item", "merchant", "orderId", "notes"] },
  autorule: { t: (r) => r.name, sub: () => "Rule", href: () => "#/rules", f: ["name"] },
};

const words = (q) => String(q || "").toLowerCase().split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 2).slice(0, 8);
const dateOf = (r) => r.date || r.start || r.due || r.createdAt?.slice(0, 10) || "";

export function createSearch({ store }) {
  async function records(q, { cursor = 0, limit = 20 } = {}) {
    const ws = words(q);
    if (!ws.length) return { rows: [], next: null, total: 0 };
    const hq = cleanHQ((await store.getMeta("hq")) || {});
    const sensitiveOk = hq.privacy.searchSensitive;
    const hits = [];
    for (const kind of KIND_IDS) {
      const m = MAP[kind];
      if (!m) continue;
      if (KINDS[kind].sensitive && !sensitiveOk) continue;
      if (KINDS[kind].dept && hq.departments[KINDS[kind].dept] === false) continue;
      for (const r of await store.listItems(kind)) {
        if (r.archived || (r.private && !sensitiveOk)) continue;
        if (kind === "doc" && r.identity && !sensitiveOk) continue;
        const hay = `${m.f.map((f) => r[f]).flat().filter((v) => typeof v === "string").join(" ")} ${customHay(r)}`.toLowerCase(); // your own fields are searched with the record
        if (!ws.every((w) => hay.includes(w))) continue;
        const title = String(m.t(r) || "").slice(0, 200);
        const score = ws.reduce((n, w) => n + (title.toLowerCase().startsWith(w) ? 6 : title.toLowerCase().includes(w) ? 3 : 1), 0);
        hits.push({ kind, id: r.id, title, sub: m.sub(r), href: m.href(r), date: dateOf(r), score });
      }
    }
    hits.sort((a, b) => b.score - a.score || (a.date < b.date ? 1 : -1));
    const start = Math.max(0, Number(cursor) || 0);
    const rows = hits.slice(start, start + limit).map(({ score, ...x }) => x);
    return { rows, next: start + limit < hits.length ? String(start + limit) : null, total: hits.length };
  }
  async function mail(q, { cursor, limit = 20 } = {}) {
    if (!words(q).length) return { rows: [], next: null };
    const r = await store.extList("mthr", { q: String(q).toLowerCase().slice(0, 200), notTags: ["spam", "trash"], cursor: cursor || undefined, limit: Math.min(50, limit) });
    return { rows: r.rows.map((x) => ({ id: x.data.id, subject: x.data.subject, from: x.data.from, date: x.data.date, snippet: String(x.data.snippet || "").slice(0, 160), acct: x.data.acct })), next: r.next || null };
  }
  /**
   * Sprint 11 §24.2: what your other apps shared with Ash HQ (received copies only; Ash HQ never queries another
   * app's database). Only categories you still choose to receive; money categories follow "Private items in
   * search". Each row says which app it's from, when that app last synced, whether it's reachable now, and links
   * back to the record in its own app (https only).
   */
  async function eco(q, { limit = 20 } = {}) {
    const ws = words(q);
    if (!ws.length) return { rows: [], total: 0 };
    const hq = cleanHQ((await store.getMeta("hq")) || {});
    const peers = cleanPeers((await store.getMeta("eco.peers")) || {});
    const status = {};
    const hits = [];
    for (const r of await store.listItems("bridged")) {
      if (r.deleted || r.hidden || !r.payload || !peers[r.app]?.receive?.[r.category]) continue;
      if ((r.private || CATEGORIES[r.category]?.sensitive) && !hq.privacy.searchSensitive) continue;
      const s = bridgedSummary(r);
      const hay = [s.title, s.detail, r.payload.project, r.payload.franchise, r.payload.kind, r.note, CATEGORIES[r.category]?.label].filter((v) => typeof v === "string").join(" ").toLowerCase();
      if (!ws.every((w) => hay.includes(w))) continue;
      if (!status[r.app]) status[r.app] = (await store.getMeta(`eco.status.${r.app}`)) || {};
      const st = status[r.app];
      const avail = peers[r.app].paused ? "paused" : !peers[r.app].url || !peers[r.app].inKey ? "disconnected" : st.lastError ? "unreachable" : st.lastOk ? "connected" : "not synced yet";
      const title = String(s.title || "").slice(0, 200);
      const score = ws.reduce((n, w) => n + (title.toLowerCase().startsWith(w) ? 6 : title.toLowerCase().includes(w) ? 3 : 1), 0);
      hits.push({ kind: "bridged", id: r.id, app: r.app, source: APPS[r.app]?.name || r.app, type: r.type, category: CATEGORIES[r.category]?.label || r.category, title, detail: String(s.detail || "").slice(0, 200), date: s.date || "", synced: st.lastOk || r.updatedAt || null, avail, href: "#/ecosystem", ext: typeof r.payload.url === "string" && /^https:\/\//.test(r.payload.url) ? r.payload.url.slice(0, 500) : null, score });
    }
    hits.sort((a, b) => b.score - a.score || (a.date < b.date ? 1 : -1));
    return { rows: hits.slice(0, Math.min(50, limit)).map(({ score, ...x }) => x), total: hits.length };
  }
  return { records, mail, eco };
}
