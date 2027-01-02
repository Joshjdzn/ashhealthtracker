/* ──────────────────────────────────────────────────────────────────────────
   Sprint 12: the server side of the compatibility adapters (pure mapping in
   js/hq/ecoadapt.js). Specular's provisional protocol is push-based and
   signed; this module:

   - signs exactly as Specular verifies (src/ecosystem/bridge.ts sign());
   - pushes what Ash HQ shares with Specular (vacation, unavailable, travel,
     busy) as availability windows, one message per request, oldest change
     first, at most PUSH_PER_RUN a run (Specular accepts 120 a minute);
   - remembers what Specular accepted (meta eco.pushed.<app>: externalId →
     { rev, del, rid }) with one atomic update per answer, fenced on the
     settings revision (a disconnect or a change of choices mid-run stops it);
     message ids are deterministic, so a retry is a duplicate there, never a
     second write;
   - receives what Specular will push to Ash HQ (POST
     /bridge/v1/specular-hq/inbound) with the same signature, replay and
     freshness checks, once the owner has issued Specular a signing secret.
     Specular doesn't send anything yet ("awaiting the common specification"),
     so this is ready, not proven live.
   Nothing here runs unless the owner chose this protocol for Specular, gave
   its address and credential, and switched categories on.
   ────────────────────────────────────────────────────────────────────────── */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PROVISIONAL, planPush, specularEnvelope, readSpecularAnswer, PEER_ZONE, SPECULAR_MAP } from "../js/hq/ecoadapt.js";

export const PUSH_PER_RUN = 100;
export const CLOCK_SKEW_S = 300;
export const NONCE_TTL_MS = 10 * 60_000;
export const MAX_BODY = 64 * 1024;

/** Specular's signature: hex HMAC-SHA256(secret, METHOD\nPATH\nTS\nNONCE\nsha256hex(body)). */
export function signBridge(secret, method, path, ts, nonce, body) {
  const digest = createHash("sha256").update(body).digest("hex");
  return createHmac("sha256", secret).update(`${method.toUpperCase()}\n${path}\n${ts}\n${nonce}\n${digest}`).digest("hex");
}
/** "keyId:secret" as Specular shows it once → { keyId, secret } | null */
export function parseCredential(s) {
  const t = String(s || "").trim();
  const i = t.indexOf(":");
  if (i < 8) return null;
  const keyId = t.slice(0, i), secret = t.slice(i + 1);
  return /^[A-Za-z0-9_-]{8,80}$/.test(keyId) && /^[A-Za-z0-9_-]{20,200}$/.test(secret) ? { keyId, secret } : null;
}
/** Headers for one signed POST. */
export function signedHeaders({ keyId, secret }, path, body, at = Date.now()) {
  const ts = String(Math.floor(at / 1000)), nonce = randomBytes(18).toString("base64url");
  return { "content-type": "application/json", accept: "application/json", "x-bridge-key": keyId, "x-bridge-timestamp": ts, "x-bridge-nonce": nonce, "x-bridge-signature": signBridge(secret, "POST", path, ts, nonce, body) };
}

/**
 * Push Ash HQ's shared availability to Specular. ctx: { store, app, peer (cleaned settings), cred, fetchPeer, published
 * (ecopub rows as [{ key, category, recordId, rev, deleted, payload }]), guard (settings revision), fence, now }.
 * → { sent, accepted, duplicates, stale, refused, problems, status }
 */
export async function pushSpecular({ store, app, peer, cred, fetchPeer, published, guard, fence = null, now = () => Date.now() }) {
  const st = { app, sent: 0, accepted: 0, duplicates: 0, stale: 0, refused: 0, pending: 0, problems: [], status: "ok" };
  const shared = new Set(Object.keys(peer.share || {}).filter((c) => SPECULAR_MAP[c]));
  const mine = published.filter((p) => shared.has(p.category));
  const pushedKey = `eco.pushed.${app}`;
  // what Specular accepted, for this connection's epoch only (a disconnect or new address starts a new epoch; a late
  // answer to a message sent under the old one is never recorded against the new one)
  const stored = await store.getMeta(pushedKey);
  const pushed = stored && stored.epoch === peer.epoch && stored.items && typeof stored.items === "object" ? stored.items : {};
  const plan = planPush(mine, pushed, { zone: PEER_ZONE[app] });
  st.pending = plan.length;
  const path = "/bridge/v1/ash-hq/inbound";
  for (const m of plan.slice(0, PUSH_PER_RUN)) {
    // the settings must still be what this run started with (a disconnect or new choices stop it)
    const cur = await store.getMeta(guard.guardMeta);
    if (JSON.stringify(cur?.[guard.path[0]]?.[guard.path[1]] ?? null) !== JSON.stringify(guard.equals)) { st.status = "settings-changed"; break; }
    const env = specularEnvelope(m, now());
    const body = JSON.stringify(env);
    let r;
    try { r = await fetchPeer(`${peer.url}${path}`, { method: "POST", headers: signedHeaders(cred, path, body, now()), body }); }
    catch (e) { st.problems.push(`Specular couldn't be reached (${e.message})`); st.status = "unavailable"; break; }
    let data = null;
    try { data = await r.json(); } catch { /* not JSON */ }
    const a = readSpecularAnswer(r.status, data);
    st.sent += 1;
    if (a.ok || a.done) {
      if (a.ok) { if (data?.duplicate) st.duplicates += 1; else if (data?.stale) st.stale += 1; else st.accepted += 1; }
      else { st.refused += 1; st.problems.push(a.problem); }
      await store.updateMeta(pushedKey, (p) => {
        if (p && Number.isInteger(p.epoch) && p.epoch > peer.epoch) return undefined; // a newer connection: not ours to write
        const next = p && p.epoch === peer.epoch && p.items ? p : { epoch: peer.epoch, items: {} };
        next.items[m.externalId] = { rev: m.revision, del: m.deleted, rid: m.rid, ...(a.ok ? {} : { refused: String(a.problem).slice(0, 200) }) };
        return next;
      }, { fence });
      continue;
    }
    st.problems.push(a.problem);
    st.status = a.retry ? "retry-later" : "refused";
    break;
  }
  st.pending = Math.max(0, st.pending - st.accepted - st.duplicates - st.stale - st.refused);
  return st;
}

/**
 * Check a signed inbound request from a peer using Specular's scheme. secretFor(keyId) → secret | null.
 * seen(nonce) → true when the nonce was new (and is now remembered). → { ok } | { status, error }
 */
export async function verifySigned(headers, rawBody, path, { keyId: expectedKey, secret }, seen, at = Date.now()) {
  const h = (k) => { const v = headers[k]; return Array.isArray(v) ? v[0] ?? "" : v ?? ""; };
  if (Buffer.byteLength(rawBody || "") > MAX_BODY) return { status: 413, error: "too large" };
  const keyId = h("x-bridge-key"), ts = h("x-bridge-timestamp"), nonce = h("x-bridge-nonce"), sig = h("x-bridge-signature");
  if (!expectedKey || !secret || keyId !== expectedKey) return { status: 401, error: "invalid or revoked credentials" };
  if (!/^\d{9,11}$/.test(ts) || Math.abs(at / 1000 - Number(ts)) > CLOCK_SKEW_S) return { status: 401, error: "stale or missing timestamp" };
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(nonce)) return { status: 401, error: "missing nonce" };
  const expected = Buffer.from(signBridge(secret, "POST", path, ts, nonce, rawBody || ""));
  const given = Buffer.from(String(sig));
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { status: 401, error: "bad signature" };
  if (!(await seen(nonce))) return { status: 409, error: "replayed request" };
  return { ok: true };
}

/**
 * Specular's outbound kinds, as its buildExport() shapes them today, → Ash HQ's categories. Specular doesn't send yet;
 * these are the shapes in its code, so Ash HQ can receive them the day it does. Each becomes one received record
 * (the latest replaces the earlier by revision or, when Specular sends none yet, by time).
 */
export function fromSpecular(env, today) {
  const p = env?.payload && typeof env.payload === "object" ? env.payload : null;
  if (!p) return { error: "no payload" };
  const at = typeof env.occurredAt === "string" && !Number.isNaN(Date.parse(env.occurredAt)) ? new Date(env.occurredAt).toISOString() : null;
  if (!at) return { error: "no time" };
  const rev = Number.isInteger(env.revision) && env.revision > 0 ? env.revision : Math.floor(Date.parse(at) / 1000); // no revision yet: its time orders it
  if (env.kind === "alerts" && Number.isInteger(p.publicationReviews)) {
    const n = p.publicationReviews;
    return { items: [{ category: "business.alerts", recordId: "spec-alerts-publication", rev, payload: { title: `${n} publication ${n === 1 ? "match needs" : "matches need"} review`, severity: n ? "warning" : "info", at } }] };
  }
  if (env.kind === "owner.deadlines" && Array.isArray(p.days)) {
    const items = p.days.filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.day) && Number.isInteger(d.videos)).slice(0, 60).map((d) => ({
      category: "business.commitments", recordId: `spec-due-${d.day}-${String(d.channel || "all").replace(/[^A-Za-z0-9-]/g, "").slice(0, 30)}`, rev,
      payload: { title: `${d.videos} video${d.videos === 1 ? "" : "s"} due${d.channel ? ` · ${String(d.channel).slice(0, 80)}` : ""}${d.late ? " (late)" : ""}`, date: d.day },
    }));
    return { items };
  }
  if (env.kind === "vo.workload" && Array.isArray(p.narrators)) {
    const open = p.narrators.reduce((a, n) => a + (Number.isInteger(n?.open) ? n.open : 0), 0);
    const review = p.narrators.reduce((a, n) => a + (Number.isInteger(n?.toReview) ? n.toReview : 0), 0);
    return { items: [
      { category: "business.metrics", recordId: "spec-vo-open", rev, payload: { name: "Voiceover assignments open", period: today.slice(0, 7), value: open, unit: "count" } },
      { category: "business.metrics", recordId: "spec-vo-review", rev, payload: { name: "Voiceover submissions to review", period: today.slice(0, 7), value: review, unit: "count" } },
    ] };
  }
  return { error: `Ash HQ doesn't read "${String(env.kind).slice(0, 40)}" from Specular yet` };
}

export { PROVISIONAL };
