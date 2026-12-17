/* ──────────────────────────────────────────────────────────────────────────
   The muscle recovery card: a front and back body, each muscle shaded by
   how recovered it is — grey when fresh, deepening reds as it gets more
   sore — and the same muscles listed by group with when they were trained.

   The figure is drawn as faceted shapes: the left half here, mirrored for
   the right. Silhouette parts (head, hands, knees, feet) carry no muscle.
   ────────────────────────────────────────────────────────────────────────── */
import { MUSCLE_GROUPS, MUSCLE_INFO, muscleRecovery } from "./muscles.js";
import { esc } from "./charts.js";

// [muscle id, or null for the silhouette, points of the left half (x ≤ 100)]
const FRONT = [
  [null, "100,14 88,18 84,30 86,44 92,52 100,55"],
  ["neck", "91,53 100,56 100,70 88,68"],
  ["traps", "89,60 88,70 68,75 74,68"],
  ["sideDelts", "60,73 49,77 43,86 40,99 46,103 49,91 54,82"],
  ["frontDelts", "62,73 69,76 64,84 58,94 54,104 47,103 50,91 55,82"],
  ["upperChest", "71,76 99,79 99,93 62,93 65,84"],
  ["midChest", "61,95 99,95 99,108 61,107 58,101"],
  ["lowerChest", "61,109 99,110 99,122 84,126 67,121"],
  ["upperAbs", "82,130 99,130 99,144 82,144"],
  ["upperAbs", "82,146 99,146 99,160 82,160"],
  ["lowerAbs", "82,162 99,162 99,206 90,200 84,186"],
  ["obliques", "66,123 80,129 80,160 82,186 87,201 73,198 67,180 64,150"],
  ["biceps", "45,105 54,106 56,121 53,140 47,150 40,146 38,126"],
  ["forearms", "40,152 50,152 54,170 51,198 46,226 38,226 33,200 34,172"],
  [null, "37,228 48,228 50,247 44,262 36,258 33,244"],
  ["abductors", "62,198 71,203 65,224 62,250 58,236 58,214"],
  ["quads", "72,205 92,214 90,240 88,270 86,300 78,312 68,306 63,282 62,252 66,226"],
  ["adductors", "93,214 99,216 99,234 95,258 89,276 89,262 91,240"],
  [null, "68,314 86,314 86,326 70,326"],
  ["calves", "65,328 74,328 73,358 70,392 64,392 61,360"],
  [null, "76,328 87,328 86,360 82,392 74,392 75,360"],
  [null, "64,395 83,395 86,410 62,410"],
];
const BACK = [
  [null, "100,14 88,18 84,30 86,44 92,52 100,55"],
  ["neck", "91,53 100,55 100,68 89,66"],
  ["traps", "100,58 100,104 89,92 74,79 62,74 88,64"],
  ["sideDelts", "57,73 48,77 43,86 40,99 46,102 49,89"],
  ["rearDelts", "59,74 70,78 66,90 58,101 47,102 51,88"],
  ["midBack", "74,82 88,94 99,106 99,128 85,122 72,107 68,93"],
  ["lats", "66,95 71,109 85,124 99,131 99,150 88,168 77,178 69,160 63,132 59,110"],
  ["lowerBack", "79,178 89,169 99,152 99,204 86,204 80,192"],
  ["obliques", "62,134 68,162 76,180 79,194 69,194 62,170 60,148"],
  ["triceps", "44,104 54,105 56,121 54,144 48,151 40,145 38,124"],
  ["forearms", "40,153 50,153 54,170 51,198 46,226 38,226 33,200 34,172"],
  [null, "37,228 48,228 50,247 44,262 36,258 33,244"],
  ["abductors", "62,196 85,200 67,207 60,222 58,206"],
  ["glutes", "68,208 99,207 99,251 86,256 70,249 62,233 62,218"],
  ["hamstrings", "64,258 86,259 95,257 93,290 89,306 80,314 70,308 64,286"],
  ["adductors", "96,257 99,257 99,272 94,290"],
  [null, "68,316 88,316 88,326 70,326"],
  ["calves", "66,328 78,326 90,330 90,356 84,378 74,380 66,362 64,342"],
  [null, "72,382 86,382 85,394 73,394"],
  [null, "66,396 86,396 88,410 64,410"],
];

const mirror = (pts) => pts.split(" ").map((p) => { const [x, y] = p.split(","); return `${200 - Number(x)},${y}`; }).join(" ");
const STATE_WORD = { fresh: "Fresh", recovering: "Recovering", sore: "Sore" };

function figure(shapes, r, label) {
  const parts = shapes.map(([m, pts]) => {
    if (!m) return `<polygon class="mm-sil" points="${pts}"/><polygon class="mm-sil" points="${mirror(pts)}"/>`;
    const x = r.muscles[m];
    return `<g class="mm s${x.shade}" data-m="${m}"><title>${esc(MUSCLE_INFO[m].label)} · ${STATE_WORD[x.state]}${x.state === "fresh" ? "" : ` · ${Math.round(x.level * 100)}%`}</title>
      <polygon points="${pts}"/><polygon points="${mirror(pts)}"/></g>`;
  }).join("");
  return `<figure class="mmfig"><svg viewBox="0 0 200 414" role="img" aria-label="${esc(label)}">${parts}</svg><figcaption>${esc(label)}</figcaption></figure>`;
}

const agoText = (h) => (h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? "" : "s"} ago`);
const freshIn = (h) => (h <= 0 ? "" : h < 20 ? `fresh in ~${h}h` : `fresh in ~${Math.round(h / 24) || 1} day${Math.round(h / 24) > 1 ? "s" : ""}`);

export function muscleCard(ctx, now = new Date()) {
  const r = muscleRecovery(ctx.days, { today: ctx.today, now, overrides: ctx.g?.exerciseGroups || {} });
  const all = Object.entries(r.muscles);
  const sore = all.filter(([, x]) => x.state === "sore").map(([m]) => MUSCLE_INFO[m].label);
  const rec = all.filter(([, x]) => x.state === "recovering").map(([m]) => MUSCLE_INFO[m].label);
  const anyTrained = all.some(([, x]) => x.last);
  const summary = !anyTrained
    ? "Nothing logged in the last week — log lifts (or add a workout) and the muscles you trained light up here."
    : sore.length || rec.length
      ? `${sore.length ? `<b>Sore:</b> ${esc(sore.join(", "))}. ` : ""}${rec.length ? `<b>Recovering:</b> ${esc(rec.join(", "))}. ` : ""}Everything else is fresh.`
      : "Everything is fresh — ready for anything.";
  const rows = MUSCLE_GROUPS.map((g) => `<div class="mmgroup"><h3>${esc(g.label)}</h3>${g.muscles.map((m) => {
    const x = r.muscles[m];
    const when = x.last ? `trained ${agoText(x.last.hoursAgo)}${x.state !== "fresh" ? ` · ${freshIn(x.hoursToFresh)}` : ""}` : "not trained this week";
    return `<div class="mmrow s${x.shade}" data-m="${m}"><i></i><span class="nm">${esc(MUSCLE_INFO[m].label)}</span><b>${STATE_WORD[x.state]}</b>
      <span class="bar"><span style="width:${Math.round(x.level * 100)}%"></span></span><em>${esc(when)}</em></div>`;
  }).join("")}</div>`).join("");
  const notes = [
    r.unmapped.length ? `Not shown: ${r.unmapped.slice(0, 6).map(esc).join(", ")} — set which muscle each works in the Strength exercise list above and they'll count.` : "",
    r.strengthWithoutLifts.length ? `A strength workout on ${r.strengthWithoutLifts.length === 1 ? "one day" : `${r.strengthWithoutLifts.length} days`} this week has no lifts logged, so its muscles aren't known — log the sets (or read a photo of them) to include it.` : "",
  ].filter(Boolean);
  return `<section class="card musclemap">
    <h2>Muscle recovery <span class="sub">from your lifts and workouts in the last 7 days</span></h2>
    <p class="mmsum">${summary}</p>
    <div class="mmwrap">
      <div class="mmfigs">${figure(FRONT, r, "Front")}${figure(BACK, r, "Back")}</div>
      <div class="mmlist">
        <div class="mmlegend"><span class="s0"><i></i>Fresh</span><span class="s1"><i></i><i class="s2"></i>Recovering</span><span class="s3"><i></i><i class="s4"></i>Sore</span></div>
        <div class="mmgroups">${rows}</div>
      </div>
    </div>
    ${notes.map((n) => `<p class="hint small">${n}</p>`).join("")}
    <p class="hint small">A guide from what you logged: 3–4 hard sets leaves a muscle mostly spent for the first day; big muscles are back in about 3 days, small ones in about 2. How you actually feel wins.</p>
  </section>`;
}
