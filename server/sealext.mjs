/* Encryption at rest for synced and logged content, in the storage layer.

   These "ext" collections hold text that came from outside or says a lot
   about you, so their rows are sealed by the vault before they reach the
   database:
     mmsg    email messages (bodies, headers, attachment names)
     mthr    email conversation summaries (subject, people, preview)
     mdraft  drafts written in Ash HQ
     msent   receipts of messages sent from Ash HQ
     rulelog what each automation did
     ailog   what Ask Ash sent to Anthropic, and the answer
     seclog  the security log: sign-ins, sessions, two-step and passkey changes (Sprint 06)
   A row's id, date (sort key) and tags stay readable: they're how the
   Inbox lists, counts and filters without opening every row. Tags hold
   only structure (account, category, unread, thread id), never words.

   Search still works: the search text is turned into keyed tokens
   (vault.indexToken). A word becomes the HMAC of the word, and also of its
   first 3 to 6 letters, so "invo" finds "invoice". The database holds
   tokens, never the words. Matching is by whole word or word start (not
   the middle of a word), and a very long conversation is searchable by
   its first few thousand distinct words.

   Every other part of the server keeps calling store.extPut, extGet, …
   as before: this wraps them in place. A row that won't open (the key was
   lost or changed) is left out of lists and reads as missing, and the count
   is kept for the status page. */

export const SEALED_COLLS = ["mmsg", "mthr", "mdraft", "msent", "rulelog", "ailog", "seclog", "bin", "jobrun", "ecoevt", "ecopub"];
const MAX_TOKENS = 5000;
const WORD = /[\p{L}\p{N}]+/gu;

/** Search text → space-separated tokens: every whole word first, then word starts (3–6 letters), up to a cap. */
export function searchTokens(text, tok) {
  const words = [...new Set(String(text || "").toLowerCase().match(WORD) || [])];
  const out = new Set();
  for (const w of words) { if (out.size >= MAX_TOKENS) break; out.add(tok(`w|${w}`)); }
  for (const w of words) {
    for (let k = 3; k <= Math.min(6, w.length); k++) { if (out.size >= MAX_TOKENS) break; out.add(tok(`p|${w.slice(0, k)}`)); }
    if (out.size >= MAX_TOKENS) break;
  }
  return [...out].join(" ");
}
/** A search query → the tokens to look for: a short word must match whole; a longer one by its start (up to 6 letters). */
export function queryTokens(q, tok) {
  const words = (String(q || "").toLowerCase().match(WORD) || []).slice(0, 8);
  return words.map((w) => (w.length < 3 ? tok(`w|${w}`) : tok(`p|${w.slice(0, 6)}`))).join(" ");
}

export function sealExt(store, vault, { colls = SEALED_COLLS } = {}) {
  const set = new Set(colls);
  const raw = {
    extPut: store.extPut.bind(store), extPutIf: store.extPutIf?.bind(store), extGet: store.extGet.bind(store), extGetMany: store.extGetMany.bind(store),
    extList: store.extList.bind(store), extCount: store.extCount.bind(store), extIds: store.extIds.bind(store), extTagCounts: store.extTagCounts.bind(store),
  };
  const health = { unreadable: 0, lastUnreadableAt: null };
  const seal = (data) => ({ __s: vault.seal(data ?? null), __k: vault.keyId });
  const UNREADABLE = Symbol("unreadable");
  function open(data) {
    if (!data || typeof data.__s !== "string") return data; // written before sealing (the migration seals it)
    try { return vault.open(data.__s); } catch { health.unreadable += 1; health.lastUnreadableAt = new Date().toISOString(); return UNREADABLE; }
  }
  const openRow = (r) => { if (!r) return r; const d = open(r.data); return d === UNREADABLE ? null : { ...r, data: d }; };
  const q = (o = {}) => (o.q ? { ...o, q: queryTokens(o.q, vault.indexToken) } : o);

  store.extPut = (coll, rows) => (set.has(coll) ? raw.extPut(coll, rows.map((r) => ({ ...r, search: r.search ? searchTokens(r.search, vault.indexToken) : "", data: seal(r.data) }))) : raw.extPut(coll, rows));
  // Sprint 12: conditional write; `expect` is the raw stored value (as extRaw read it), the new data is sealed
  if (store.extPutIf) store.extPutIf = (coll, rows) => (set.has(coll) ? raw.extPutIf(coll, rows.map((r) => ({ ...r, search: r.search ? searchTokens(r.search, vault.indexToken) : "", data: seal(r.data) }))) : raw.extPutIf(coll, rows));
  store.extGet = async (coll, id) => (set.has(coll) ? openRow(await raw.extGet(coll, id)) : raw.extGet(coll, id));
  store.extGetMany = async (coll, ids) => (set.has(coll) ? (await raw.extGetMany(coll, ids)).map(openRow).filter(Boolean) : raw.extGetMany(coll, ids));
  store.extList = async (coll, o = {}) => {
    if (!set.has(coll)) return raw.extList(coll, o);
    const r = await raw.extList(coll, q(o));
    return { ...r, rows: r.rows.map(openRow).filter(Boolean) };
  };
  store.extCount = (coll, o = {}) => raw.extCount(coll, set.has(coll) ? q(o) : o);
  store.extIds = (coll, o = {}) => raw.extIds(coll, set.has(coll) ? q(o) : o);
  store.extTagCounts = (coll, prefix, o = {}) => raw.extTagCounts(coll, prefix, set.has(coll) ? q(o) : o);
  store.extRaw = raw; // the migration reads rows as stored
  store.sealHealth = health;
  return store;
}
