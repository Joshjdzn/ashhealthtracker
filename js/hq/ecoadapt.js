/* ──────────────────────────────────────────────────────────────────────────
   Sprint 12: compatibility adapters between Ash HQ's Ecosystem Bridge v1 and
   the peers' own contracts, as found in their repositories (pure; tested in
   test/s12adapt.test.js; the server side is server/ecoadapt.mjs).

   Specular (repository Joshjdzn/ashspecular, branch claude/sprint-02-review-…,
   src/ecosystem/contracts.ts and bridge.ts, read on 2027-01-02) implements a
   PROVISIONAL protocol of its own, "specular-bridge/provisional-1", because
   Ash HQ's contract wasn't available to it:
     - push, not pull: each side POSTs one signed message at a time to the
       other's /bridge/v1/<sender>/inbound;
     - signed: X-Bridge-Key, X-Bridge-Timestamp (unix s, ±300 s),
       X-Bridge-Nonce (single use, 10 min), X-Bridge-Signature = hex
       HMAC-SHA256(secret, METHOD\nPATH\nTS\nNONCE\nsha256hex(body));
     - envelope { protocol, messageId, kind, occurredAt, sentAt, revision,
       payload }, strict (unknown fields refused), revision a positive
       integer that only grows per (kind, externalId);
     - from Ash HQ it accepts exactly one kind: availability.window
       { externalId, kind: time_off | unavailable | working_hours, startsOn,
         endsOn, startTime?, endTime?, confidence } or a deletion
       { externalId, deleted: true } — dates and times are civil, in the
       organisation's zone (America/New_York, its documented convention);
     - app ids agree with Ash HQ's: it calls Ash HQ "ash-hq".
   Rather than ask either app to rewrite its bridge, Ash HQ translates: what it
   already shares with Specular (vacation, unavailable, travel, busy) becomes
   availability windows, pushed with Specular's signature. Nothing else leaves
   (Specular has no kind for it yet, and Ash HQ never invents one).
   ────────────────────────────────────────────────────────────────────────── */

export const PROVISIONAL = "specular-bridge/provisional-1";
export const PROTOCOLS = {
  "ecosystem-bridge/1": { label: "Ecosystem Bridge v1 (Ash HQ's contract: the other app reads from Ash HQ)", transport: "pull", apps: ["specular-hq", "entertainment-os"] },
  [PROVISIONAL]: { label: "Specular provisional-1 (Specular's contract: signed messages pushed to it)", transport: "push", apps: ["specular-hq"] },
};
/** The zone a peer reads civil times in (its documented convention). */
export const PEER_ZONE = { "specular-hq": "America/New_York" };
/** What Ash HQ shares with Specular that its provisional contract can hold, and what it can't (said so on the page). */
export const SPECULAR_MAP = {
  "personal.vacation": "time_off",
  "personal.unavailable": "unavailable",
  "personal.travel": "unavailable",
  "personal.availability": "unavailable",
};
export const SPECULAR_UNMAPPED = { "personal.workprefs": "Specular's contract has no weekly working pattern yet", "personal.capacity": "Specular's contract has no weekly capacity yet" };

const DAY = 86_400_000;
const ID_OK = /^[A-Za-z0-9._:-]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, "0");

/** A short, stable hash (FNV-1a, 32-bit) → 8 hex chars. Not a secret: only keeps ids short and valid. */
export function shortHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
/** An externalId Specular accepts (letters, digits . _ : -, at most 120), stable for the same input. */
export function extId(category, recordId, suffix = "") {
  const short = { "personal.vacation": "vac", "personal.unavailable": "una", "personal.travel": "trv", "personal.availability": "busy" }[category] || "x";
  const clean = String(recordId).replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 60);
  const id = `ash.${short}.${clean}${suffix ? `.${suffix}` : ""}`;
  return id.length <= 110 && ID_OK.test(id) ? id : `ash.${short}.${shortHash(String(recordId))}${suffix ? `.${suffix}` : ""}`;
}

/** The civil date and time of an instant in a zone. → { date: "YYYY-MM-DD", time: "HH:MM" } */
export function civil(instant, zone) {
  const d = new Date(instant);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d);
  const g = (t) => parts.find((x) => x.type === t)?.value;
  return { date: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour") === "24" ? "00" : g("hour")}:${g("minute")}` };
}
const nextDate = (d) => new Date(Date.parse(`${d}T12:00:00Z`) + DAY).toISOString().slice(0, 10);

/**
 * One item Ash HQ publishes (category, recordId, payload) → the availability windows Specular's contract can hold.
 * → [{ externalId, payload }] (empty when it can't be represented). A busy block with times is split per day in the
 * peer's zone (its contract has no zone field); an all-day or dated item stays one window.
 */
export function toSpecularWindows(category, recordId, payload, { zone = PEER_ZONE["specular-hq"] } = {}) {
  const kind = SPECULAR_MAP[category];
  if (!kind || !payload) return [];
  const win = (id, startsOn, endsOn, extra = {}) => (DATE.test(startsOn) && DATE.test(endsOn) && endsOn >= startsOn ? [{ externalId: id, payload: { externalId: id, kind, startsOn, endsOn, ...extra, confidence: extra.confidence || "confirmed" } }] : []);
  if (category === "personal.availability") {
    const s = Date.parse(payload.start), e = Date.parse(payload.end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return [];
    const a = civil(s, zone), b = civil(e - 1, zone); // the last minute the block covers
    if (payload.allDay) return win(extId(category, recordId), a.date, b.date);
    const out = [];
    for (let d = a.date, i = 0; d <= b.date && i < 31; d = nextDate(d), i++) {
      const startTime = d === a.date ? a.time : "00:00";
      const endC = civil(e, zone);
      const endTime = d === b.date ? (endC.date === d ? endC.time : "23:59") : "23:59";
      if (startTime >= endTime) continue;
      out.push(...win(extId(category, recordId, d), d, d, { startTime, endTime }));
    }
    return out;
  }
  if (category === "personal.travel") return win(extId(category, recordId), payload.startDate, payload.endDate, { confidence: payload.availability === "limited" ? "tentative" : "confirmed" });
  return win(extId(category, recordId), payload.startDate, payload.endDate);
}

/**
 * What to send, given what Ash HQ publishes now and what was last accepted. published: [{ key: "category|recordId",
 * category, recordId, rev, deleted, payload }]; pushed: { externalId: { rev, del, rid } }.
 * → [{ externalId, revision, rid, deleted, payload }] in a stable order (deletions last).
 */
export function planPush(published, pushed = {}, opts = {}) {
  const want = new Map();
  for (const p of published) {
    if (!SPECULAR_MAP[p.category] || p.deleted) continue;
    for (const w of toSpecularWindows(p.category, p.recordId, p.payload, opts)) want.set(w.externalId, { ...w, rev: p.rev, rid: p.key });
  }
  const out = [];
  for (const [id, w] of want) {
    const had = pushed[id];
    if (had && !had.del && had.rev >= w.rev) continue; // already there at this revision
    out.push({ externalId: id, revision: Math.max(w.rev, (had?.rev || 0) + 1), rid: w.rid, deleted: false, payload: w.payload });
  }
  // anything Specular holds from Ash HQ that isn't wanted any more: a tombstone, with a newer revision
  for (const [id, had] of Object.entries(pushed)) {
    if (had.del || want.has(id)) continue;
    const src = published.find((p) => p.key === had.rid);
    out.push({ externalId: id, revision: Math.max((src?.rev || 0), had.rev + 1), rid: had.rid, deleted: true, payload: null });
  }
  return out.sort((a, b) => (a.deleted === b.deleted ? (a.externalId < b.externalId ? -1 : 1) : a.deleted ? 1 : -1));
}

/** The envelope for one message (strict: exactly the fields Specular's Envelope schema allows). */
export function specularEnvelope(m, at) {
  const iso = new Date(at).toISOString();
  let messageId = `${m.externalId}.r${m.revision}${m.deleted ? ".d" : ""}`;
  if (messageId.length > 120 || !ID_OK.test(messageId)) messageId = `ash.${shortHash(messageId)}.r${m.revision}${m.deleted ? ".d" : ""}`;
  return { protocol: PROVISIONAL, messageId, kind: "availability.window", occurredAt: iso, sentAt: iso, revision: m.revision, payload: m.deleted ? { externalId: m.externalId, deleted: true } : m.payload };
}

/** What a Specular answer means for Ash HQ. → { ok, done, retry, problem } */
export function readSpecularAnswer(status, body) {
  if (status === 200 && body?.ok === true) return { ok: true, done: true, note: body.duplicate ? "already received" : body.stale ? "it already had this or newer" : "accepted" };
  if (status === 503) return { ok: false, done: false, retry: true, problem: "Specular isn't accepting bridge messages right now (its ECOSYSTEM_BRIDGE_LIVE switch is off, or the connection there isn't enabled)" };
  if (status === 401) return { ok: false, done: false, retry: false, problem: `Specular refused the signature (${body?.error || "401"}): check the credential it issued to Ash HQ` };
  if (status === 403) return { ok: false, done: false, retry: false, problem: `Specular refused it: ${body?.error || "not allowed"} (turn on "Approved availability windows" for Ash HQ in Specular's Ecosystem settings)` };
  if (status === 409) return { ok: false, done: false, retry: true, problem: "Specular saw that request before (a repeated nonce); it will be sent again with a new one" };
  if (status === 429) return { ok: false, done: false, retry: true, problem: "Specular asked Ash HQ to slow down" };
  if (status === 400 || status === 422) return { ok: false, done: true, retry: false, problem: `Specular couldn't use one window: ${body?.error || status}` };
  return { ok: false, done: false, retry: true, problem: `Specular answered ${status || "nothing"}` };
}
