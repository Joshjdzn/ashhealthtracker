/* ──────────────────────────────────────────────────────────────────────────
   The instrument-panel pieces shared across pages:

     headIcon(name)        the small lit tile that sits before a card's label
     decorateHeads(view)   gives every card title its tile, picked from what
                           the card is about (run after each draw)
     dots(frac, n)         a row of n dots, lit up to a fraction
     pillBars(rows)        a week as short vertical pills, today brightest
     logStatus(ctx)        what's been logged today, for the Log button

   Pure markup: no state, no data writes.
   ────────────────────────────────────────────────────────────────────────── */
import { esc } from "./charts.js";
import { icon as hqIcon, hasIcon } from "./hq/icons.js";

/** 20×20 line icons, drawn with currentColor (stroke styles come from CSS). */
const ICONS = {
  water: '<path d="M5.5 3.5h9l-1.2 12.1a1.6 1.6 0 0 1-1.6 1.4H8.3a1.6 1.6 0 0 1-1.6-1.4z"/><path d="M6.3 9.2c1.2-.7 2.4-.7 3.7 0s2.5.7 3.7 0"/>',
  steps: '<path d="M6.2 3.2c1.6 0 2.4 1.6 2.4 3.6S7.8 10.6 6.4 10.6 4 9.2 4 7.1s.6-3.9 2.2-3.9zM13.8 7.6c1.6 0 2.2 1.8 2.2 3.9s-1 3.8-2.4 3.8-2.2-1.6-2.2-3.8.8-3.9 2.4-3.9z"/><path d="M4.6 12.6c.6 1.5 2.6 1.5 3.2 0M12.2 17c.6 1.2 2.4 1.2 3 0"/>',
  sleep: '<path d="M13.5 3.5a6.8 6.8 0 1 0 3 9.8 5.4 5.4 0 0 1-3-9.8z"/>',
  book: '<path d="M10 5.6C8.4 4.4 6.2 4 3.5 4.2v10.6c2.7-.2 4.9.2 6.5 1.4 1.6-1.2 3.8-1.6 6.5-1.4V4.2c-2.7-.2-4.9.2-6.5 1.4zM10 5.6v10.6"/>',
  drop: '<path d="M10 2.8c2.6 2.9 4.6 5.6 4.6 8.4a4.6 4.6 0 0 1-9.2 0c0-2.8 2-5.5 4.6-8.4z"/><path d="M8 12.2a2 2 0 0 0 2 2"/>',
  calendar: '<rect x="3" y="4.5" width="14" height="12.5" rx="3"/><path d="M3 8.5h14M7 2.8v3M13 2.8v3"/>',
  trophy: '<path d="M6 3.5h8v4a4 4 0 0 1-8 0zM6 5H3.5v1.2A2.8 2.8 0 0 0 6.3 9M14 5h2.5v1.2A2.8 2.8 0 0 1 13.7 9M10 11.5v3M7 16.5h6"/>',
  trend: '<path d="M3 6l4.5 5 3-3L17 14"/><path d="M13 14h4v-4"/>',
  target: '<circle cx="10" cy="10" r="6.8"/><circle cx="10" cy="10" r="3.4"/><circle cx="10" cy="10" r=".9" fill="currentColor"/>',
  fork: '<path d="M6.2 2.8v5a2 2 0 0 0 4 0v-5M8.2 7.8v9.4M14.2 17.2V2.8c-1.8 1-3 3.1-3 5.5v2.6h3"/>',
  flame: '<path d="M10 2.8c.6 2.6 4.6 4.4 4.6 8.6a4.6 4.6 0 0 1-9.2 0c0-2 .9-3.3 2.1-4.4.2 1.4.9 2.3 1.9 2.6-.4-2.4-.1-4.6.6-6.8z"/>',
  protein: '<path d="M7.2 12.8c-2.4-2.4-2.4-5.6 0-7.4 2.2-1.7 5.3-1.4 6.9.5 1.7 1.9 1.4 4.6-.9 5.6-1.5.6-2.3 1.2-2.9 2.6-.8 1.8-2 1.8-3.1-1.3z"/><path d="M7.4 13l-3.2 3.4M4 14.6l-.6 2 2-.6"/>',
  pill: '<path d="M4.4 11.4l7-7a3.5 3.5 0 0 1 4.9 4.9l-7 7a3.5 3.5 0 0 1-4.9-4.9z"/><path d="M7.9 7.9l4.2 4.2"/>',
  dumbbell: '<path d="M6.5 10h7M4.5 6.5v7M15.5 6.5v7M2.5 8.3v3.4M17.5 8.3v3.4"/>',
  pulse: '<path d="M2.5 10h3l2-4.5 3.5 9 2-4.5h4.5"/>',
  heart: '<path d="M10 16.2s-6.3-3.7-6.3-8.1A3.4 3.4 0 0 1 10 6.4a3.4 3.4 0 0 1 6.3 1.7c0 4.4-6.3 8.1-6.3 8.1z"/>',
  bolt: '<path d="M11 2.8L4.8 11h4.6l-.6 6.2 6.4-8.4h-4.7z"/>',
  spark: '<path d="M10 2.8l1.6 4.4 4.6 1.6-4.6 1.6L10 15l-1.6-4.6-4.6-1.6 4.6-1.6zM15.5 13.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
  camera: '<path d="M3.5 7.2c0-1 .8-1.7 1.7-1.7h1.6l1.2-1.8h4l1.2 1.8h1.6c1 0 1.7.8 1.7 1.7v7.1c0 1-.8 1.7-1.7 1.7H5.2c-1 0-1.7-.8-1.7-1.7z"/><circle cx="10" cy="10.6" r="2.8"/>',
  ruler: '<rect x="2.8" y="6.5" width="14.4" height="7" rx="1.6"/><path d="M6 6.5v2.6M9 6.5v3.6M12 6.5v2.6M15 6.5v3.6"/>',
  gear: '<circle cx="10" cy="10" r="2.6"/><circle cx="10" cy="10" r="5.6"/><path d="M10 2.6v1.8M10 15.6v1.8M2.6 10h1.8M15.6 10h1.8"/>',
  bell: '<path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.5 1.5h-12zM8.5 17a1.6 1.6 0 0 0 3 0"/>',
  shield: '<path d="M10 2.8l5.8 2.2v4.4c0 3.8-2.6 6.4-5.8 7.8-3.2-1.4-5.8-4-5.8-7.8V5z"/><path d="M7.4 10l1.8 1.8 3.6-3.8"/>',
  list: '<path d="M8 5.5h8.5M8 10h8.5M8 14.5h8.5"/><circle cx="4.2" cy="5.5" r="1"/><circle cx="4.2" cy="10" r="1"/><circle cx="4.2" cy="14.5" r="1"/>',
  grid: '<rect x="3.5" y="3.5" width="5" height="5" rx="1.4"/><rect x="11.5" y="3.5" width="5" height="5" rx="1.4"/><rect x="3.5" y="11.5" width="5" height="5" rx="1.4"/><rect x="11.5" y="11.5" width="5" height="5" rx="1.4"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>',
};

/** Which tile a card gets, from its title. First match wins. */
const PICK = [
  [/hydrat|drink|water|electrolyte/, "water"],
  [/step/, "steps"],
  [/sleep/, "sleep"],
  [/read|librar|book/, "book"],
  [/groom|routine|product|treatment|appearance|look/, "drop"],
  [/supplement/, "pill"],
  [/protein/, "protein"],
  [/metabol|energy/, "bolt"],
  [/calor|macro/, "flame"],
  [/food|diary|recipe|portion|meal|grocer|nutrition|summary/, "fork"],
  [/measure/, "ruler"],
  [/photo/, "camera"],
  [/strength|lift|overload|volume|preservation/, "dumbbell"],
  [/muscle|recover|readiness|heart/, "heart"],
  [/workout|fitness|activit|exercise|training|mix/, "pulse"],
  [/weight|journey|body comp/, "trend"],
  [/streak/, "flame"],
  [/achiev|unlock|trophy|milestone|up next/, "trophy"],
  [/calendar|history|heatmap|consisten|month/, "calendar"],
  [/goal|on track|forecast|projection|target|checkpoint/, "target"],
  [/insight|review|help|vs|today/, "spark"],
  [/notif/, "bell"],
  [/backup|security|data|privacy|password|sign/, "shield"],
  [/setting|display|source|apple|edit/, "gear"],
];

// a name the HUD set doesn't have comes from the main icon set (wallet, mail, link, home…), not a generic grid
const svg = (name) => (ICONS[name] || !hasIcon(name) ? `<svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[name] || ICONS.grid}</svg>` : hqIcon(name));

/** The lit tile before a label. */
export const headIcon = (name) => `<span class="hico" aria-hidden="true">${svg(name)}</span>`;

export const iconFor = (title) => {
  const t = String(title || "").toLowerCase();
  for (const [re, name] of PICK) if (re.test(t)) return name;
  return "grid";
};

/** Give every card title on the page its tile (titles that already have one keep it). */
export function decorateHeads(view) {
  for (const h of view.querySelectorAll(".card h2:not(.fcs-word)")) {
    if (h.querySelector(".hico") || h.closest("dialog, header.sh")) continue;
    const first = [...h.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    const name = h.dataset.ico || iconFor((first || h).textContent);
    h.insertAdjacentHTML("afterbegin", headIcon(name));
    h.classList.add("hud");
  }
}

/** n dots, lit up to frac (0–1). */
export function dots(frac, n = 10, label = "") {
  const lit = Math.max(0, Math.min(n, Math.round((frac || 0) * n)));
  return `<span class="dots" role="img" aria-label="${esc(label || `${Math.round((frac || 0) * 100)}%`)}">${
    Array.from({ length: n }, (_, i) => `<i${i < lit ? ' class="on"' : ""}></i>`).join("")}</span>`;
}

/**
 * A week as short vertical pills: rows = [{ v (0–1, or null for nothing logged), today, tip }].
 * A pill fills to its value; one that reached its target glows.
 */
export function pillBars(rows, label = "") {
  return `<span class="pills" role="img" aria-label="${esc(label)}">${rows.map((r) => {
    const v = r.v == null ? 0 : Math.max(0, Math.min(1, r.v));
    const cls = [r.today && "today", r.v == null && "none", r.v != null && r.v >= 1 && "full"].filter(Boolean).join(" ");
    return `<i class="${cls}" style="--v:${v.toFixed(3)}"${r.tip ? ` title="${esc(r.tip)}"` : ""}><b></b></i>`;
  }).join("")}</span>`;
}

export const plusIcon = () => svg("plus");
