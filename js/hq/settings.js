/* ──────────────────────────────────────────────────────────────────────────
   Settings → Ash HQ: your name, which departments are on, privacy and what
   may leave the server, calendar sources. Saved to the meta key "hq".

   Off-site: the read-only backup link (and the Google Sheet that reads it)
   leaves out private groups unless you switch them on here. Your own
   backups (server snapshots, Export) always include everything.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon } from "./kit.js";
import { R, H, saveHQ } from "./registry.js";
import { hqOf, SENSITIVE_GROUPS } from "./records.js";
import { DEPARTMENTS } from "./depts.js";
import { SOURCES } from "./calitems.js";

const GROUP_INFO = {
  journal: ["Journal", "Your journal entries"],
  private: ["Decisions", "Your decision journal"],
  finance: ["Money", "Accounts, balances, transactions, bills, savings goals, business figures"],
  relationships: ["People", "People, dates, gift ideas and experiences"],
  travel: ["Travel", "Trips, itineraries and reservations"],
};

const sw = (name, on, label) => `<label class="hqs-sw"><input type="checkbox" name="${name}"${on ? " checked" : ""}><span class="track" aria-hidden="true"></span><span class="sr-only">${esc(label)}</span></label>`;
const line = (title, desc, control) => `<div class="srow"><div class="sl"><b>${esc(title)}</b>${desc ? `<span>${desc}</span>` : ""}</div><div class="ctl">${control}</div></div>`;

export function hqSettingsSection(ctx) {
  const hq = hqOf(ctx.state);
  const optional = DEPARTMENTS.filter((d) => d.id !== "overview" && d.id !== "health");
  return `<section class="card sc hqs" id="sec-hq">
    <header class="sh"><span class="si" style="--c:#E8D5A8">${icon("hq")}</span><div><h2>Ash HQ</h2><p>Your name, departments, privacy, and what can leave the server.</p></div></header>
    <form data-form="hq-settings">
      ${line("Your name", "Used in the greeting on the overview. Leave empty for none.", `<span class="inp"><input name="name" value="${esc(hq.profile.name)}" maxlength="40" placeholder="Optional" aria-label="Your name"></span>`)}
      <h3 class="sub-h">Departments</h3>
      <p class="hint small">Switch off what you don't use: it leaves the navigation, the overview, search and notifications. Nothing is deleted; switch it back on any time.</p>
      ${optional.map((d) => line(d.name, esc(d.blurb), sw(`dept:${d.id}`, hq.departments[d.id] !== false, d.name))).join("")}
      <h3 class="sub-h">Privacy</h3>
      ${line("Private items in search", "Include journal entries, decisions, money, people and trips in the command palette's results.", sw("searchSensitive", hq.privacy.searchSensitive, "Private items in search"))}
      ${line("Discreet notifications", "Bills, birthdays and decisions say something needs a look without naming it (notifications show on lock screens).", sw("discreet", hq.privacy.discreet, "Discreet notifications"))}
      ${line("AI services", "No Ash HQ records are sent to AI services. Food lookup's optional AI is separate and only ever sees the food you search for.", `<span class="hq-chip ok">${icon("lock")}Off</span>`)}
      <h3 class="sub-h">Off-site copies</h3>
      <p class="hint small">The read-only backup link, and the Google Sheet that reads it, leave these out unless you switch them on. Backups kept on the server and your own exports always have everything.</p>
      ${Object.keys(SENSITIVE_GROUPS).map((g) => line(GROUP_INFO[g]?.[0] || g, esc(GROUP_INFO[g]?.[1] || ""), sw(`off:${g}`, !!hq.privacy.offsite[g], `Include ${GROUP_INFO[g]?.[0] || g} off-site`))).join("")}
      <h3 class="sub-h">Calendar</h3>
      <p class="hint small">What appears on the calendar and in the day's agenda besides your events.</p>
      <div class="hqs-src">${SOURCES.map(([k, l]) => `<label class="chk"><input type="checkbox" name="cal:${k}"${hq.calendar.show[k] ? " checked" : ""}><i></i>${esc(l)}</label>`).join("")}</div>
      <div class="formfoot"><span class="hint small">Saved to your account, so every device matches.</span><button type="submit" class="btn primary">Save</button></div>
    </form>
  </section>`;
}

R.forms["hq-settings"] = (f) => {
  const hq = hqOf(H.state());
  const checked = (n) => !!f.elements[n]?.checked;
  const departments = { ...hq.departments };
  for (const d of DEPARTMENTS) if (f.elements[`dept:${d.id}`]) departments[d.id] = checked(`dept:${d.id}`);
  const offsite = {};
  for (const g of Object.keys(SENSITIVE_GROUPS)) if (checked(`off:${g}`)) offsite[g] = true;
  const show = { ...hq.calendar.show };
  for (const [k] of SOURCES) show[k] = checked(`cal:${k}`);
  const turnedOn = Object.keys(offsite).filter((g) => !hq.privacy.offsite[g]);
  if (turnedOn.length && !confirm(`Include ${turnedOn.map((g) => GROUP_INFO[g]?.[0] || g).join(", ")} in the off-site backup link and the Google Sheet? Anyone with that link could then read them.`)) return;
  saveHQ({ ...hq, profile: { ...hq.profile, name: f.elements.name.value.trim() }, departments, privacy: { ...hq.privacy, offsite, searchSensitive: checked("searchSensitive"), discreet: checked("discreet") }, calendar: { ...hq.calendar, show } });
  H.toast("Ash HQ settings saved");
};
