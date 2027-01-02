/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §15: the Personalization Centre (#/learned, Overview):
   "What Ash has learned". Everything that shapes what you're shown, split
   into what you set yourself, what was inferred from your feedback (with
   how many observations, confidence and when it last changed), your
   choices per kind of suggestion, and what's only temporary. Each can be
   changed or forgotten, and learning can be switched off. Nothing is ever
   inferred about your health, personality, relationships or other
   sensitive traits, and patterns seen in your records are shown as
   suggestions, never silently turned into rules.
   Logic in recommend.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, plural, shortDate } from "./kit.js";
import { R, H, saveHQ } from "./registry.js";
import { hqOf } from "./records.js";
import { toggle } from "./ix.js";
import { learnedSummary } from "./recommend.js";

const CAT = { time: "Time and tasks", wealth: "Money", mind: "Mind", lifestyle: "Home and travel", goals: "Goals", health: "Health", insights: "Patterns", people: "People", travel: "Travel", other: "Other" };
const TYPE = { cases: "Cases to chase", "appt-prep": "Appointment preparation", "gift-occasion": "Occasions coming up", catchup: "Catch-ups", benefits: "Card credits", owed: "Money owed to you", research: "Purchase decisions", milestones: "Project milestones", "place-idea": "Somewhere new", memory: "On this day", overdue: "Overdue tasks", overload: "Today's load", recurring: "Repeating charges", "price-up": "Price rises", decisions: "Decisions to review", reviews: "Notes to review", chores: "Home tasks", "quiet-goals": "Quiet goals", pattern: "Patterns" };

R.pages.learned = {
  title: "What Ash has learned",
  render: (ctx) => {
    const hq = hqOf(ctx.state), L = learnedSummary(hq, ctx.today);
    const how = (h) => `<span class="lrx-how h-${h}">${{ explicit: "You set this", inferred: "From your feedback", temporary: "Temporary", historical: "Seen in your records" }[h]}</span>`;
    return `${header(ctx, { title: "What Ash has learned", sub: "Everything that changes what you're shown, where it came from, and a way to change or forget it. Ash HQ never infers anything about your health, personality or relationships." })}
    <section class="card lrx-sw"><form data-form="lrx-learn">${toggle({ name: "learning", checked: L.learning, label: "Learn from my feedback", hint: "When off, your feedback no longer reorders suggestions. Dismiss, snooze and your per-kind choices still work." })}</form></section>
    <div class="lrx-grid">
      ${section("Learned from your feedback", L.inferred.length ? `<ul class="lrx-list">${L.inferred.map((x) => `<li><span class="lrx-b"><b>${esc(CAT[x.cat] || x.cat)} suggestions ${esc(x.effect)}</b><small>${how("inferred")} · ${x.up} helpful, ${x.down} not · confidence ${esc(x.confidence)}${x.last ? ` · last changed ${esc(shortDate(x.last))}` : ""}${x.active ? "" : " · paused (learning is off)"}</small></span><button type="button" class="btn sm ghost" data-act="lrx-forget" data-cat="${esc(x.cat)}">Forget</button></li>`).join("")}</ul>` : `<p class="hint small">Nothing yet. Marking suggestions helpful or not in Insights teaches it what to show higher or lower.</p>`, { ico: "spark" })}
      ${section("Your choices per kind", L.kinds.length ? `<ul class="lrx-list">${L.kinds.map((x) => `<li><span class="lrx-b"><b>${esc(x.cat ? `${CAT[x.type] || x.type} suggestions` : TYPE[x.type] || x.type)}: ${esc(x.choice)}</b><small>${how("explicit")}</small></span><button type="button" class="btn sm ghost" data-act="lrx-undo-kind" data-t="${esc(x.type)}" data-cat="${x.cat ? "1" : ""}">Undo</button></li>`).join("")}</ul>` : `<p class="hint small">Less often, more often or never, set from any suggestion's menu.</p>`, { ico: "sliders" })}
      ${section("Settings you chose", L.explicit.length ? `<ul class="lrx-list">${L.explicit.map((x) => `<li><span class="lrx-b"><b>${esc(x.what)}</b><small>${how("explicit")}</small></span><a class="btn sm ghost" href="${x.where}">Change</a></li>`).join("")}</ul>` : `<p class="hint small">Rules, important senders, Autopilot levels and other choices you make show up here.</p>`, { ico: "check" })}
      ${section("Only for now", L.temporary.length ? `<ul class="lrx-list">${L.temporary.map((x) => `<li><span class="lrx-b"><b>${esc(x.what)}</b><small>${how("temporary")}${x.until ? ` · until ${esc(shortDate(x.until))}` : ""}</small></span></li>`).join("")}</ul>` : `<p class="hint small">Snoozed suggestions and an active life mode appear here until they end.</p>`, { ico: "timer" })}
    </div>
    <section class="card lrx-never"><h2 data-ico="lock">What's never learned</h2><p>Health conditions, psychological traits, intimate or relationship judgements, and anything from your journal. Patterns seen in your records (like when you usually schedule things) are only ever offered as suggestions you accept one at a time; none becomes a rule on its own.</p></section>`;
  },
};
R.forms["lrx-learn"] = (f) => {};
document.addEventListener("change", (e) => {
  if (e.target?.name !== "learning" || !e.target.closest?.('[data-form="lrx-learn"]')) return;
  const hq = hqOf(H.state()); saveHQ({ ...hq, recs: { ...hq.recs, learning: !!e.target.checked } });
  H.toast(e.target.checked ? "Learning from your feedback" : "Learning switched off");
});
R.acts["lrx-forget"] = (el) => {
  const hq = hqOf(H.state()), before = hq.recs;
  const items = Object.fromEntries(Object.entries(hq.recs.items || {}).filter(([, v]) => (v.cat || "other") !== el.dataset.cat || !["useful", "irrelevant", "nothelpful", "incorrect"].includes(v.s)));
  saveHQ({ ...hq, recs: { ...hq.recs, items } });
  H.toast("Forgotten", { label: "Undo", run: () => saveHQ({ ...hqOf(H.state()), recs: before }) });
  return false;
};
R.acts["lrx-undo-kind"] = (el) => {
  const hq = hqOf(H.state()), t = el.dataset.t;
  const freq = { ...hq.recs.freq }, never = { ...hq.recs.never }, off = { ...hq.recs.off };
  if (el.dataset.cat) delete off[t]; else { delete freq[t]; delete never[t]; }
  saveHQ({ ...hq, recs: { ...hq.recs, freq, never, off } });
  return false;
};
R.quick.push({ id: "learned", label: "What Ash has learned", icon: "spark", dept: "overview", act: "nav-learned", words: "personalization learned preferences feedback privacy" });
R.acts["nav-learned"] = () => { location.hash = "#/learned"; return false; };
