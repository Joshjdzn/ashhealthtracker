/* ──────────────────────────────────────────────────────────────────────────
   Skincare, hygiene & grooming: the routine, what each day needs, and how
   consistent you've been. Pure functions: no DOM, no storage, tested in Node.

   Where things live
     routine   meta "grooming": { v, start, items: [...] } (PUT /api/grooming).
               Until you change anything, DEFAULT_ROUTINE stands in.
     a day     manual.groom: { [itemId]: true | { skip, missed?, na? } | { times: ["13:10"] }
                             | { used: [productId…] } | { start: "22:40", end?: "07:05" } }
               manual.look:  notes for the appearance check-in (skin, under-eye, …)
     products  items of kind "product" (the same list storage as saved foods)

   Each day's checklist is worked out from the routine, so it starts empty
   every day by itself and nothing old is ever deleted.

   Sections belong to a group, each scored on its own: daily care (morning,
   shower, after shower, evening), overnight care (the night of that day: put
   in at bedtime, taken out the next morning, still that night's) and scheduled
   grooming & maintenance. The headline score, streaks and the calendar are
   daily care. An item's `was` keeps the sections it used to be in, so moving a
   step never changes how past days scored.

   An item's schedule (`sched`) is a list of { from, type, … }: an edit adds
   an entry from the day it's made, so past days keep the rules they had.
   Pausing or switching an item off adds an `off` period; removing one sets
   `removed` — its history stays. Schedule types:
     daily      every day
     days       chosen weekdays (0 = Sunday … 6 = Saturday)
     every      every min–max days: counts on the day you do it once `min`
                days have passed, and is due (a miss if not done) from `max`.
                `day` (a weekday) moves the due date to the nearest such day,
                so weekly grooming stays on Sundays. Before the first time you
                log it, it counts from the day it joined the routine (or set
                `lastDone`)
     cycle      a finite treatment: once a day until `treatments` are done,
                for each cycle you start (item.cycles)
     asNeeded   never counted; can log times (sunscreen reapplication)
   `unlock: 14` holds an item back until 14 days of consistent basic
   skincare (12 of 14 days with every basic step done) — or `startOn`.
   `when: [ids]` makes a step conditional: due only on days one of those steps
   is done (aftershave on shaving days, cleaning a tool after using it).
   `pick` turns a step's products into choices you tick each day (styling).
   `span` is started at bedtime and finished in the morning (a retainer).

   Scoring: only required items scheduled that day count. Optional, paused,
   switched-off, waiting, unscheduled and not-applicable items never lower a
   score. A step you skip on purpose ({ skip, missed: true }) counts as not
   done; one that didn't apply ({ skip, na: true }, and skips saved before
   that choice existed) is left out. A maintenance task counts once on the day
   it falls due and once on the day you do it, not every day it's overdue.
   A day with nothing checked or skipped is "not logged" and left out of
   percentages (missing is never zero, as everywhere on this site); today
   only counts what's already done (or skipped on purpose).
   ────────────────────────────────────────────────────────────────────────── */
import { weekStartOf } from "./week.js";

/* ── dates (kept local so sources.js can import this file without a cycle) ── */
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const parse = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (k, n) => { const d = parse(k); d.setDate(d.getDate() + n); return keyOf(d); };
const between = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const weekday = (k) => parse(k).getDay();
const isKey = (v) => typeof v === "string" && KEY_RE.test(v);

/* ── structure ─────────────────────────────────────────────────────────── */

export const SECTIONS = [
  { id: "am", label: "Morning — before showering", short: "Morning", group: "daily" },
  { id: "shower", label: "During shower", short: "Shower", group: "daily" },
  { id: "post", label: "Morning — after showering", short: "After shower", group: "daily" },
  { id: "pm", label: "Evening — before bed", short: "Evening", group: "daily" },
  { id: "night", label: "Overnight care", short: "Overnight", group: "night" },
  { id: "maint", label: "Scheduled grooming & maintenance", short: "Maintenance", group: "maint" },
];
export const SECTION_IDS = SECTIONS.map((s) => s.id);
export const GROUPS = [
  { id: "daily", label: "Daily care" },
  { id: "maint", label: "Scheduled maintenance" },
  { id: "night", label: "Overnight care" },
];
export const GROUP_IDS = GROUPS.map((g) => g.id);
export const DAILY_SECTIONS = SECTIONS.filter((s) => s.group === "daily").map((s) => s.id);
export const groupOf = (section) => SECTIONS.find((s) => s.id === section)?.group || "daily";

export const CATEGORIES = [
  { id: "face", label: "Facial skincare" },
  { id: "dental", label: "Dental care" },
  { id: "ortho", label: "Orthodontic care" },
  { id: "hair", label: "Hair care" },
  { id: "style", label: "Hair styling" },
  { id: "shave", label: "Facial shaving" },
  { id: "groom", label: "Body grooming" },
  { id: "body", label: "Body care" },
  { id: "scent", label: "Deodorant & fragrance" },
  { id: "lip", label: "Lip care" },
];
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);

/** A product's status: in use, used now and then, paused for now, or owned as a backup. Archived is separate (used up). */
export const PRODUCT_STATUS = [
  { id: "active", label: "Active" },
  { id: "optional", label: "Optional" },
  { id: "paused", label: "Paused" },
  { id: "backup", label: "Backup" },
];
export const PRODUCT_STATUS_IDS = PRODUCT_STATUS.map((x) => x.id);
/** Products you can pick from in a step's daily choices (not paused, backup or used up). */
export const pickable = (p) => !!p && !p.archived && (!p.status || p.status === "active" || p.status === "optional");

export const SCHED_TYPES = ["daily", "days", "every", "cycle", "asNeeded"];
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Retinol-style unlock: this many of the last UNLOCK_WINDOW days with every basic step done. */
export const UNLOCK_WINDOW = 14;
export const UNLOCK_NEED = 12;
/** For an unlock over `n` days, how many complete basic days it needs (12 of 14, scaled). */
export const unlockNeed = (n) => Math.max(1, Math.round((UNLOCK_NEED / UNLOCK_WINDOW) * n));

/**
 * Where an unlock stands before day `k`: complete basic-skincare days in the
 * window, how many it needs, and whether it's already unlocked.
 */
export function unlockProgress(walk, item, k) {
  if (!item.unlock || item.startOn) return null;
  const keys = Object.keys(walk.basic).filter((x) => x < k).sort().slice(-item.unlock);
  return { have: keys.filter((x) => walk.basic[x]).length, need: unlockNeed(item.unlock), window: item.unlock, unlockedOn: walk.unlockedOn[item.id] || null };
}

/* ── your routine, as you described it ─────────────────────────────────── */

const it = (id, section, name, detail, products, sched, extra = {}) => ({ id, section, name, detail, products, sched: [{ from: "", ...sched }], ...extra });
const DAILY = { type: "daily" };
const SUNDAY = 0;

/** The current routine's version. A saved routine from an earlier version is brought up to it once (upgradeRoutine). */
export const ROUTINE_V = 2;

export const DEFAULT_ITEMS = [
  it("floss_am", "am", "Waterpik Aquarius", "Water flossing", ["p_waterpik"], DAILY),
  it("mouthwash", "am", "GuruNanda mouthwash", "Rinse", ["p_mouthwash"], DAILY),
  it("brush_am", "am", "Electric toothbrush + toothpaste", "Fairywill + Crest 3D White Advanced · 2 minutes", ["p_toothbrush", "p_toothpaste"], DAILY),
  it("tongue", "am", "Body Axel tongue cleaner", "Tongue cleaning", ["p_tongue"], DAILY),

  it("shampoo", "shower", "Aussie shampoo", "Scheduled days", ["p_shampoo"], { type: "days", days: [3, 6] }),
  it("conditioner", "shower", "Aussie conditioner", "Scheduled days", ["p_conditioner"], { type: "days", days: [1, 3, 5, 6] }),
  it("scrubber", "shower", "BASED scalp scrubber", "Gently, while shampooing", ["p_scrubber"], { type: "days", days: [3, 6] }),
  it("bodywash", "shower", "Coconut body wash", "", ["p_bodywash"], DAILY),
  it("washcloth", "shower", "Gentle exfoliating washcloth", "With body wash · not on freshly shaved or irritated skin", ["p_washcloth", "p_bodywash"], { type: "days", days: [1, 4] }, { avoidAfter: "shave" }),
  it("cleanser_am", "shower", "BASED Daily Facial Cleanser", "", ["p_cleanser"], DAILY, { basic: true }),
  it("shave", "shower", "Harry's razor + foaming shave gel", "Every 1–3 days — adjust to your growth", ["p_razor", "p_shavegel"], { type: "every", min: 1, max: 3 }),

  it("aftershave", "post", "Harry's aftershave balm", "On shaving days", ["p_aftershave"], DAILY, { when: ["shave"] }),
  it("undereye", "post", "BASED Under Eye Elixir", "", ["p_undereye"], DAILY),
  it("moist_am", "post", "BASED Daily Facial Moisturizer", "", ["p_moisturizer"], DAILY, { basic: true }),
  it("spf", "post", "La Roche-Posay Anthelios SPF 60", "Sunscreen", ["p_spf"], DAILY, { basic: true }),
  it("spf_re", "post", "Sunscreen reapplication", "About every 2 hours outdoors, and after heavy sweating or swimming — follow the label", ["p_spf"], { type: "asNeeded", everyHours: 2 }),
  it("lip_spf", "post", "Aquaphor Lip Repair SPF 30", "", ["p_lipspf"], DAILY),
  it("aveeno", "post", "Aveeno body moisturizer", "", ["p_aveeno"], DAILY),
  it("deodorant", "post", "TONE Coco Vanilla deodorant", "Apply to dry armpits", ["p_deodorant"], DAILY),
  it("styling", "post", "Hair styling & treatment", "Optional — pick what you used", ["p_clay", "p_pomade", "p_powder", "p_seasalt", "p_hairelixir"], { ...DAILY, optional: true }, { pick: true }),
  it("mist", "post", "TONE Coconut body mist", "Optional", ["p_mist"], { ...DAILY, optional: true }),

  it("floss_pm", "pm", "Waterpik Aquarius", "Second use of the day", ["p_waterpik"], { ...DAILY, optional: true }),
  it("brush_pm", "pm", "Electric toothbrush + toothpaste", "Fairywill + Crest 3D White Advanced · 2 minutes", ["p_toothbrush", "p_toothpaste"], DAILY),
  it("whitestrips", "pm", "Crest 3D Whitestrips Professional Effects", "30 minutes, once a day — check your box's instructions", ["p_whitestrips"], { type: "cycle", treatments: 20 }),
  it("cleanser_pm", "pm", "BASED Daily Facial Cleanser", "", ["p_cleanser"], DAILY, { basic: true }),
  it("retinol", "pm", "CeraVe Resurfacing Retinol Serum", "Mon & Thu once it starts · pause it if your skin is irritated", ["p_retinol"], { type: "days", days: [1, 4] }, { unlock: UNLOCK_WINDOW }),
  it("moist_pm", "pm", "BASED Daily Facial Moisturizer", "", ["p_moisturizer"], DAILY, { basic: true }),
  it("lip_pm", "pm", "Vaseline or plain Aquaphor", "Lip moisturizer", ["p_lipbalm"], DAILY),
  it("chin", "pm", "Chin tucks", "Posture · 2 sets of 10, 5-second holds", [], { ...DAILY, optional: true }),

  it("retainer", "night", "Invisalign retainer", "Nightly, as your orthodontist prescribed", ["p_retainer"], DAILY, { span: true }),
  it("retainer_clean", "night", "Clean the retainer", "Before putting it in or after taking it out", ["p_retainer"], DAILY),

  it("trim_pits", "maint", "Armpit hair trim", "Electric body groomer", ["p_groomer"], { type: "every", min: 7, max: 7, day: SUNDAY }),
  it("trim_pubic", "maint", "Pubic hair trim", "Electric body groomer with a protective guard", ["p_groomer"], { type: "every", min: 14, max: 14, day: SUNDAY }),
  it("trim_chest", "maint", "Chest and stomach trim", "Optional · cosmetic", ["p_groomer"], { type: "every", min: 14, max: 14, day: SUNDAY, optional: true }),
  it("nails_hand", "maint", "Fingernail trim", "Nail clippers", ["p_clippers"], { type: "every", min: 7, max: 7, day: SUNDAY }),
  it("nails_toe", "maint", "Toenail trim", "Nail clippers", ["p_clippers"], { type: "every", min: 14, max: 14, day: SUNDAY }),
  it("brows", "maint", "Eyebrow maintenance", "Every 14 days", [], { type: "every", min: 14, max: 14, day: SUNDAY }),
  it("nose_ear", "maint", "Nose and ear hair check", "Trim as needed", [], { type: "every", min: 14, max: 14, day: SUNDAY }),
  it("clean_groomer", "maint", "Clean the body groomer", "After each use", ["p_groomer"], DAILY, { when: ["trim_pits", "trim_pubic", "trim_chest"] }),
  it("clean_scrubber", "maint", "Clean the scalp scrubber", "After each use", ["p_scrubber"], DAILY, { when: ["scrubber"] }),
  it("wash_cloth", "maint", "Wash the exfoliating washcloth", "After each use — let it dry fully", ["p_washcloth"], DAILY, { when: ["washcloth"] }),
  it("blade", "maint", "Inspect the razor blade", "Replace it when it tugs, dulls or rusts — tap Replaced on the razor in Products", ["p_razor"], { type: "asNeeded" }),
];

export const DEFAULT_ROUTINE = { v: ROUTINE_V, start: "", items: DEFAULT_ITEMS };

/** The routine as it was before version 2: where a saved routine from then (or the stand-in defaults) started. */
export const LEGACY_ITEMS = [
  it("floss_am", "am", "Waterpik Aquarius", "Water flossing", ["p_waterpik"], DAILY),
  it("mouthwash", "am", "GuruNanda mouthwash", "Rinse", ["p_mouthwash"], DAILY),
  it("brush_am", "am", "Electric toothbrush + toothpaste", "Fairywill + Crest 3D White Advanced · 2 minutes", ["p_toothbrush", "p_toothpaste"], DAILY),
  it("tongue", "am", "Body Axel tongue cleaner", "Tongue cleaning", ["p_tongue"], DAILY),
  it("shampoo", "shower", "Aussie shampoo", "Scheduled days", ["p_shampoo"], { type: "days", days: [3, 6] }),
  it("conditioner", "shower", "Aussie conditioner", "Scheduled days", ["p_conditioner"], { type: "days", days: [1, 3, 5, 6] }),
  it("bodywash", "shower", "Coconut body wash", "", ["p_bodywash"], DAILY),
  it("cleanser_am", "shower", "BASED Daily Facial Cleanser", "", ["p_cleanser"], DAILY, { basic: true }),
  it("shave", "shower", "Harry's razor + foaming shave gel", "As needed — during or right after the shower", ["p_razor", "p_shavegel"], { type: "every", min: 1, max: 3 }),
  it("aveeno", "post", "Aveeno body moisturizer", "", ["p_aveeno"], DAILY),
  it("undereye", "post", "BASED Under Eye Elixir", "", ["p_undereye"], DAILY),
  it("moist_am", "post", "BASED Daily Facial Moisturizer", "", ["p_moisturizer"], DAILY, { basic: true }),
  it("spf", "post", "La Roche-Posay Anthelios SPF 60", "Sunscreen", ["p_spf"], DAILY, { basic: true }),
  it("spf_re", "post", "Sunscreen reapplication", "Every 2 hours during prolonged time outdoors, as applicable", ["p_spf"], { type: "asNeeded", everyHours: 2 }),
  it("lip_spf", "post", "Aquaphor Lip Repair SPF 30", "", ["p_lipspf"], DAILY),
  it("styling", "post", "Hair styling products", "", ["p_styling"], { ...DAILY, optional: true }),
  it("brows", "post", "Eyebrow maintenance", "Every 14 days", [], { type: "every", min: 14, max: 14 }),
  it("floss_pm", "pm", "Waterpik Aquarius", "Second use of the day", ["p_waterpik"], { ...DAILY, optional: true }),
  it("brush_pm", "pm", "Electric toothbrush + toothpaste", "Fairywill + Crest 3D White Advanced · 2 minutes", ["p_toothbrush", "p_toothpaste"], DAILY),
  it("whitestrips", "pm", "Crest 3D Whitestrips Professional Effects", "30 minutes, once a day — check your box's instructions", ["p_whitestrips"], { type: "cycle", treatments: 20 }),
  it("cleanser_pm", "pm", "BASED Daily Facial Cleanser", "", ["p_cleanser"], DAILY, { basic: true }),
  it("retinol", "pm", "CeraVe Resurfacing Retinol Serum", "Scheduled days · twice a week to start", ["p_retinol"], { type: "days", days: [1, 4] }, { unlock: UNLOCK_WINDOW }),
  it("moist_pm", "pm", "BASED Daily Facial Moisturizer", "", ["p_moisturizer"], DAILY, { basic: true }),
  it("lip_pm", "pm", "Vaseline or plain Aquaphor", "Lip moisturizer", ["p_lipbalm"], DAILY),
  it("chin", "pm", "Chin tucks", "Posture · 2 sets of 10, 5-second holds", [], { ...DAILY, optional: true }),
];

const pr = (id, category, name, brand, extra = {}) => ({ id, category, name, brand, ...extra });
/** Your products, as you listed them. Prices and dates are yours to fill in. */
export const DEFAULT_PRODUCTS = [
  pr("p_cleanser", "face", "BASED Daily Facial Cleanser", "BASED", { purpose: "Daily face wash", directions: "In the morning shower and again before bed." }),
  pr("p_moisturizer", "face", "BASED Daily Facial Moisturizer", "BASED", { purpose: "Daily moisturizer", directions: "After the under-eye elixir in the morning; after retinol on retinol nights." }),
  pr("p_undereye", "face", "BASED Under Eye Elixir", "BASED", { purpose: "Under-eye care", directions: "A small amount after showering." }),
  pr("p_revival", "face", "Skin Revival Spray", "BASED", { status: "paused", purpose: "Optional face spray", notes: "Inactive pending ingredient review." }),
  pr("p_retinol", "face", "Resurfacing Retinol Serum", "CeraVe", { purpose: "Resurfacing, introduced gradually", directions: "Evenings on its scheduled days once it starts. Pause it if your skin is irritated." }),
  pr("p_spf", "face", "Anthelios SPF 60 sunscreen", "La Roche-Posay", { purpose: "Daily sun protection", directions: "Last skincare step in the morning. Reapply about every 2 hours outdoors and after heavy sweating or swimming — follow the label." }),
  pr("p_toothbrush", "dental", "Electric toothbrush", "Fairywill", { replaceEvery: 90, replaceWhat: "brush head", purpose: "Brushing", directions: "2 minutes, morning and night." }),
  pr("p_toothpaste", "dental", "3D White Advanced toothpaste", "Crest", { purpose: "Fluoride toothpaste", directions: "With the electric toothbrush." }),
  pr("p_waterpik", "dental", "Aquarius water flosser", "Waterpik", { replaceEvery: 90, replaceWhat: "jet tip", purpose: "Water flossing", directions: "Morning before brushing; optional second use at night." }),
  pr("p_mouthwash", "dental", "Mouthwash", "GuruNanda", { purpose: "Rinse", directions: "In the morning, before brushing." }),
  pr("p_tongue", "dental", "Tongue cleaner", "Body Axel", { purpose: "Tongue cleaning", directions: "In the morning." }),
  pr("p_whitestrips", "dental", "3D Whitestrips Professional Effects", "Crest", { purpose: "Teeth whitening, in treatment cycles", directions: "Follow your box's instructions." }),
  pr("p_retainer", "ortho", "Retainer", "Invisalign", { purpose: "Worn overnight", directions: "Nightly, as your orthodontist prescribed. Clean it before putting it in or after taking it out." }),
  pr("p_shampoo", "hair", "Shampoo", "Aussie", { purpose: "Primary shampoo", directions: "Wednesday and Saturday." }),
  pr("p_conditioner", "hair", "Conditioner", "Aussie", { purpose: "Primary conditioner", directions: "Monday, Wednesday, Friday and Saturday." }),
  pr("p_basedcond", "hair", "Conditioner", "BASED", { status: "backup", purpose: "Backup conditioner — Aussie stays primary", directions: "Not scheduled. Use it instead of Aussie, never as well." }),
  pr("p_scrubber", "hair", "Scalp Scrubber", "BASED", { purpose: "Scalp exfoliation while shampooing", directions: "Gently, on shampoo days. Clean it after each use." }),
  pr("p_hairelixir", "hair", "Hair Elixir", "BASED", { status: "optional", purpose: "Softness, shine and frizz", directions: "Use sparingly." }),
  pr("p_clay", "style", "Clay", "BASED", { status: "optional", purpose: "Matte finish, structured texture" }),
  pr("p_pomade", "style", "Pomade", "BASED", { status: "optional", purpose: "Smoother, more polished styling" }),
  pr("p_powder", "style", "Texture Powder", "BASED", { status: "optional", purpose: "Volume and lift" }),
  pr("p_seasalt", "style", "Sea Salt Spray", "BASED", { status: "optional", purpose: "Loose texture and definition", directions: "Go easy if your hair starts to feel dry." }),
  pr("p_razor", "shave", "Razor", "Harry's", { replaceWhat: "blade", purpose: "Facial shaving", directions: "Every 1–3 days. Replace the blade when it tugs, dulls or rusts." }),
  pr("p_shavegel", "shave", "Foaming shave gel", "Harry's", { purpose: "Shave gel", directions: "With the razor." }),
  pr("p_aftershave", "shave", "Aftershave Balm", "Harry's", { purpose: "Soothes skin after shaving", directions: "Only on shaving days." }),
  pr("p_groomer", "groom", "Electric body groomer", "", { purpose: "Body hair maintenance", directions: "Use the protective guard for sensitive areas. Clean it after each use." }),
  pr("p_clippers", "groom", "Nail clippers", "", { purpose: "Nail trimming", directions: "Fingernails weekly, toenails every two weeks." }),
  pr("p_bodywash", "body", "Coconut body wash", "", { purpose: "Daily body wash", directions: "Daily in the shower." }),
  pr("p_aveeno", "body", "Body moisturizer", "Aveeno", { purpose: "Body moisturizer", directions: "After showering." }),
  pr("p_washcloth", "body", "Gentle exfoliating washcloth", "", { purpose: "Body exfoliation", directions: "Monday and Thursday with body wash — not on freshly shaved or irritated skin. Wash it after each use and let it dry fully." }),
  pr("p_deodorant", "scent", "Coco Vanilla Aluminum-Free Deodorant", "TONE", { purpose: "Deodorant", directions: "Apply to dry armpits after showering." }),
  pr("p_mist", "scent", "Coconut Body Mist", "TONE", { status: "optional", purpose: "Fragrance" }),
  pr("p_lipspf", "lip", "Lip Repair SPF 30", "Aquaphor", { purpose: "Lip sun protection", directions: "In the morning." }),
  pr("p_lipbalm", "lip", "Lip moisturizer (Vaseline or plain Aquaphor)", "", { purpose: "Lip moisturizer", directions: "Before bed." }),
];

/** What each styling choice is for, shown in the day's picker. */
export const PICK_HINTS = {
  p_clay: "Matte, textured styling",
  p_pomade: "Polished, controlled styling",
  p_powder: "Volume and lift",
  p_seasalt: "Relaxed texture — go easy if your hair gets dry",
  p_hairelixir: "Softness, shine and frizz — use sparingly",
};

/** The products of the first version (the ones a site was seeded with before version 2). */
const LEGACY_PRODUCT_IDS = new Set(["p_cleanser", "p_undereye", "p_moisturizer", "p_spf", "p_retinol", "p_waterpik", "p_mouthwash", "p_toothbrush", "p_toothpaste",
  "p_tongue", "p_whitestrips", "p_shampoo", "p_conditioner", "p_styling", "p_razor", "p_shavegel", "p_bodywash", "p_aveeno", "p_lipspf", "p_lipbalm"]);

/* ── cleaning ──────────────────────────────────────────────────────────── */

const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function cleanSched(raw) {
  if (!raw || typeof raw !== "object" || !SCHED_TYPES.includes(raw.type)) return null;
  const out = { from: isKey(raw.from) ? raw.from : "", type: raw.type };
  if (raw.optional === true) out.optional = true;
  if (raw.type === "days") {
    const days = [...new Set((Array.isArray(raw.days) ? raw.days : []).map((d) => int(d, 0, 6)).filter((d) => d != null))].sort();
    if (!days.length) return null;
    out.days = days;
  }
  if (raw.type === "every") {
    const min = int(raw.min, 1, 365), max = int(raw.max, 1, 365);
    if (min == null) return null;
    out.min = min; out.max = Math.max(min, max ?? min);
    const day = raw.day === "" || raw.day == null ? null : int(raw.day, 0, 6);
    if (day != null) out.day = day;
  }
  if (raw.type === "cycle") out.treatments = int(raw.treatments, 1, 365) ?? 20;
  if (raw.type === "asNeeded") { const h = int(raw.everyHours, 1, 24); if (h) out.everyHours = h; }
  return out;
}

const cleanPeriods = (list, n = 50) => (Array.isArray(list) ? list : [])
  .filter((p) => p && isKey(p.from)).slice(0, n)
  .map((p) => ({ from: p.from, to: isKey(p.to) && p.to >= p.from ? p.to : "" }));

/** One routine item, checked. Null when it has no usable id, section, name or schedule. */
export function cleanItem(raw) {
  if (!raw || typeof raw !== "object" || !ID_RE.test(raw.id || "") || !SECTION_IDS.includes(raw.section)) return null;
  const name = str(raw.name, 80);
  const sched = (Array.isArray(raw.sched) ? raw.sched : []).slice(0, 60).map(cleanSched).filter(Boolean)
    .sort((a, b) => a.from.localeCompare(b.from));
  if (!name || !sched.length) return null;
  const out = { id: raw.id, section: raw.section, name, detail: str(raw.detail, 160), products: [], sched };
  out.products = [...new Set((Array.isArray(raw.products) ? raw.products : []).filter((p) => typeof p === "string" && ID_RE.test(p)))].slice(0, 6);
  if (raw.basic === true) out.basic = true;
  const off = cleanPeriods(raw.off);
  if (off.length) out.off = off;
  const ids = (v, n) => [...new Set((Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((x) => typeof x === "string" && ID_RE.test(x) && x !== raw.id))].slice(0, n);
  const when = ids(raw.when, 8);
  if (when.length) out.when = when;
  const avoid = ids(raw.avoidAfter, 1)[0];
  if (avoid) out.avoidAfter = avoid;
  if (raw.pick === true) out.pick = true;
  if (raw.span === true) out.span = true;
  // The sections it used to be in: before `to`, it was in `section` (so moving a step never rescores past days).
  const was = (Array.isArray(raw.was) ? raw.was : []).filter((w) => w && isKey(w.to) && SECTION_IDS.includes(w.section)).slice(0, 20)
    .map((w) => ({ to: w.to, section: w.section })).sort((a, b) => a.to.localeCompare(b.to));
  if (was.length) out.was = was;
  for (const k of ["added", "removed", "startOn", "lastDone"]) if (isKey(raw[k])) out[k] = raw[k];
  const unlock = int(raw.unlock, 1, 90);
  if (unlock) out.unlock = unlock;
  const cycles = (Array.isArray(raw.cycles) ? raw.cycles : []).filter((c) => c && isKey(c.start)).slice(0, 50)
    .map((c) => ({ start: c.start, stop: isKey(c.stop) && c.stop >= c.start ? c.stop : "" })).sort((a, b) => a.start.localeCompare(b.start));
  if (cycles.length) out.cycles = cycles;
  return out;
}

/** The saved routine, checked. Anything unusable falls back to the defaults. */
export function cleanRoutine(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return null;
  const seen = new Set();
  const items = raw.items.slice(0, 120).map(cleanItem).filter((x) => x && !seen.has(x.id) && seen.add(x.id));
  const v = int(raw.v, 1, ROUTINE_V) ?? 1;
  return { v, start: isKey(raw.start) ? raw.start : "", items };
}

/** One day's checklist entries, checked: done, skipped (with an optional reason) or times applied. */
export function cleanGroomDay(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [id, v] of Object.entries(raw).slice(0, 150)) {
    if (!ID_RE.test(id)) continue;
    if (v === true) out[id] = true;
    else if (!v || typeof v !== "object" || Array.isArray(v)) continue;
    else if (typeof v.skip === "string") {
      // skipped on purpose (counts as not done) or didn't apply (left out); older skips carry neither and are left out
      const e = { skip: str(v.skip, 120) };
      if (v.missed === true) e.missed = true;
      else if (v.na === true) e.na = true;
      out[id] = e;
    } else if (Array.isArray(v.times)) {
      const times = [...new Set(v.times.filter((t) => typeof t === "string" && TIME_RE.test(t)))].sort().slice(0, 24);
      if (times.length) out[id] = { times };
    } else if (Array.isArray(v.used)) {
      const used = [...new Set(v.used.filter((x) => typeof x === "string" && ID_RE.test(x)))].slice(0, 12);
      if (used.length) out[id] = { used };
    } else if (TIME_RE.test(v.start || "") || TIME_RE.test(v.end || "")) {
      const e = {};
      if (TIME_RE.test(v.start || "")) e.start = v.start;
      if (TIME_RE.test(v.end || "")) e.end = v.end;
      out[id] = e;
    }
  }
  return Object.keys(out).length ? out : null;
}

export const LOOK_FIELDS = [
  ["skin", "Skin texture"],
  ["underEye", "Under-eye darkness"],
  ["hair", "Hair growth"],
  ["shaving", "Shaving irritation"],
  ["notes", "General observations"],
];
/** The appearance check-in notes for a day. */
export function cleanLook(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const [k] of LOOK_FIELDS) { const v = str(raw[k], 600); if (v) out[k] = v; }
  return Object.keys(out).length ? out : null;
}

/** A product in your inventory. */
export function cleanProduct(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = str(raw.name, 100);
  if (!name) return null;
  const id = ID_RE.test(raw.id || "") ? raw.id : `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const out = { id, name, brand: str(raw.brand, 60), category: CATEGORY_IDS.includes(raw.category) ? raw.category : "face" };
  if (isKey(raw.purchased)) out.purchased = raw.purchased;
  const price = Number(raw.price);
  if (raw.price !== "" && raw.price != null && Number.isFinite(price) && price >= 0 && price < 100000) out.price = Math.round(price * 100) / 100;
  const usage = str(raw.usage, 80);
  if (usage) out.usage = usage;
  const every = int(raw.replaceEvery, 1, 3650);
  if (every) out.replaceEvery = every;
  const what = str(raw.replaceWhat, 40);
  if (what) out.replaceWhat = what;
  if (isKey(raw.replacedOn)) out.replacedOn = raw.replacedOn;
  if (isKey(raw.replaceOn)) out.replaceOn = raw.replaceOn;
  const notes = str(raw.notes, 400);
  if (notes) out.notes = notes;
  const purpose = str(raw.purpose, 120);
  if (purpose) out.purpose = purpose;
  const directions = str(raw.directions, 400);
  if (directions) out.directions = directions;
  if (PRODUCT_STATUS_IDS.includes(raw.status) && raw.status !== "active") out.status = raw.status;
  if (raw.low === true) out.low = true;
  if (raw.archived === true) out.archived = true;
  // The starting list is marked, so an otherwise empty site still counts as empty (backup recovery);
  // saving a product from the page drops the mark — from then on it's yours.
  if (raw.example === true) out.example = true;
  out.createdAt = typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString();
  return out;
}

/* ── one item on one day ───────────────────────────────────────────────── */

/** The schedule an item had on day `k` (the latest entry from on or before it). */
export function schedAt(item, k) {
  let s = item.sched[0];
  for (const e of item.sched) if (!e.from || e.from <= k) s = e;
  return s;
}
export const currentSched = (item) => item.sched[item.sched.length - 1];
/** The section an item was in on day `k` (its `was` history, else where it is now). */
export function sectionAt(item, k) {
  for (const w of item.was || []) if (k < w.to) return w.section;
  return item.section;
}
/** The weekday `wd` nearest to day `k` (up to three days either way). */
function nearestDay(k, wd) {
  const diff = (wd - weekday(k) + 7) % 7;
  return addDays(k, diff <= 3 ? diff : diff - 7);
}

const offOn = (item, k) => (item.off || []).some((p) => p.from <= k && (!p.to || k <= p.to));
const existsOn = (item, k) => (!item.added || item.added <= k) && (!item.removed || k < item.removed);

export const entryState = (e) => {
  const o = e && typeof e === "object" ? e : null;
  const skipped = !!o && typeof o.skip === "string";
  const used = o && Array.isArray(o.used) ? o.used : [];
  return {
    done: e === true || (!!o && !skipped && ((Array.isArray(o.times) && o.times.length > 0) || used.length > 0 || !!o.start || !!o.end)),
    skipped,
    missed: skipped && o.missed === true, // skipped on purpose: counts as not done
    na: skipped && o.na === true, // didn't apply: left out
    reason: skipped ? o.skip : "",
    times: o && Array.isArray(o.times) ? o.times : [],
    used,
    start: (o && o.start) || "",
    end: (o && o.end) || "",
  };
};

export const isLogged = (groom) => !!groom && Object.keys(groom).length > 0;

/**
 * Walk the routine day by day from its start to `to`, so "every few days",
 * treatment cycles and unlocks know what came before. Each day:
 *   rows      one per item that exists that day:
 *             state  "required" · "optional" · "available" (in its window / as needed) ·
 *                    "unscheduled" · "off" (paused or switched off) · "waiting" (not unlocked yet)
 *             counted  whether it's in the day's score (required, not skipped — or done in its window)
 *   required / done / skipped, sections { id: { required, done } }, logged, complete
 */
export function walkRoutine(routine, days, to, { firstKey } = {}) {
  const items = routine.items;
  const byId = new Map(items.map((x) => [x.id, x]));
  const firstLogged = firstKey ?? Object.keys(days).filter((k) => isLogged(days[k]?.groom)).sort()[0];
  const start = [routine.start, firstLogged, to].filter(isKey).sort()[0];
  const last = {}; // item id → last day done
  const cycleDone = {}; // item id → { [cycle start]: { done, finishedOn } }
  const unlockedOn = {};
  const basicFlags = []; // rolling: was basic skincare complete each day
  const basicByDay = {};
  const out = {};
  for (let k = start; k <= to; k = addDays(k, 1)) {
    const groom = days[k]?.groom || {};
    const logged = isLogged(groom);
    const rows = [];
    for (const item of items) {
      if (!existsOn(item, k)) continue;
      const s = schedAt(item, k);
      const e = entryState(groom[item.id]);
      const section = sectionAt(item, k);
      const group = groupOf(section);
      const row = { id: item.id, section, group, ...e, state: "unscheduled", counted: false, info: {} };
      let base = "unscheduled";
      if (s.type === "daily") base = "due";
      else if (s.type === "days") base = s.days.includes(weekday(k)) ? "due" : "unscheduled";
      else if (s.type === "asNeeded") { base = "asNeeded"; row.info.everyHours = s.everyHours || null; }
      else if (s.type === "every") {
        // Never logged: counted from the day it joined the routine (or the routine's first day),
        // as if done then — so it isn't overdue on day one. "Last done" in the editor sets it exactly.
        const lastDone = last[item.id] || item.lastDone || (item.added && item.added > start ? item.added : start);
        let due = addDays(lastDone, s.max);
        if (s.day != null) { due = nearestDay(due, s.day); if (due <= lastDone) due = addDays(due, 7); }
        const open = [addDays(lastDone, s.min), due].sort()[0];
        row.info = { last: last[item.id] || item.lastDone || null, next: open, dueOn: due, overdue: Math.max(0, between(due, k)) };
        base = k >= due ? "due" : k >= open ? "window" : "unscheduled";
      } else if (s.type === "cycle") {
        const cyc = [...(item.cycles || [])].filter((c) => c.start <= k).at(-1);
        if (cyc) {
          const st = ((cycleDone[item.id] ||= {})[cyc.start] ||= { done: 0, finishedOn: null });
          const stopped = cyc.stop && k >= cyc.stop;
          row.info = { cycle: cyc.start, n: st.done + 1, of: s.treatments, doneSoFar: st.done };
          base = !stopped && st.done < s.treatments ? "due" : "unscheduled";
        }
      }
      // Conditional (aftershave on shaving days, cleaning a tool after using it): only when one of its steps is done that day.
      if (item.when && (base === "due" || base === "window") && !item.when.some((id) => entryState(groom[id]).done)) {
        base = "unscheduled";
        row.info.when = item.when;
      }
      // Waiting to unlock (retinol): a start date of your own, or enough consistent basic skincare.
      let waiting = false;
      if (base === "due" || base === "window") {
        if (item.startOn) waiting = k < item.startOn;
        else if (item.unlock && !unlockedOn[item.id]) {
          const u = unlockNeed(item.unlock);
          const have = basicFlags.slice(-item.unlock).filter(Boolean).length;
          if (have >= u && basicFlags.length >= item.unlock) unlockedOn[item.id] = k;
          else { waiting = true; Object.assign(row.info, { have, need: u, window: item.unlock }); }
        }
      }
      if (offOn(item, k)) row.state = "off";
      else if (waiting) row.state = "waiting";
      else if (base === "due") row.state = s.optional ? "optional" : "required";
      else if (base === "window" || base === "asNeeded") row.state = "available";
      // Skipped on purpose stays in (as not done); didn't apply — and skips from before that choice — are left out.
      const leftOut = e.skipped && !e.missed;
      row.counted = (row.state === "required" && !leftOut) || (base === "window" && row.state === "available" && e.done && !s.optional);
      // Maintenance counts once when it falls due (and again when you do it late), not every day it's overdue.
      if (group === "maint" && s.type === "every" && row.state === "required" && !e.done && !e.missed && row.info.overdue > 0) row.counted = false;
      rows.push(row);
    }
    // What's done today feeds the next day's "every few days" and cycles.
    for (const r of rows) {
      if (!r.done) continue;
      last[r.id] = k;
      if (r.info.cycle && r.state !== "unscheduled") {
        const st = cycleDone[r.id][r.info.cycle];
        st.done += 1;
        if (st.done >= schedAt(byId.get(r.id), k).treatments) st.finishedOn = k;
      }
    }
    const counted = rows.filter((r) => r.counted);
    const sections = Object.fromEntries(SECTION_IDS.map((id) => [id, { required: 0, done: 0 }]));
    const groups = Object.fromEntries(GROUP_IDS.map((id) => [id, { required: 0, done: 0 }]));
    for (const r of counted) {
      sections[r.section].required += 1; groups[r.group].required += 1;
      if (r.done) { sections[r.section].done += 1; groups[r.group].done += 1; }
    }
    const daily = groups.daily;
    const basicRows = rows.filter((r) => r.state === "required" && byId.get(r.id).basic);
    const basic = logged && basicRows.length > 0 && basicRows.every((r) => r.done);
    basicFlags.push(basic);
    basicByDay[k] = basic;
    out[k] = {
      key: k, rows, logged, required: daily.required, done: daily.done,
      skipped: rows.filter((r) => r.skipped && r.state === "required" && r.group === "daily").length,
      sections, groups, complete: logged && daily.required > 0 && daily.done === daily.required,
    };
  }
  return { start, days: out, last, cycles: cycleDone, unlockedOn, basic: basicByDay };
}

/* ── scores ────────────────────────────────────────────────────────────── */

/**
 * Done ÷ required over a..b, logged days only. Today adds only what's
 * already done (it can help the score, never drag it down mid-day).
 */
export function adherence(walk, a, b, today, group = "daily") {
  const sections = Object.fromEntries(SECTION_IDS.map((id) => [id, { required: 0, done: 0 }]));
  const items = {};
  let required = 0, done = 0, logged = 0;
  for (let k = a; k <= b && k <= today; k = addDays(k, 1)) {
    const d = walk.days[k];
    if (!d || !d.logged) continue;
    logged += 1;
    for (const r of d.rows) {
      if ((r.group || "daily") !== group) continue;
      if (!r.counted || (k === today && !r.done && !r.missed)) continue;
      required += 1; sections[r.section].required += 1; (items[r.id] ||= { required: 0, done: 0 }).required += 1;
      if (r.done) { done += 1; sections[r.section].done += 1; items[r.id].done += 1; }
    }
  }
  const pct = (x) => (x.required ? x.done / x.required : null);
  for (const s of Object.values(sections)) s.pct = pct(s);
  for (const s of Object.values(items)) s.pct = pct(s);
  return { required, done, pct: required ? done / required : null, logged, sections, items };
}

/**
 * Current and longest run of complete days. A day you logged but didn't
 * finish ends a run; a day with nothing logged pauses it — up to two in a
 * row, a third ends it (the same rule as the goal streaks). A logged day
 * with nothing required (everything skipped) neither adds nor breaks.
 * Today only ever adds.
 */
export function streaks(walk, today) {
  const keys = Object.keys(walk.days).filter((k) => k <= today).sort();
  const GAP = 2;
  let best = 0, run = 0, gap = 0;
  const step = (k) => {
    const d = walk.days[k];
    if (d.complete) return "hit";
    if (k === today) return "skip";
    if (!d.logged) return "gap";
    return d.required > 0 ? "miss" : "skip";
  };
  for (const k of keys) {
    const s = step(k);
    if (s === "hit") { run += 1; gap = 0; } else if (s === "miss") { run = 0; gap = 0; } else if (s === "gap") { gap += 1; if (gap > GAP) run = 0; }
    best = Math.max(best, run);
  }
  let current = 0; gap = 0;
  for (let i = keys.length - 1; i >= 0; i--) {
    const s = step(keys[i]);
    if (s === "hit") { current += 1; gap = 0; } else if (s === "miss") break; else if (s === "gap") { gap += 1; if (gap > GAP) break; }
  }
  return { current, best: Math.max(best, current) };
}

/** This week (from your chosen first day), this calendar month, and today — daily care; and each group over 30 days. */
export function summary(walk, today) {
  const month = `${today.slice(0, 8)}01`;
  const day = walk.days[today];
  const from30 = addDays(today, -29);
  return {
    today: day ? { required: day.required, done: day.done, pct: day.required ? day.done / day.required : null, sections: day.sections, groups: day.groups } : null,
    week: adherence(walk, weekStartOf(today), today, today),
    month: adherence(walk, month, today, today),
    last30: adherence(walk, from30, today, today),
    groups: Object.fromEntries(GROUP_IDS.map((g) => [g, adherence(walk, from30, today, today, g)])),
    streak: streaks(walk, today),
  };
}

/* ── editing helpers (the page calls these, then saves the routine) ────── */

/** The routine with one item's schedule changed from `today` on (past days keep theirs). */
export function withSched(item, sched, today) {
  const entry = { ...sched, from: today };
  const prev = item.sched.filter((e) => !e.from || e.from < today);
  // A first edit on an item that had one undated entry keeps that as its history.
  return { ...item, sched: [...prev, entry] };
}

/** Pause from today until `until` (inclusive), or switch off with no end. */
export function pauseItem(item, today, until = "") {
  return { ...item, off: [...closeOff(item, today), { from: today, to: until && until >= today ? until : "" }] };
}
/** Back on from today. */
export function resumeItem(item, today) {
  const { off: _, ...rest } = item;
  const off = closeOff(item, today);
  return off.length ? { ...rest, off } : rest;
}
/** Periods before today, any still running ended yesterday; ones that start today or later dropped. */
const closeOff = (item, today) => (item.off || []).filter((p) => p.from < today)
  .map((p) => (!p.to || p.to >= today ? { ...p, to: addDays(today, -1) } : p));
export const isOffNow = (item, today) => offOn(item, today);
export const offUntil = (item, today) => (item.off || []).find((p) => p.from <= today && (!p.to || today <= p.to))?.to ?? null;

/** Remove an item from today. One added today (no history yet) goes completely. */
export function removeItem(routine, id, today) {
  return {
    ...routine,
    items: routine.items.flatMap((x) => (x.id !== id ? [x] : x.added === today ? [] : [{ ...x, removed: today }])),
  };
}

/** Move an item up or down among the visible items of its section. */
export function moveItem(routine, id, dir, today) {
  const items = [...routine.items];
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return routine;
  const sec = items[i].section;
  const visible = items.map((x, j) => [x, j]).filter(([x]) => x.section === sec && existsOn(x, today));
  const pos = visible.findIndex(([, j]) => j === i);
  const other = visible[pos + dir];
  if (!other) return routine;
  [items[i], items[other[1]]] = [items[other[1]], items[i]];
  return { ...routine, items };
}

export const newItemId = (name) => `${String(name || "item").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "item"}_${Date.now().toString(36).slice(-5)}`;

/* ── words ─────────────────────────────────────────────────────────────── */

export function schedText(s) {
  if (!s) return "";
  switch (s.type) {
    case "daily": return "Every day";
    case "days": return s.days.length === 7 ? "Every day" : s.days.map((d) => WEEKDAY_SHORT[d]).join(", ");
    case "every": return `${s.min === s.max ? `Every ${s.max} day${s.max === 1 ? "" : "s"}` : `Every ${s.min}–${s.max} days`}${s.day != null ? ` on ${WEEKDAY_LONG[s.day]}s` : ""}`;
    case "cycle": return `Treatment cycle · ${s.treatments} days`;
    case "asNeeded": return s.everyHours ? `As needed · every ${s.everyHours}h when it applies` : "As needed";
    default: return "";
  }
}

/* ── products ──────────────────────────────────────────────────────────── */

/** When a product (or its brush head, tip, blade…) is next due to be replaced. */
export function replacement(p, today) {
  const due = p.replaceOn || (p.replaceEvery && (p.replacedOn || p.purchased) ? addDays(p.replacedOn || p.purchased, p.replaceEvery) : null);
  if (!due) return null;
  const left = between(today, due);
  return { due, left, state: left <= 0 ? "due" : left <= 14 ? "soon" : "ok" };
}

/** How often a product is used, from the routine steps that use it. */
export function usageOf(product, routine, today) {
  if (product.usage) return product.usage;
  const using = routine.items.filter((x) => x.products.includes(product.id) && existsOn(x, today));
  if (!using.length) return "";
  const plain = (x) => currentSched(x).type === "daily" && !currentSched(x).optional && !x.when && !x.pick && !x.span;
  const daily = using.filter(plain).length;
  const parts = [daily ? (daily === 1 ? "Once a day" : `${daily}× a day`) : ""];
  for (const x of using) {
    const s = currentSched(x);
    if (plain(x)) continue;
    parts.push(x.pick ? "When you pick it" : x.span ? "Overnight" : x.when ? (groupOf(x.section) === "maint" ? "After each use" : "When it applies")
      : s.type === "daily" ? "Optional, daily" : s.type === "asNeeded" ? "as needed" : schedText(s));
  }
  return parts.filter((t, i, a) => t && a.indexOf(t) === i).join(" · ");
}

/** Routine steps that use a product, by name. */
export const stepsUsing = (product, routine, today) => routine.items.filter((x) => x.products.includes(product.id) && existsOn(x, today));

export const itemExists = existsOn;

/** Whether a day's entry for a step means this product was used (a picker counts only what you picked). */
export function usedProduct(item, entry, pid) {
  if (!item.products.includes(pid)) return false;
  const e = entryState(entry);
  if (item.pick) return e.used.includes(pid);
  return e.done;
}

/** The last day a product was used, from your checklists (worked out, never stored). */
export function lastUsed(product, routine, days, today) {
  const steps = routine.items.filter((x) => x.products.includes(product.id));
  if (!steps.length) return null;
  const keys = Object.keys(days).filter((k) => k <= today && days[k]?.groom).sort().reverse();
  for (const k of keys) if (steps.some((x) => usedProduct(x, days[k].groom[x.id], product.id))) return k;
  return null;
}

/* ── bringing a saved routine and product list up to date ─────────────────
   Run once by the server (server/groomupgrade.mjs) when a routine or product
   list from an earlier version is found. It only adds and adjusts: nothing is
   deleted, past days keep their rules (new steps join from today, a moved step
   remembers where it was, a changed schedule applies from today), your own
   edits win where the update would change something you'd already changed,
   and a step or product you'd already added yourself is used instead of a
   second copy. */

const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sameList = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
const schedKey = (s) => JSON.stringify({ ...s, from: "" });

/** Steps of your own that are the same thing as a new step (so it isn't added twice). */
const STEP_ALIASES = {
  washcloth: (n) => /wash ?cloth/.test(n) && !/^(wash|launder|clean)\b/.test(n),
  scrubber: (n) => /scalp scrub/.test(n) && !/clean|wash/.test(n),
  aftershave: (n) => /after ?shave/.test(n),
  deodorant: (n) => /deodorant/.test(n),
  mist: (n) => /\bmist\b/.test(n) && !/revival/.test(n),
  retainer: (n) => /retainer|invisalign/.test(n) && !/clean|brush|soak|wash/.test(n),
  retainer_clean: (n) => /retainer|invisalign/.test(n) && /clean|brush|soak|wash/.test(n),
  trim_pits: (n) => /armpit|underarm/.test(n) && !/deodorant/.test(n),
  trim_pubic: (n) => /pubic/.test(n),
  trim_chest: (n) => /chest|stomach/.test(n) && /trim|hair|groom|shave/.test(n),
  nails_hand: (n) => /nail/.test(n) && !/toe/.test(n) && !/clipper/.test(n),
  nails_toe: (n) => /toe ?nail/.test(n),
  nose_ear: (n) => /\bnose\b|ear hair/.test(n),
  clean_groomer: (n) => /groomer|trimmer/.test(n) && /clean/.test(n),
  clean_scrubber: (n) => /scrub/.test(n) && /clean/.test(n),
  wash_cloth: (n) => /cloth/.test(n) && /^(wash|launder|clean)\b/.test(n),
  blade: (n) => /\bblade\b/.test(n),
};
/** Products of your own that are the same as a new one. */
const PRODUCT_ALIASES = {
  p_revival: (n) => /revival/.test(n),
  p_retainer: (n) => /retainer|invisalign/.test(n),
  p_basedcond: (n) => /\bbased\b/.test(n) && /conditioner/.test(n),
  p_scrubber: (n) => /scalp scrub/.test(n),
  p_hairelixir: (n) => /\bhair\b/.test(n) && /elixir|oil|serum/.test(n),
  p_clay: (n) => /\bclay\b/.test(n),
  p_pomade: (n) => /pomade/.test(n),
  p_powder: (n) => /powder/.test(n),
  p_seasalt: (n) => /sea ?salt/.test(n),
  p_aftershave: (n) => /after ?shave/.test(n),
  p_groomer: (n) => /groomer|body trimmer/.test(n),
  p_clippers: (n) => /clipper/.test(n),
  p_washcloth: (n) => /wash ?cloth/.test(n),
  p_deodorant: (n) => /deodorant/.test(n),
  p_mist: (n) => /\bmist\b/.test(n) && !/revival/.test(n),
};
const DEFAULT_PRODUCT_IDS = new Set(DEFAULT_PRODUCTS.map((p) => p.id));
const LEGACY_BY_ID = new Map(LEGACY_ITEMS.map((x) => [x.id, x]));
const DEFAULT_IDS = new Set([...DEFAULT_ITEMS.map((x) => x.id), ...LEGACY_ITEMS.map((x) => x.id)]);

/**
 * The product list brought up to date: new products added (marked as starting ones), blanks in existing ones filled
 * (purpose, directions, status — never over your own words), the old catch-all "Hair styling products" retired if you
 * never edited it. A first-version product you deleted isn't brought back. Returns { put: [changed or new products],
 * map: { defaultId: yourId } } — `map` points a new product at one of yours when you'd already added it.
 */
export function upgradeProducts(products) {
  const list = products || [];
  const have = new Map(list.map((p) => [p.id, p]));
  const claimed = new Set(list.filter((p) => DEFAULT_PRODUCT_IDS.has(p.id) || LEGACY_PRODUCT_IDS.has(p.id)).map((p) => p.id));
  const map = {}, put = [];
  for (const spec of DEFAULT_PRODUCTS) {
    let cur = have.get(spec.id);
    if (!cur && !LEGACY_PRODUCT_IDS.has(spec.id)) {
      cur = list.find((p) => !claimed.has(p.id) && PRODUCT_ALIASES[spec.id]?.(norm(`${p.brand} ${p.name}`)));
    }
    if (cur) {
      claimed.add(cur.id);
      map[spec.id] = cur.id;
      const next = { ...cur };
      for (const f of ["purpose", "directions", "status"]) if (!next[f] && spec[f]) next[f] = spec[f];
      if (JSON.stringify(next) !== JSON.stringify(cur)) put.push(next);
    } else {
      map[spec.id] = spec.id;
      if (!LEGACY_PRODUCT_IDS.has(spec.id)) put.push({ ...spec, example: true }); // new in this version (a deleted one stays deleted)
    }
  }
  const old = have.get("p_styling");
  if (old && old.example && !old.archived) put.push({ ...old, archived: true });
  return { put, map };
}

/**
 * A saved routine brought up to version 2 as of `today`. `pmap` (from upgradeProducts) points steps at your products.
 * New steps join from today; a step the update moves remembers its old section; a schedule, name, details or products
 * change only where you still had the first version's (your own edits are kept); a step you'd removed that the new
 * routine lists comes back from today as a fresh step (its history stays with the old one); pauses stay as they are.
 */
export function upgradeRoutine(saved, today, pmap = {}) {
  if (!saved || (saved.v || 1) >= ROUTINE_V) return saved;
  const P = (ids) => [...new Set(ids.map((id) => pmap[id] || id))];
  const original = saved.items;
  const items = original.map((x) => ({ ...x }));
  const byId = new Map(items.map((x) => [x.id, x]));
  const claimed = new Set();
  const idMap = {}; // default id → the step that plays it
  const fromSpec = new Set(); // steps whose when/avoidAfter point at default ids
  const freshId = (id) => { let n = 2, x = `${id}_${n}`; while (byId.has(x)) x = `${id}_${++n}`; return x; };
  for (const spec of DEFAULT_ITEMS) {
    const v1 = LEGACY_BY_ID.get(spec.id);
    let cur = byId.get(spec.id);
    if (cur && cur.removed) cur = null;
    if (!cur && !v1) {
      cur = items.find((x) => !x.removed && !claimed.has(x.id) && !DEFAULT_IDS.has(x.id) && STEP_ALIASES[spec.id]?.(norm(x.name))) || null;
    }
    const specSched = spec.sched[0];
    if (cur) {
      claimed.add(cur.id);
      idMap[spec.id] = cur.id;
      let next = cur;
      const moveTo = v1 ? (v1.section !== spec.section && cur.section === v1.section ? spec.section : null) : (cur.section !== spec.section ? spec.section : null);
      if (moveTo) next = { ...next, was: [...(next.was || []), { to: today, section: next.section }], section: moveTo };
      if (v1) {
        if (spec.name !== v1.name && next.name === v1.name) next = { ...next, name: spec.name };
        if (spec.detail !== v1.detail && next.detail === v1.detail) next = { ...next, detail: spec.detail };
        if (!sameList(spec.products, v1.products) && sameList(next.products, v1.products)) next = { ...next, products: P(spec.products) };
        if (schedKey(specSched) !== schedKey(v1.sched[0]) && schedKey(currentSched(next)) === schedKey(v1.sched[0])) next = withSched(next, specSched, today);
      } else {
        next = { ...next, products: [...new Set([...next.products, ...P(spec.products)])].slice(0, 6) };
      }
      for (const f of ["pick", "span"]) if (spec[f] && !next[f]) next = { ...next, [f]: true };
      for (const f of ["when", "avoidAfter"]) if (spec[f] && !next[f]) { next = { ...next, [f]: spec[f] }; fromSpec.add(next.id); }
      byId.set(next.id, next);
      items[items.findIndex((x) => x.id === cur.id)] = next;
    } else {
      const id = byId.has(spec.id) ? freshId(spec.id) : spec.id;
      const made = { ...spec, id, products: P(spec.products), added: today, sched: [{ ...specSched, from: "" }] };
      idMap[spec.id] = id;
      if (spec.when || spec.avoidAfter) fromSpec.add(id);
      items.push(made);
      byId.set(id, made);
    }
  }
  // Conditions written for the default steps point at the steps that play them here.
  for (const id of fromSpec) {
    const x = byId.get(id);
    const next = { ...x };
    if (x.when) next.when = x.when.map((w) => idMap[w] || w);
    if (x.avoidAfter) next.avoidAfter = idMap[x.avoidAfter] || x.avoidAfter;
    items[items.findIndex((y) => y.id === id)] = next;
    byId.set(id, next);
  }
  // Order: a section you never reordered takes the new order; one you did keeps yours, with new steps slotted in.
  const specIds = DEFAULT_ITEMS.map((x) => idMap[x.id]);
  const specPos = new Map(specIds.map((id, i) => [id, i]));
  const origPos = new Map(original.map((x, i) => [x.id, i]));
  const ordered = [];
  for (const sec of SECTION_IDS) {
    const live = items.filter((x) => x.section === sec && !x.removed);
    const legacyHere = original.filter((x) => x.section === sec && !x.removed && LEGACY_BY_ID.has(x.id)).map((x) => x.id);
    const untouched = sameList(legacyHere, LEGACY_ITEMS.filter((x) => legacyHere.includes(x.id)).map((x) => x.id));
    let list;
    if (untouched) {
      list = live.filter((x) => specPos.has(x.id)).sort((a, b) => specPos.get(a.id) - specPos.get(b.id));
      // your own steps follow the step they followed before
      for (const x of live.filter((y) => !specPos.has(y.id)).sort((a, b) => origPos.get(a.id) - origPos.get(b.id))) {
        const before = original.slice(0, origPos.get(x.id)).reverse().find((y) => list.some((z) => z.id === y.id));
        list.splice(before ? list.findIndex((z) => z.id === before.id) + 1 : 0, 0, x);
      }
    } else {
      list = live.filter((x) => origPos.has(x.id) && original[origPos.get(x.id)].section === sec).sort((a, b) => origPos.get(a.id) - origPos.get(b.id));
      for (const x of live.filter((y) => !list.includes(y)).sort((a, b) => (specPos.get(a.id) ?? 999) - (specPos.get(b.id) ?? 999))) {
        const prev = specIds.slice(0, specPos.get(x.id) ?? 0).reverse().find((id) => list.some((z) => z.id === id));
        list.splice(prev ? list.findIndex((z) => z.id === prev) + 1 : 0, 0, x);
      }
    }
    ordered.push(...list);
  }
  ordered.push(...items.filter((x) => x.removed || !SECTION_IDS.includes(x.section)));
  return { ...saved, v: ROUTINE_V, items: ordered };
}

/** The routine a site used before it saved one of its own: the first version, started on its first logged day. */
export const legacyRoutine = (start = "") => ({ v: 1, start, items: LEGACY_ITEMS.map((x) => ({ ...x })) });
