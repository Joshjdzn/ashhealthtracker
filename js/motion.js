/* ──────────────────────────────────────────────────────────────────────────
   Motion. The page is redrawn as a whole on every change (views return HTML),
   so motion lives here, around each draw:

     beforeDraw(view, page)   remember what the numbers, meters, rings and the
                              water level were
     afterDraw(view, page)    then either
       · a new page — power on: panels rise into place in reading order,
         numbers count up, meters and rings sweep (the CSS in theme.css keys
         off [data-enter]); or
       · the same page — animate only what changed, from where it was:
         a number rolls from the old value, a meter or ring grows or shrinks
         from its old length, the water level rises.

   Plus: the rail's pill glides to the page you're on; a tick you just made
   pops (flash()); once a visit, a scan of light powers the panel on; and on
   a mouse, the glass under the cursor catches the light.

   Reduced motion: nothing travels — values land, pages fade in.

   Intensity (Personalize → Motion, per device, <html data-motion>):
     full    everything above
     subtle  changes still animate, quicker; no count-up on arrival, no
             stagger, no scan of light, no cursor light
     off     like reduced motion: values land
   Any element can opt in: data-count (a number that rolls), data-fill (a
   bar whose width grows from where it was), .oring .arc / data-ring (a ring
   that draws), data-level (a liquid level, --p 0–1, with a .liquid inside).
   ────────────────────────────────────────────────────────────────────────── */

export const motionLevel = () => document.documentElement.dataset.motion || "full";
const reduced = () => motionLevel() === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const subtle = () => motionLevel() === "subtle";
const fine = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
/** A duration, shorter when motion is subtle. */
const dur = (ms) => (subtle() ? Math.round(ms * 0.55) : ms);
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/** Set the intensity on this device: "full", "subtle" or "off". */
export function setMotion(level) {
  const v = ["subtle", "off"].includes(level) ? level : "full";
  if (v === "full") delete document.documentElement.dataset.motion; else document.documentElement.dataset.motion = v;
  try { localStorage.setItem("ash-motion", v); } catch { /* storage blocked: this visit only */ }
}

/** Numbers that count, meters that sweep, rings that draw, and the water glass. */
const COUNT = ".score .big, .stat .n, .cp-num b, .wg-v b, .gtop-n b, .gs-today b, .hstat-cells b, .rv-n b, .bigring .n, .gm-n b, .gc-prog b, .mring .center b, .complegend b, .tva .t, [data-count]";
const FILL = ".cp-fill, .gtop-bar > span, .gs-bar > span, .gbar > span, .gc-bar > span, .cons .cb > span, .wg-bar .fill, [data-fill]";
const RING = ".ring .arc:not(.over), .oring .arc, [data-ring]";
const LEVEL = ".vessel, [data-level]";
/** The panels a page is made of (outermost cards and stat tiles), in the order they rise. */
const panelsOf = (view) => [...view.querySelectorAll(".card, .stat, .calwrap")].filter((el) => !el.parentElement.closest(".card, .calwrap"));

let lastPage = null;
let before = null;
let enterTimer = 0;
let pending = null;
const running = new WeakMap();

/** A key for an element that stays the same between two draws of a page. */
function keyOf(el, sel, i) {
  const home = el.closest("[id]");
  return `${home ? home.id : "_"}|${sel}|${i}`;
}
function collect(view, sel, read) {
  const out = new Map();
  const counts = new Map();
  for (const el of view.querySelectorAll(sel)) {
    const home = el.closest("[id]")?.id || "_";
    const n = counts.get(home) || 0;
    counts.set(home, n + 1);
    out.set(keyOf(el, sel, n), { el, v: read(el) });
  }
  return out;
}

/* ── numbers ───────────────────────────────────────────────────────────── */

const NUM = /(−|-)?\d[\d,]*(\.\d+)?/;
/** The text node holding the number (the first direct child with a digit), if it holds just one. */
function numNode(el) {
  for (const n of el.childNodes) {
    if (n.nodeType !== 3 || !/\d/.test(n.nodeValue)) continue;
    const all = n.nodeValue.match(/\d[\d,]*(\.\d+)?/g) || [];
    return all.length === 1 ? n : null;
  }
  return null;
}
function readNum(el) {
  const n = numNode(el);
  if (!n) return null;
  const m = n.nodeValue.match(NUM);
  if (!m) return null;
  return { value: Number(m[0].replace(/,/g, "").replace("−", "-")), decimals: m[2] ? m[2].length - 1 : 0, commas: m[0].includes(",") };
}
function roll(el, from, to, ms, delay = 0) {
  const n = numNode(el);
  if (!n || from.value === to.value) return;
  const text = n.nodeValue; // the final text, put back exactly when the roll ends
  const m = text.match(NUM);
  const pre = text.slice(0, m.index), post = text.slice(m.index + m[0].length);
  const fmt = (v) => {
    const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: to.decimals, maximumFractionDigits: to.decimals, useGrouping: to.commas });
    return `${pre}${v < 0 ? "−" : ""}${s}${post}`;
  };
  const start = performance.now() + delay;
  cancelAnimationFrame(running.get(el) || 0);
  const step = (now) => {
    if (!n.isConnected) return;
    const t = Math.max(0, Math.min(1, (now - start) / ms));
    n.nodeValue = fmt(from.value + (to.value - from.value) * easeOut(t));
    if (t < 1) running.set(el, requestAnimationFrame(step)); else n.nodeValue = text;
  };
  n.nodeValue = fmt(from.value);
  running.set(el, requestAnimationFrame(step));
}

/* ── meters, rings, water ──────────────────────────────────────────────── */

// a fill is a width, or a height for a column (data-fill="up" grows from the bottom, "down" from the top)
const readWidth = (el) => { const w = parseFloat(el.dataset.fill === "up" || el.dataset.fill === "down" ? el.style.height : el.style.width); return Number.isFinite(w) ? w : null; };
const readOffset = (el) => Number(el.getAttribute("stroke-dashoffset"));
const readLevel = (el) => Number(el.style.getPropertyValue("--p")) || 0;

function morphFill(el, from, to) {
  if (from == null || to == null || from === to || to <= 0) return;
  const v = el.dataset.fill === "up" || el.dataset.fill === "down";
  const axis = v ? "scaleY" : "scaleX", origin = v ? (el.dataset.fill === "up" ? "center bottom" : "center top") : "left center";
  el.animate([{ transform: `${axis}(${Math.max(0, from / to)})`, transformOrigin: origin }, { transform: `${axis}(1)`, transformOrigin: origin }],
    { duration: dur(520), easing: EASE_OUT });
  if (to > from) changed(el);
}
function morphRing(el, from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || Math.abs(from - to) < 0.5) return;
  el.animate([{ strokeDashoffset: from }, { strokeDashoffset: to }], { duration: dur(650), easing: EASE_OUT });
}
function morphLevel(el, from, to) {
  const liquid = el.querySelector(".liquid");
  if (!liquid || from === to) return;
  liquid.animate([{ transform: `translateY(${(1 - from) * 100}%)` }, { transform: `translateY(${(1 - to) * 100}%)` }], { duration: dur(900), easing: EASE_OUT });
  // rising water makes a ripple at the surface (just the once)
  if (to > from && !subtle()) { el.classList.remove("ripple"); void el.offsetWidth; el.classList.add("ripple"); setTimeout(() => el.classList.remove("ripple"), 1100); }
}
/** The card that holds a value that just went up glows once, so the eye finds what changed. */
function changed(el) {
  if (subtle()) return;
  const card = el.closest(".w, .card");
  if (!card || card.classList.contains("changed")) return;
  card.classList.add("changed");
  setTimeout(() => card.classList.remove("changed"), 900);
}

/* ── the draw ──────────────────────────────────────────────────────────── */

export function beforeDraw(view, page) {
  if (page !== lastPage) { before = null; return; }
  // A redraw of the same page: nothing replays its entrance.
  delete view.dataset.enter;
  before = {
    count: collect(view, COUNT, readNum),
    fill: collect(view, FILL, readWidth),
    ring: collect(view, RING, readOffset),
    level: collect(view, LEVEL, readLevel),
  };
}

export function afterDraw(view, page) {
  const entering = page !== lastPage;
  lastPage = page;
  glideNav();
  if (entering) powerOn(view);
  else if (before && !reduced()) {
    for (const [k, { el, v }] of collect(view, COUNT, readNum)) { const o = before.count.get(k)?.v; if (o && v && o.value !== v.value) roll(el, o, v, dur(480)); }
    for (const [k, { el, v }] of collect(view, FILL, readWidth)) morphFill(el, before.fill.get(k)?.v, v);
    for (const [k, { el, v }] of collect(view, RING, readOffset)) { const o = before.ring.get(k)?.v; if (o != null) morphRing(el, o, v); }
    for (const [k, { el, v }] of collect(view, LEVEL, readLevel)) { const o = before.level.get(k)?.v; if (o != null) morphLevel(el, o, v); }
  }
  before = null;
  if (pending) {
    const el = view.querySelector(pending.sel);
    const target = el && (pending.closest ? el.closest(pending.closest) || el : el);
    if (target && !reduced()) { target.classList.add("just"); setTimeout(() => target.classList.remove("just"), 700); }
    pending = null;
  }
}

/** A page arriving: panels rise in reading order, numbers count up from zero, meters sweep (CSS). */
function powerOn(view) {
  clearTimeout(enterTimer);
  const panels = panelsOf(view);
  panels.forEach((p, i) => { p.classList.add("ppanel"); p.style.setProperty("--i", String(Math.min(i, 14))); });
  for (const wrap of view.querySelectorAll(".hbars, .gweeks")) [...wrap.children].forEach((b, j) => b.style.setProperty("--j", String(j)));
  view.dataset.enter = "1";
  if (!reduced() && !subtle()) {
    for (const { el, v } of collect(view, COUNT, readNum).values()) {
      if (v && v.value > 0) roll(el, { ...v, value: 0 }, v, 820, Number(el.closest(".ppanel")?.style.getPropertyValue("--i") || 0) * 45 + 140);
    }
    boot();
  }
  enterTimer = setTimeout(() => { delete view.dataset.enter; }, 14 * 45 + 1400);
}

/** Once a visit: the field lights up and a scan of light passes down the panel. */
function boot() {
  try { if (sessionStorage.getItem("ash-booted")) return; sessionStorage.setItem("ash-booted", "1"); } catch { return; }
  document.body.classList.add("booting");
  const scan = document.createElement("div");
  scan.className = "boot-scan";
  scan.setAttribute("aria-hidden", "true");
  document.body.appendChild(scan);
  setTimeout(() => { scan.remove(); document.body.classList.remove("booting"); }, 1500);
}

/** Make an element pop after the next draw (a tick that just landed). */
export function flash(sel, closest) { pending = { sel, closest }; }

/**
 * A genuine milestone (a goal completed, a personal record, a habit's week met): a ring of
 * light spreads from the element once. Never for routine taps, never when motion is off.
 */
export function celebrate(el) {
  if (!el || reduced()) return;
  const r = el.getBoundingClientRect();
  const burst = document.createElement("div");
  burst.className = "celebrate";
  burst.setAttribute("aria-hidden", "true");
  burst.style.left = `${r.left + r.width / 2}px`;
  burst.style.top = `${r.top + r.height / 2}px`;
  document.body.appendChild(burst);
  const to = subtle() ? 1.6 : 2.4;
  burst.animate([{ transform: "translate(-50%, -50%) scale(.4)", opacity: 0.9 }, { transform: `translate(-50%, -50%) scale(${to})`, opacity: 0 }],
    { duration: dur(900), easing: EASE_OUT }).onfinish = () => burst.remove();
}

/* ── the rail's gliding pill ───────────────────────────────────────────── */

let placed = false;
function glideNav() {
  const nav = document.querySelector("aside nav");
  const glow = nav?.querySelector(".navglow");
  if (!nav || !glow) return;
  const on = nav.querySelector("a.on");
  const stacked = getComputedStyle(nav).display !== "flex" && !matchMedia("(max-width: 860px)").matches; // on phones the rail is a sheet: no glide
  if (!on || !stacked) { nav.classList.remove("glides"); placed = false; return; }
  if (!placed || reduced()) glow.style.transition = "none";
  glow.style.transform = `translateY(${on.offsetTop}px)`;
  glow.style.height = `${on.offsetHeight}px`;
  nav.classList.add("glides");
  if (!placed) { void glow.offsetWidth; glow.style.transition = ""; placed = true; }
  else if (reduced()) { void glow.offsetWidth; glow.style.transition = ""; }
}
if (typeof addEventListener === "function") addEventListener("resize", () => { placed = false; glideNav(); }); // (also loaded by Node tests)

/* ── the glass catches the cursor (mouse only) ─────────────────────────── */

export function initPointerLight(view) {
  let hot = null, frame = 0, last = null;
  const apply = () => {
    frame = 0;
    if (!last) return;
    const card = last.target.closest?.(".card");
    if (card !== hot) { hot?.classList.remove("hot"); hot = card; card?.classList.add("hot"); }
    if (card) { const r = card.getBoundingClientRect(); card.style.setProperty("--mx", `${last.clientX - r.left}px`); card.style.setProperty("--my", `${last.clientY - r.top}px`); }
  };
  view.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || !fine() || reduced() || subtle()) return;
    last = e;
    if (!frame) frame = requestAnimationFrame(apply);
  }, { passive: true });
  view.addEventListener("pointerleave", () => { hot?.classList.remove("hot"); hot = null; last = null; });
}
