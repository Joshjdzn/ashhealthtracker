/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: revision-aware caching for heavy pure calculations.

   Every save replaces the one record list it changes (saveRecord writes a
   new library object and a new array for that kind; other kinds keep their
   arrays). So the identity of a list is its revision: if the same arrays,
   settings object and day are passed again, the answer can't have changed.
   memoArgs wraps a pure function and reuses its last few answers when every
   argument is identical, comparing plain option objects one level deep
   (their properties by identity). Anything new, including a new array after
   a save, recomputes. Never used for functions that read the clock or
   anything outside their arguments.
   ────────────────────────────────────────────────────────────────────────── */

const plain = (v) => v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/** Same argument: identical, or a plain object whose own properties are identical. */
function same(a, b) {
  if (a === b) return true;
  if (!plain(a) || !plain(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

const stats = { hits: 0, misses: 0 };
export const cacheStats = () => ({ ...stats });

/** fn(...args) with its last `size` answers kept, keyed by argument identity. */
export function memoArgs(fn, { size = 4 } = {}) {
  const slots = [];
  const wrapped = (...args) => {
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s.args.length === args.length && s.args.every((x, j) => same(x, args[j]))) {
        if (i) { slots.splice(i, 1); slots.unshift(s); }
        stats.hits++;
        return s.value;
      }
    }
    stats.misses++;
    const value = fn(...args);
    slots.unshift({ args, value });
    if (slots.length > size) slots.pop();
    return value;
  };
  wrapped.clear = () => { slots.length = 0; };
  return wrapped;
}

/* One answer per name, reused while its dependencies are identical (like a memo hook). Arrays come back as a
   shallow copy so a caller sorting or filtering in place can't change what the next caller gets. */
const named = new Map();
export function cachedBy(name, deps, fn) {
  const s = named.get(name);
  if (s && s.deps.length === deps.length && s.deps.every((d, i) => d === deps[i])) { stats.hits++; return Array.isArray(s.value) ? s.value.slice() : s.value; }
  stats.misses++;
  const value = fn();
  named.set(name, { deps, value });
  return Array.isArray(value) ? value.slice() : value;
}
/** What a page-level calculation depends on in the app's state: every record list, settings, the day logs, the day. */
export const stateDeps = (ctx) => { const st = ctx.state || {}; return [st.library, st.hq, st.raw, st.days, st.prefs, st.demo, st.explore, ctx.today]; };
export const clearCaches = () => named.clear();
