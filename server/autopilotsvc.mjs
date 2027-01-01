/* ──────────────────────────────────────────────────────────────────────────
   Sprint 09: Autopilot on the server. The same pure detectors the page uses
   (js/hq/autopilot.js) run here on a schedule and after syncs, so trusted
   organising happens while every device is closed.

   Applying is atomic: the changed records and the history entry that records
   them (kind "autolog", with every field's previous value) are written in one
   store transaction (store.putItems). Either all of it is saved or none of it.
   Undo is atomic the same way. Each change is applied at most once ever, and
   a record you changed since Autopilot last read it is left alone.
   ────────────────────────────────────────────────────────────────────────── */
import { proposals, planRun, logOps, undoPatches, safeOps, opKey, DETECTORS, levelOf } from "../js/hq/autopilot.js";
import { cleanHQ, cleanRecord } from "../js/hq/records.js";
import { withHistory } from "../js/hq/links.js";
import { bookingsFrom, proposalPlan } from "../js/hq/bookings.js";
import { ownerDay } from "./notify.mjs";

export const KINDS_IN = ["txn", "bill", "trip", "reservation", "loan", "expense", "peer", "person", "doc", "task", "event", "account", "fgoal", "goal", "habit", "renewal", "purchase", "chore", "asset", "supply"];

const fmtDate = (k) => { const d = new Date(`${k}T12:00:00Z`); return Number.isNaN(+d) ? String(k) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };
const fmtMoney = (cur) => (n) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur || "USD" }).format(Number(n) || 0); } catch { return `${cur} ${Number(n).toFixed(2)}`; } };

export async function loadLists(store) {
  const out = {};
  for (const k of KINDS_IN) out[k] = await store.listItems(k).catch(() => []);
  return out;
}

/**
 * Booking confirmations in the Inbox that aren't on a trip yet (or change one), as Autopilot inputs. Reads the Travel
 * category only, the last 60 days, one proposal per confirmation. Nothing is created: the proposal opens the email.
 */
export async function mailBookings({ mail, reservations = [], trips = [], today, limit = 40 } = {}) {
  if (!mail) return [];
  let threads = [];
  try { threads = (await mail.list({ cat: "travel", box: "all", limit })).threads || []; } catch { return []; }
  const since = today ? new Date(Date.parse(`${today}T00:00:00Z`) - 60 * 86_400_000).toISOString() : "";
  const out = [], seen = new Set();
  for (const t of threads) {
    if (since && t.date && t.date < since) continue;
    const full = await mail.thread(t.id).catch(() => null);
    if (!full) continue;
    const byKey = new Map();
    for (const m of full.messages || []) for (const p of bookingsFrom({ id: t.id, subject: m.subject || t.subject, text: m.text || m.snippet || "", from: m.from || t.from, date: m.date || t.date })) byKey.set(`${p.type}|${p.confirmation || p.name}`, p);
    for (const p of byKey.values()) {
      const plan = proposalPlan(p, { reservations, trips });
      if (plan.action === "same") continue;
      const key = `${t.id}:${p.type}:${p.confirmation || p.name || ""}`.slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      const what = { create: "New booking", update: "Changed booking", cancel: "Cancelled booking", review: "Booking to review" }[plan.action] || "Booking";
      out.push({ key, title: `${what}: ${p.name || p.provider || p.type}${plan.trip ? ` (${plan.trip.name})` : ""}`, sub: `From "${String(t.subject || "").slice(0, 80)}". ${plan.why.join("; ")}`.slice(0, 300), href: `#/inbox?t=${encodeURIComponent(t.id)}`, action: plan.action });
    }
  }
  return out;
}

/** Everything Autopilot would say right now, computed on the server. */
export async function serverProposals({ store, mail, at = Date.now(), keep = null } = {}) {
  const hq = cleanHQ((await store.getMeta("hq")) || {});
  const lists = await loadLists(store);
  if (keep) for (const k of Object.keys(lists)) lists[k] = lists[k].filter((r) => keep(r, k)); // e.g. Ask Ash: only allowed categories, never private records
  const today = (await ownerDay(store, at)).key;
  const cur = hq.wealth.currency;
  const notDupes = new Set(Object.keys(hq.actions?.dismiss || {}).filter((k) => k.startsWith("dupe:")).map((k) => k.slice(5)));
  const mb = levelOf(hq, "bookings") === "off" ? [] : await mailBookings({ mail, reservations: lists.reservation, trips: lists.trip, today });
  const ls = await store.getMeta("lastSync").catch(() => null);
  const props = proposals({ lists, today, cur, rates: hq.wealth.fx || {}, money: fmtMoney(cur), date: fmtDate, notDupes, mailBookings: mb, hq, now: at, healthSync: ls?.at ? { last: ls.at, source: ls.source } : null });
  return { hq, lists, today, props };
}

/** Every op key ever applied (undone or not), so nothing is applied twice. */
export const appliedKeys = (logs) => new Set(logs.flatMap((l) => (l.ops || []).map((o) => o.key).filter(Boolean)));

/**
 * Apply ops atomically with their history entry. Records changed since `seen` (their updatedAt differs) are skipped.
 * → { log, items, skipped } (log null when nothing changed)
 */
export async function applyOps({ store, det, ops, auto = false, title = "", at = Date.now(), seen = null, applied = null }) {
  const iso = new Date(at).toISOString();
  const current = new Map();
  const get = async (k, id) => { const key = `${k}:${id}`; if (!current.has(key)) current.set(key, await store.getItem(k, id)); return current.get(key); };
  const safe = safeOps(ops);
  const skipped = [];
  const entries = [];
  for (const o of safe) {
    const key = opKey(det, o);
    if (applied?.has(key)) { skipped.push({ op: o, why: "Applied before (undone changes are never re-applied)" }); continue; }
    const rec = await get(o.kind, o.id);
    if (!rec) { skipped.push({ op: o, why: "The record no longer exists" }); continue; }
    if (seen && seen.get(`${o.kind}:${o.id}`) && seen.get(`${o.kind}:${o.id}`) !== rec.updatedAt) { skipped.push({ op: o, why: "You changed it since Autopilot looked; left as you have it" }); continue; }
    entries.push({ det, key, op: o });
  }
  const logged = logOps(entries, (k, id) => current.get(`${k}:${id}`));
  if (!logged.length) return { log: null, items: [], skipped };
  const patches = new Map();
  for (const x of logged) { const k = `${x.kind}:${x.id}`; const p = patches.get(k) || { kind: x.kind, id: x.id, set: {} }; p.set[x.field] = x.to === "" ? undefined : x.to; patches.set(k, p); }
  const items = [];
  for (const { kind, id, set } of patches.values()) {
    const prev = current.get(`${kind}:${id}`);
    const next = cleanRecord(kind, { ...prev, ...set, createdAt: prev.createdAt }, new Date(at));
    if (!next) continue;
    next.hist = withHistory(prev, next, { by: "autopilot", at: iso });
    items.push({ kind, id, data: next });
  }
  // A history entry holds up to LOG_OPS field changes. A bigger batch is split into several entries (a record's
  // changes are never split between two), all written in the same atomic write, so every change can be undone.
  const chunks = [];
  let cur = [];
  const byRec = new Map();
  for (const x of logged) { const k = `${x.kind}:${x.id}`; if (!byRec.has(k)) byRec.set(k, []); byRec.get(k).push(x); }
  for (const ops of byRec.values()) { if (cur.length && cur.length + ops.length > LOG_OPS) { chunks.push(cur); cur = []; } cur.push(...ops); }
  if (cur.length) chunks.push(cur);
  const logs = chunks.map((ops, i) => cleanRecord("autolog", { at: iso, det, title: `${title || DETECTORS[det]?.label || det}${chunks.length > 1 ? ` (part ${i + 1} of ${chunks.length})` : ""}`, auto, ops }, new Date(at)));
  if (logs.some((l) => !l || l.ops.length !== chunks[logs.indexOf(l)].length)) throw new Error("History entry would lose changes"); // never write what can't be undone
  await store.putItems([...items, ...logs.map((l) => ({ kind: "autolog", id: l.id, data: l }))]);
  return { log: logs[0], logs, changes: logged.length, items: items.map((x) => ({ kind: x.kind, rec: x.data })), skipped };
}
/** Field changes one history entry holds (the autolog schema's ops limit). */
export const LOG_OPS = 300;

/** Undo one history entry atomically: fields go back where they still hold Autopilot's value. → { log, items, restored } */
export async function undoLog({ store, id, at = Date.now() }) {
  const l = await store.getItem("autolog", id);
  if (!l) return { error: "not-found" };
  if (l.undoneAt) return { error: "already-undone", log: l };
  const recs = new Map();
  for (const o of l.ops || []) { const k = `${o.kind}:${o.id}`; if (!recs.has(k)) recs.set(k, await store.getItem(o.kind, o.id)); }
  const patches = undoPatches(l.ops, (k, rid) => recs.get(`${k}:${rid}`));
  const iso = new Date(at).toISOString();
  const items = [];
  for (const { kind, id: rid, patch } of patches) {
    const prev = recs.get(`${kind}:${rid}`);
    const next = cleanRecord(kind, { ...prev, ...patch, createdAt: prev.createdAt }, new Date(at));
    if (!next) continue;
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k];
    next.hist = withHistory(prev, next, { by: "you", at: iso, note: "Undid an Autopilot change" });
    items.push({ kind, id: rid, data: next });
  }
  const log = { ...l, undoneAt: iso, updatedAt: iso };
  await store.putItems([...items, { kind: "autolog", id: l.id, data: log }]);
  return { log, items: items.map((x) => ({ kind: x.kind, rec: x.data })), restored: patches.length };
}

/**
 * The scheduled job: work out proposals, apply the ops of detectors you set to run by themselves, save a count of
 * what's waiting for review (for notifications and the status page). Sample data is never touched: sample records
 * only exist in a browser tab.
 */
export function autopilotJob({ store, mail, onProposals = null, now = () => Date.now() }) {
  return {
    id: "autopilot", label: "Autopilot", dept: "system", every: 30 * 60_000, afterSync: true,
    async run({ dry, at }) {
      const { hq, props } = await serverProposals({ store, mail, at });
      const visible = props.filter((p) => !hq.actions?.dismiss?.[`ap:${p.key}`] && !(hq.actions?.snooze?.[`ap:${p.key}`] > new Date(at).toISOString().slice(0, 10)));
      const byDept = {};
      for (const p of visible) byDept[p.dept] = (byDept[p.dept] || 0) + 1;
      const review = visible.filter((p) => p.ops?.length && levelOf(hq, p.det) !== "auto").length;
      await store.setMeta("autopilot.summary", { at: new Date(at).toISOString(), total: visible.length, review, byDept, urgent: visible.filter((p) => p.when === "now").length });
      await onProposals?.({ visible, review });
      const auto = Object.fromEntries(Object.keys(DETECTORS).filter((d) => levelOf(hq, d) === "auto").map((d) => [d, true]));
      const logs = await store.listItems("autolog");
      const plan = planRun(props, { trust: auto, applied: appliedKeys(logs) });
      const explain = [`Looked at ${props.length} proposal${props.length === 1 ? "" : "s"}; ${review} wait${review === 1 ? "s" : ""} for your review.`];
      if (!Object.keys(auto).length) explain.push("No detector is set to act by itself, so nothing was changed.");
      if (!plan.length) return { summary: visible.length ? `${visible.length} suggestion${visible.length === 1 ? "" : "s"}, nothing to do by itself` : "Nothing to suggest", explain, quiet: true, changes: 0 };
      const byDet = new Map();
      for (const e of plan) (byDet.get(e.det) || byDet.set(e.det, []).get(e.det)).push(e.op);
      if (dry) {
        for (const [det, ops] of byDet) explain.push(`${DETECTORS[det].label}: would ${ops.map((o) => o.label || `${o.kind} ${o.id}`).slice(0, 8).join("; ")}${ops.length > 8 ? "; …" : ""}`);
        return { summary: `Would make ${plan.length} change${plan.length === 1 ? "" : "s"}`, explain, changes: 0, detail: { would: plan.length } };
      }
      let n = 0, logId = null;
      const applied = appliedKeys(logs);
      for (const [det, ops] of byDet) {
        const r = await applyOps({ store, det, ops, auto: true, title: DETECTORS[det].label, at: now(), applied });
        if (r.log) { n += r.changes; logId = r.log.id; explain.push(`${DETECTORS[det].label}: ${r.logs.flatMap((l) => l.ops).map((o) => `${o.field} ${o.from || "(empty)"} → ${o.to}`).slice(0, 6).join("; ")}${r.logs.length > 1 ? ` (in ${r.logs.length} history entries, each undone separately)` : ""}`); }
        for (const s of r.skipped) explain.push(`Skipped ${s.op.label || s.op.id}: ${s.why}`);
      }
      return { summary: n ? `Made ${n} change${n === 1 ? "" : "s"} you allowed (each can be undone)` : "Nothing needed changing", explain, changes: n, logId };
    },
  };
}
