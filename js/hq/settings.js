/* ──────────────────────────────────────────────────────────────────────────
   Settings → Ash HQ: your name, which departments are on, privacy and what
   may leave the server, calendar sources. Saved to the meta key "hq".

   Off-site: the read-only backup link (and the Google Sheet that reads it)
   leaves out private groups unless you switch them on here. Your own
   backups (server snapshots, Export) always include everything.

   Browser copies: each browser keeps a recovery copy (js/recovery.js).
   Private groups stay out of it unless allowed here, and it can be
   switched off. Department exports download part of your data, marked
   partial so importing one never clears anything it doesn't carry.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon } from "./kit.js";
import { R, H, saveHQ } from "./registry.js";
import { hqOf, SENSITIVE_GROUPS, EXPORT_DEPTS, departmentExport } from "./records.js";
import { DEPARTMENTS } from "./depts.js";
import { SOURCES } from "./calitems.js";

const GROUP_INFO = {
  journal: ["Journal", "Your journal entries"],
  private: ["Decisions & private items", "Your decision journal, and tasks, events and notes you mark private"],
  finance: ["Money", "Accounts, balances, transactions, bills, savings goals, business figures"],
  relationships: ["People", "People, dates, gift ideas and experiences"],
  travel: ["Travel", "Trips, itineraries and reservations"],
  calendars: ["Outside calendars", "Events that came from a subscription, an .ics file or a connected calendar"],
  documents: ["Documents", "Your document records: titles, issuers, expiry dates and notes"],
  medical: ["Medical records", "Appointments, lab results, medications, vaccinations, health history and care providers"],
};
const groupName = (g) => GROUP_INFO[g]?.[0] || SENSITIVE_GROUPS[g] || g;

const sw = (name, on, label) => `<label class="hqs-sw"><input type="checkbox" name="${name}"${on ? " checked" : ""}><span class="track" aria-hidden="true"></span><span class="sr-only">${esc(label)}</span></label>`;
const line = (title, desc, control) => `<div class="srow"><div class="sl"><b>${esc(title)}</b>${desc ? `<span>${desc}</span>` : ""}</div><div class="ctl">${control}</div></div>`;

/** One line for the Settings index: departments on, and which private groups may leave the server. */
export function hqSettingsSummary(ctx) {
  const hq = hqOf(ctx.state);
  const optional = DEPARTMENTS.filter((d) => d.id !== "overview" && d.id !== "health");
  const on = optional.filter((d) => hq.departments[d.id] !== false).length;
  const out = Object.keys(SENSITIVE_GROUPS).filter((g) => hq.privacy.offsite[g]).length;
  return `${on} of ${optional.length} departments on · ${out ? `${out} private group${out === 1 ? "" : "s"} off-site` : "private groups kept on the server"}`;
}

export function hqSettingsSection(ctx) {
  const hq = hqOf(ctx.state);
  const optional = DEPARTMENTS.filter((d) => d.id !== "overview" && d.id !== "health");
  return `<section class="card sc hqs" id="sec-hq">
    <header class="sh"><span class="si" style="--c:#E8D5A8">${icon("hq")}</span><div><h2>Ash HQ</h2><p>Your name, departments, privacy, and what can leave the server. For a guided setup of each department, open the <a href="#/setup">Setup Center</a>; to see what's connected and running, the <a href="#/automation">Automation Center</a>.</p></div></header>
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
      ${Object.keys(SENSITIVE_GROUPS).map((g) => line(groupName(g), esc(GROUP_INFO[g]?.[1] || ""), sw(`off:${g}`, !!hq.privacy.offsite[g], `Include ${groupName(g)} off-site`))).join("")}
      <h3 class="sub-h">Recovery copies in your browsers</h3>
      <p class="hint small">Each browser you use keeps a copy of your data, so nothing is lost even if the server's storage is. It never leaves the device unless you restore it. Private groups stay out unless you let them in.</p>
      ${line("Keep a recovery copy in each browser", "Switch off to keep nothing on your devices. Server backups and the Google Sheet still protect you.", sw("browserCopy", hq.privacy.browserCopy !== false, "Keep browser recovery copies"))}
      ${Object.keys(SENSITIVE_GROUPS).map((g) => line(groupName(g), "", sw(`loc:${g}`, !!hq.privacy.local?.[g], `Include ${groupName(g)} in browser copies`))).join("")}
      <h3 class="sub-h">Calendar</h3>
      <p class="hint small">What appears on the calendar and in the day's agenda besides your events.</p>
      <div class="hqs-src">${SOURCES.map(([k, l]) => `<label class="chk"><input type="checkbox" name="cal:${k}"${hq.calendar.show[k] ? " checked" : ""}><i></i>${esc(l)}</label>`).join("")}</div>
      <div class="formfoot"><span class="hint small">Saved to your account, so every device matches.</span><button type="submit" class="btn primary">Save</button></div>
    </form>
    <form data-form="hq-export" class="hqs-export">
      <h3 class="sub-h">Export</h3>
      <p class="hint small">Download everything (Settings → Your data → Export), or only some departments. A department file has its records but not your settings; importing it adds and updates without removing anything.</p>
      <div class="hqs-src">${EXPORT_DEPTS.map((d) => `<label class="chk"><input type="checkbox" name="exp:${d}"${d === "health" ? "" : " checked"}><i></i>${esc(EXPORT_LABEL[d])}</label>`).join("")}</div>
      <label class="chk"><input type="checkbox" name="leavePrivate"><i></i>Leave private groups out (journal, decisions and private items, money, people, trips)</label>
      <div class="formfoot"><button type="button" class="btn ghost" data-act="copy-forget">Clear this browser's copy</button><button type="submit" class="btn">Download selected</button></div>
    </form>
  </section>`;
}

const EXPORT_LABEL = { health: "Health log (with grooming and reading)", time: "Time", mind: "Mind", wealth: "Wealth", travel: "Travel", lifestyle: "Lifestyle", goals: "Goals & habits" };

R.forms["hq-export"] = (f) => {
  const st = H.state();
  if (st.demo && !st.hasReal) { H.toast("Nothing to export yet: these are sample records."); return; }
  const depts = EXPORT_DEPTS.filter((d) => f.elements[`exp:${d}`]?.checked);
  if (!depts.length) { H.toast("Pick at least one department."); return; }
  const doc = departmentExport(H.exportDoc(), depts, { leavePrivate: !!f.elements.leavePrivate?.checked });
  H.download(doc, `ash-hq-${depts.join("-")}-${new Date().toISOString().slice(0, 10)}.json`);
};

R.forms["hq-settings"] = (f) => {
  const hq = hqOf(H.state());
  const checked = (n) => !!f.elements[n]?.checked;
  const departments = { ...hq.departments };
  for (const d of DEPARTMENTS) if (f.elements[`dept:${d.id}`]) departments[d.id] = checked(`dept:${d.id}`);
  const offsite = {};
  for (const g of Object.keys(SENSITIVE_GROUPS)) if (checked(`off:${g}`)) offsite[g] = true;
  const show = { ...hq.calendar.show };
  for (const [k] of SOURCES) show[k] = checked(`cal:${k}`);
  const local = {};
  for (const g of Object.keys(SENSITIVE_GROUPS)) if (checked(`loc:${g}`)) local[g] = true;
  const turnedOn = Object.keys(offsite).filter((g) => !hq.privacy.offsite[g]);
  if (turnedOn.length && !confirm(`Include ${turnedOn.map((g) => groupName(g)).join(", ")} in the off-site backup link and the Google Sheet? Anyone with that link could then read them.`)) return;
  const browserCopy = checked("browserCopy");
  if (!browserCopy && hq.privacy.browserCopy !== false && !confirm("Stop keeping recovery copies in your browsers? This browser's copy is deleted now, and each other browser deletes its copy the next time it opens the site.")) return;
  saveHQ({ ...hq, profile: { ...hq.profile, name: f.elements.name.value.trim() }, departments, privacy: { ...hq.privacy, offsite, local, browserCopy, searchSensitive: checked("searchSensitive"), discreet: checked("discreet") }, calendar: { ...hq.calendar, show } });
  // the copy follows at once: deleted if switched off, rewritten without (or with) the groups just changed
  H.refreshCopy?.();
  H.toast("Ash HQ settings saved");
};
