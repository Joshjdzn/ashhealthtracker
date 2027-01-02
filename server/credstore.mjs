/* ──────────────────────────────────────────────────────────────────────────
   Sprint 12: credential lists that can't lose or resurrect a key.

   The independent review reproduced a race in both companion keys and
   Ecosystem Bridge keys: a request read the list, a revocation landed, then
   the request wrote its stale copy back (to note "last used") and the revoked
   key was live again. The same shape could drop a key created at the same
   moment as another, or let a rotation overwrite a newer change.

   Every change now goes through store.updateMeta, one atomic read-modify-write
   (Postgres: the row locked for the whole step; the file store: one
   synchronous step). Rules:
   - create, revoke and rotate are functions of the list as it is stored at
     that moment, never of an earlier read;
   - using a key re-checks it under the same lock (still the same fingerprint,
     not revoked, not expired, allowed to do this) and changes only its usage
     fields (`use`, `lastUsedAt`), so usage can never overwrite security state;
   - the rate limit counts in the stored entry, so it holds across workers and
     restarts, not per process;
   - pruning keeps every live key and drops only the oldest dead ones.
   A request that was authorised a moment before a revocation can finish; no
   request after the revocation is authorised, and nothing can undo it.
   ────────────────────────────────────────────────────────────────────────── */

export const WINDOW_MS = 60_000;

/** Keep every live credential; drop the oldest dead ones until at most `keep` remain. */
export function prune(list, keep, isLive) {
  if (list.length <= keep) return list;
  let drop = list.length - keep;
  return list.filter((c) => { if (drop > 0 && !isLive(c)) { drop -= 1; return false; } return true; });
}

/**
 * A credential list kept in one setting.
 * @param {object} store
 * @param {string} key          the meta key
 * @param {object} [o]
 * @param {number} [o.keep]     at most this many entries (live ones are never dropped)
 * @param {(c) => boolean} [o.isLive]
 */
export function credList(store, key, { keep = 50, isLive = (c) => !c.revokedAt } = {}) {
  const all = async () => { const l = await store.getMeta(key); return Array.isArray(l) ? l : []; };
  /** fn(list) changes and returns the list, returns undefined to write nothing, or throws to refuse. → the stored list */
  async function update(fn) {
    const r = await store.updateMeta(key, (cur) => {
      const list = Array.isArray(cur) ? cur.filter((c) => c && typeof c === "object") : [];
      const next = fn(list);
      return next === undefined ? undefined : prune(next, keep, isLive);
    });
    return Array.isArray(r.value) ? r.value : [];
  }
  /** Revoke matching live entries in one step. → how many were revoked */
  async function revokeWhere(match, at) {
    let n = 0;
    await update((list) => {
      const iso = new Date(at).toISOString();
      const next = list.map((c) => (match(c) && !c.revokedAt ? (n++, { ...c, revokedAt: iso }) : c));
      return n ? next : undefined;
    });
    return n;
  }
  return { key, all, update, revokeWhere };
}

/**
 * Use a credential. Under the lock: the entry must still exist with the same fingerprint, `check` must pass
 * (revoked, expired, scope…), and the rate limit must allow it. Only `use` and `lastUsedAt` change.
 * @param {object} store
 * @param {string} key
 * @param {object} o
 * @param {string} o.id
 * @param {string} o.hash            the fingerprint the caller's key matched (read a moment earlier)
 * @param {number} o.at
 * @param {number} o.limit           requests per window
 * @param {(c, at) => null | { status, error }} o.check
 * @param {number} [o.touchEveryMs]  how often lastUsedAt moves (it's shown to the owner)
 * → { entry } | { status, error, retryAfter? }
 */
export async function useCredential(store, key, { id, hash, at, limit, check, windowMs = WINDOW_MS, touchEveryMs = 60_000 }) {
  let out = { status: 401, error: "That key isn't recognised" };
  await store.updateMeta(key, (cur) => {
    const list = Array.isArray(cur) ? cur : [];
    const i = list.findIndex((c) => c && c.id === id);
    const c = list[i];
    if (!c || c.hash !== hash) return undefined;
    const bad = check(c, at);
    if (bad) { out = bad; return undefined; }
    const u = c.use && Number.isFinite(c.use.start) && at >= c.use.start && at - c.use.start < windowMs ? { start: c.use.start, n: (c.use.n || 0) + 1 } : { start: at, n: 1 };
    if (u.n > limit) { out = { status: 429, error: "Too many requests; try again in a minute", retryAfter: Math.max(1, Math.ceil((u.start + windowMs - at) / 1000)) }; return undefined; }
    const touch = !c.lastUsedAt || at - Date.parse(c.lastUsedAt) >= touchEveryMs;
    list[i] = { ...c, use: u, ...(touch ? { lastUsedAt: new Date(at).toISOString() } : {}) };
    out = { entry: list[i] };
    return list;
  });
  return out;
}
