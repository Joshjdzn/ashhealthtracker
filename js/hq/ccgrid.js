/* ──────────────────────────────────────────────────────────────────────────
   The command center's grid in the browser (overview.js draws it):

   pack    each card takes the height it needs. CSS grid with 4px rows and a
           row span per card (measured after each draw, kept up to date by a
           ResizeObserver), so a short card no longer stretches to the tallest
           one in its row. Widths, order and the saved layouts are unchanged.
   clamp   on phones, long lists show their first few items and "Show N more".
   flip    when the layout changes (move, resize, add, remove, customizing on
           or off), cards glide from where they were instead of jumping.
   drag    the card lifts and follows the pointer, the others make room as it
           passes, a dashed slot shows where it will land, and the page scrolls
           near the top and bottom edges.

   Motion follows Personalize → Motion and the device's reduce-motion setting:
   with either off, everything lands at once. Nothing here runs in Node.
   ────────────────────────────────────────────────────────────────────────── */
import { motionLevel, flash } from "../motion.js";

const ROW = 4; // px: the grid's row unit while packed
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const EASE_MOVE = "cubic-bezier(0.65, 0, 0.35, 1)"; // things moving on screen
const still = () => motionLevel() === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const ms = (full) => (motionLevel() === "subtle" ? Math.round(full * 0.6) : full);
const cellsOf = (grid) => [...grid.children].filter((c) => c.classList.contains("cc-cell"));

/* ── pack ──────────────────────────────────────────────────────────────── */

let observer = null;
export function pack(grid) { packAll(grid ? [grid] : []); }
/** Pack several grids (the Overview's department sections), watched by one observer. */
export function packAll(grids) {
  observer?.disconnect();
  observer = null;
  const watch = [];
  for (const grid of grids) {
    const cells = cellsOf(grid);
    const cols = getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length;
    if (cols < 2 || !cells.length) { grid.classList.remove("packed"); for (const c of cells) c.style.gridRowEnd = ""; continue; }
    grid.classList.add("packed");
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 16;
    const span = (c) => `span ${Math.max(1, Math.ceil((c.offsetHeight + gap) / ROW))}`;
    const spans = cells.map(span); // read everything, then write: one layout pass
    cells.forEach((c, i) => { c.style.gridRowEnd = spans[i]; });
    for (const c of cells) watch.push([c, span]);
  }
  if (watch.length && typeof ResizeObserver === "function") {
    const spanOf = new Map(watch);
    observer = new ResizeObserver((entries) => { for (const e of entries) { const s = spanOf.get(e.target)?.(e.target); if (s && e.target.style.gridRowEnd !== s) e.target.style.gridRowEnd = s; } });
    for (const [c] of watch) observer.observe(c);
  }
}

/* ── clamp (phones) ────────────────────────────────────────────────────── */

/** widget → [the repeated item, how many show while folded] */
const CLAMP = {
  brief: [".bf-s", 2], agenda: [".ag-list > li", 3], attention: [".att-list > li, .ac-mini > li", 3], habits: [".hbw-list > li", 4],
  goals: [".gw-list > li", 2], bills: [".bl-list > li", 2], inbox: [".ib-list > li", 2], capture: [".cap-list > li", 2],
};
export function clamp(grid, open) {
  for (const c of cellsOf(grid)) {
    const rule = CLAMP[c.dataset.w];
    if (!rule) continue;
    const items = [...c.querySelectorAll(rule[0])];
    const extra = items.length - rule[1];
    if (extra <= 0) continue;
    const isOpen = open.has(c.dataset.w);
    if (!isOpen) items.slice(rule[1]).forEach((el) => el.classList.add("cc-hid"));
    const body = c.querySelector(".w-b") || c.querySelector(".card") || c;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "w-more";
    b.dataset.act = "cc-open";
    b.dataset.w = c.dataset.w;
    b.setAttribute("aria-expanded", String(isOpen));
    b.textContent = isOpen ? "Show less" : `Show ${extra} more`;
    body.appendChild(b);
  }
}

/* ── flip ──────────────────────────────────────────────────────────────── */

let snap = null;
/** Remember where every card is, just before a change redraws the grid. `over` replaces one card's box (a dropped card). */
export function snapshot(grid, over = null) {
  if (!grid) return;
  snap = new Map(cellsOf(grid).map((c) => [c.dataset.w, c.getBoundingClientRect()]));
  if (over) snap.set(over.id, over.rect);
}
/** After the redraw: each card glides from where it was; a new one settles in; a card that grew opens out. */
export function play(grid) {
  const before = snap;
  snap = null;
  if (!before || still()) return;
  for (const c of cellsOf(grid)) {
    const a = before.get(c.dataset.w), b = c.getBoundingClientRect();
    if (!a) { c.animate([{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }], { duration: ms(260), easing: EASE_OUT }); continue; }
    const dx = a.left - b.left, dy = a.top - b.top;
    const gw = b.width - a.width, gh = b.height - a.height;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && gw < 2 && gh < 2) continue;
    const from = { transform: `translate(${dx}px, ${dy}px)` }, to = { transform: "none" };
    if (gw > 1 || gh > 1) { from.clipPath = `inset(0 ${Math.max(0, gw)}px ${Math.max(0, gh)}px 0 round 18px)`; to.clipPath = "inset(0 0 0 0 round 18px)"; }
    c.animate([from, to], { duration: ms(340), easing: EASE_MOVE });
  }
}
/** A card on its way out (removed): it fades and settles back before the grid closes the gap. */
export function leave(cell) {
  if (!cell || still()) return Promise.resolve();
  return cell.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.96)" }], { duration: ms(170), easing: EASE_OUT, fill: "forwards" }).finished.catch(() => {});
}

/* ── drag ──────────────────────────────────────────────────────────────── */

/**
 * Drag by the handle. onDrop(ids in their new order, the dropped card's box) saves the order;
 * nothing is saved when the card ends where it started.
 */
export function drag(grid, onDrop) {
  grid.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest(".cc-grip");
    if (!grip || e.button > 0) return;
    const cell = grip.closest(".cc-cell");
    const startOrder = cellsOf(grid).map((c) => c.dataset.w).join();
    const r0 = cell.getBoundingClientRect();
    const off = { x: e.clientX - r0.left, y: e.clientY - r0.top };
    let px = e.clientX, py = e.clientY, raf = 0, busyUntil = 0;
    e.preventDefault();
    // the slot it will land in
    const slot = document.createElement("div");
    slot.className = "cc-slot";
    slot.setAttribute("aria-hidden", "true");
    grid.appendChild(slot);
    cell.classList.add("dragging");
    grid.classList.add("sorting");
    const place = () => {
      cell.style.transform = "";
      const home = cell.getBoundingClientRect(), g = grid.getBoundingClientRect();
      Object.assign(slot.style, { left: `${home.left - g.left}px`, top: `${home.top - g.top}px`, width: `${home.width}px`, height: `${home.height}px` });
      cell.style.transform = `translate(${px - off.x - home.left}px, ${py - off.y - home.top}px) scale(1.015)`;
    };
    place();
    const reorder = () => {
      if (performance.now() < busyUntil) return;
      const others = cellsOf(grid).filter((c) => c !== cell);
      const over = others.find((c) => { const r = c.getBoundingClientRect(); return px >= r.left && px <= r.right && py >= r.top && py <= r.bottom; });
      if (!over) return;
      const order = cellsOf(grid);
      const before = new Map(others.map((c) => [c, c.getBoundingClientRect()]));
      if (order.indexOf(over) > order.indexOf(cell)) over.after(cell); else over.before(cell);
      busyUntil = performance.now() + ms(260) + 40; // let the others settle before the next swap
      if (still()) return;
      for (const [c, a] of before) {
        const b = c.getBoundingClientRect();
        const dx = a.left - b.left, dy = a.top - b.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: ms(260), easing: EASE_MOVE });
      }
    };
    // near the top or bottom of the window, the page scrolls with you
    const edge = () => {
      const zone = 72, sp = py < zone ? -(zone - py) / 3 : py > innerHeight - zone ? (py - (innerHeight - zone)) / 3 : 0;
      if (sp) { scrollBy(0, sp); place(); }
      raf = requestAnimationFrame(edge);
    };
    raf = requestAnimationFrame(edge);
    const move = (ev) => { px = ev.clientX; py = ev.clientY; reorder(); place(); };
    const up = () => {
      cancelAnimationFrame(raf);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      const dropped = cell.getBoundingClientRect();
      slot.remove();
      cell.style.transform = "";
      cell.classList.remove("dragging");
      grid.classList.remove("sorting");
      const ids = cellsOf(grid).map((c) => c.dataset.w);
      if (ids.join() === startOrder) {
        // back where it started: settle into place
        const home = cell.getBoundingClientRect();
        if (!still()) cell.animate([{ transform: `translate(${dropped.left - home.left}px, ${dropped.top - home.top}px)` }, { transform: "none" }], { duration: ms(220), easing: EASE_OUT });
        return;
      }
      onDrop(ids, { id: cell.dataset.w, rect: dropped });
    };
    // on the window: moving the card in the page releases the handle's pointer capture
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  });
}

/* ── confirm ───────────────────────────────────────────────────────────── */

/**
 * A quick action in a widget (add water, log food, start focus…) redraws the page; the button you
 * pressed confirms once in the new draw, so the eye lands on what just happened.
 */
export function confirmTaps(grid) {
  grid.addEventListener("click", (e) => {
    const b = e.target.closest(".w-act, .w button[data-act], .w a.cap-chip");
    const card = b?.closest(".w[id]");
    if (!b || !card || b.dataset.act === "cc-open") return;
    const attrs = Object.entries(b.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}="${CSS.escape(v)}"]`).join("");
    if (attrs) flash(`#${card.id} ${b.tagName.toLowerCase()}${attrs}`);
  }, true);
}
