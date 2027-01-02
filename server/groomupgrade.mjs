/* ──────────────────────────────────────────────────────────────────────────
   Grooming, version 2: bring a saved routine and product list up to date,
   once. The rules are in js/grooming.js (upgradeRoutine, upgradeProducts):
   nothing is deleted, past days keep their rules, your own edits win, and a
   step or product you'd already added yourself is used rather than copied.

   Runs at start-up (a step in server/migrations.mjs, so the deployment gate
   rehearses it on a copy first) and after an import or a restore, which can
   bring back a routine from before. Markers: the routine's `v`, and meta
   `productsSeeded` = 2 once the product list is current (it travels with
   backups, so restoring an older backup upgrades that data again).
   ────────────────────────────────────────────────────────────────────────── */
import { cleanRoutine, cleanProduct, upgradeRoutine, upgradeProducts, legacyRoutine, ROUTINE_V, isLogged, DEFAULT_ROUTINE } from "../js/grooming.js";
import { ownerDay } from "./notify.mjs";

export const PRODUCTS_V = 2;

/** The first day with a grooming checklist, or null. Reads days only when it has to. */
async function firstGroomDay(store) {
  const { days } = await store.getAll();
  return Object.keys(days).filter((k) => isLogged(days[k]?.manual?.groom)).sort()[0] || null;
}

/**
 * Upgrade what needs it. Returns { routine: bool, products: n } — what changed (counts only, for logs).
 * A fresh site (no products yet, nothing seeded) is left alone: it's seeded with the current list on first load.
 */
export async function upgradeGrooming(store, { today = null, log = null } = {}) {
  const seeded = await store.getMeta("productsSeeded");
  const products = await store.listItems("product");
  const productsDue = seeded !== PRODUCTS_V && (!!seeded || products.length > 0);
  const saved = await store.getMeta("grooming");
  let routine = saved ? cleanRoutine(saved) : null;
  // With no saved routine the current defaults stand in; only days already logged need the first version kept.
  const first = !routine ? await firstGroomDay(store) : null;
  const routineDue = routine ? routine.v < ROUTINE_V : !!first;
  if (!productsDue && !routineDue) return { routine: false, products: 0 };
  today ||= (await ownerDay(store)).key;
  let map = {};
  let changed = 0;
  if (productsDue) {
    const up = upgradeProducts(products);
    map = up.map;
    for (const p of up.put) {
      const clean = cleanProduct(p);
      if (clean) { await store.putItem("product", clean.id, clean); changed += 1; }
    }
    await store.setMeta("productsSeeded", PRODUCTS_V);
  } else {
    map = upgradeProducts(products).map; // point new steps at products you'd added yourself
  }
  if (routineDue) {
    if (!routine) routine = cleanRoutine(legacyRoutine(first));
    await store.setMeta("grooming", cleanRoutine(upgradeRoutine(routine, today, map)));
  } else if (!routine && Object.entries(map).some(([a, b]) => a !== b)) {
    // Nothing logged and no routine of your own, but some new steps' products are ones you'd added yourself:
    // save the defaults pointing at yours, so no step names a product that isn't there.
    const items = DEFAULT_ROUTINE.items.map((x) => ({ ...x, products: [...new Set(x.products.map((id) => map[id] || id))] }));
    await store.setMeta("grooming", cleanRoutine({ ...DEFAULT_ROUTINE, items }));
  }
  if (log && (routineDue || changed)) log(`[grooming] Routine ${routineDue ? "brought up to version 2" : "already current"}; ${changed} product${changed === 1 ? "" : "s"} added or filled in.`);
  return { routine: routineDue, products: changed };
}
