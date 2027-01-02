/* ──────────────────────────────────────────────────────────────────────────
   The Google Sheet backup's script.

   Settings → Backups hands you this with your site's address and a backup
   link already filled in; you paste it into the sheet's Apps Script once.
   From then on, every night, the sheet:

     · fetches your whole log from the site (the link can only read)
     · writes readable tabs: Days, Food diary, Lifts, Workouts, My foods,
       Meals, Settings
     · keeps the full backup of each of the last 7 days in hidden tabs

   and its Ash Health → Restore menu puts any of those backups back on the
   site, after asking for the site's password. A failed night changes
   nothing, and the site refuses to send an empty log, so a good copy is
   never replaced by nothing.

   Once a week it also keeps an ENCRYPTED copy of everything (records, days,
   settings, documents, photos) in hidden "Vault" tabs, the off-site copy kept
   outside Railway: it's sealed to your recovery key before it leaves the site,
   so neither Google nor anyone with this sheet can read it. The sheet reads it
   back, checks its SHA-256 and tells the site it arrived intact. Ash Health →
   "Download the encrypted copy" saves one for scripts/recover.mjs.

   It starts with @OnlyCurrentDoc, so Google asks for this one sheet only.
   Without it, the script's access to all of your spreadsheets is the kind
   Google blocks outright ("This app is blocked") for unreviewed scripts.

   Apps Script runs on Google's servers (V8), not in this page — this file
   only builds its text.
   ────────────────────────────────────────────────────────────────────────── */

/** The script, ready to paste. */
export function sheetScript({ site, link }) {
  return `/** @OnlyCurrentDoc */
/*
 * The line above keeps this script to this one sheet: Google then asks only
 * for access to it, not to all your spreadsheets (which it blocks for
 * scripts it hasn't reviewed).
 */

/**
 * Ash Health → this Google Sheet, every night.
 *
 * Set up once: paste this into Extensions → Apps Script, save, pick "setup"
 * in the toolbar and press Run, then allow access. After that it runs by
 * itself around 3am, and the Ash Health menu in the sheet has
 * "Back up now" and "Restore a backup to the website".
 *
 * Anyone who can edit this sheet can read the link below, which can download
 * your log — share the sheet only with people you'd trust with it.
 */
const SITE = ${JSON.stringify(site)};
const LINK = ${JSON.stringify(link)};
const KEEP = 7; // full backups kept, one per day
const CHUNK = 40000; // characters per cell (Google allows 50,000)
const PREFIX = "Backup ";
const TABS = ["Days", "Food diary", "Lifts", "Workouts", "My foods", "Meals", "Settings"];
const VAULT = "Vault "; // the weekly encrypted copies (hidden tabs)
const KEEP_VAULT = 6; // weekly encrypted copies kept

function onOpen() {
  SpreadsheetApp.getUi().createMenu("Ash Health")
    .addItem("Back up now", "backupNow")
    .addItem("Restore a backup to the website…", "restoreToSite")
    .addSeparator()
    .addItem("Save the encrypted copy now", "vaultCopy")
    .addItem("Download the encrypted copy…", "downloadVault")
    .addSeparator()
    .addItem("Turn on nightly backups", "setup")
    .addToUi();
}

/** Run once: turns on the nightly backup and the weekly encrypted copy, and makes the first of each. */
function setup() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "backupNow" || t.getHandlerFunction() === "vaultCopy")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("backupNow").timeBased().everyDays(1).atHour(3).create();
  ScriptApp.newTrigger("vaultCopy").timeBased().everyWeeks(1).onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(4).create();
  backupNow();
  try { vaultCopy(); } catch (e) { status(SpreadsheetApp.getActiveSpreadsheet(), "Encrypted copy: " + e.message, false, true); }
  try { onOpen(); } catch (e) { /* the menu appears next time the sheet opens */ }
}

function hex(bytes) { return bytes.map((b) => ((b + 256) % 256).toString(16).padStart(2, "0")).join(""); }
function vaultTabs(ss) {
  return ss.getSheets().filter((s) => s.getName().indexOf(VAULT) === 0).sort((a, b) => b.getName().localeCompare(a.getName()));
}

/**
 * The weekly encrypted copy: fetched, stored in a hidden tab, read back and checked, then confirmed to the site.
 * It opens only with your recovery kit (kept outside Ash HQ). A failure changes nothing here.
 */
function vaultCopy() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  let res;
  try {
    res = UrlFetchApp.fetch(SITE + "/api/offsite.ashx", { headers: { Authorization: "Bearer " + LINK }, muteHttpExceptions: true });
  } catch (e) { props.setProperty("vaultResult", "✗ Couldn't reach the site (" + e.message + ")"); status(ss, "Encrypted copy: couldn't reach the site.", false, true); return; }
  if (res.getResponseCode() !== 200) {
    let why = "the site answered " + res.getResponseCode();
    try { why = JSON.parse(res.getContentText()).error || why; } catch (e) { /* keep the code */ }
    props.setProperty("vaultResult", "✗ " + why);
    status(ss, "Encrypted copy: " + why + ". Nothing in this sheet was changed.", false, true);
    return;
  }
  const bytes = res.getContent();
  const sum = hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes));
  const sent = res.getHeaders()["x-ash-sha256"] || res.getHeaders()["X-Ash-Sha256"];
  if (sent && sent !== sum) { props.setProperty("vaultResult", "✗ The copy was damaged on the way"); status(ss, "Encrypted copy: damaged on the way, not kept.", false, true); return; }
  const text = res.getContentText();
  let head = {};
  try { head = JSON.parse(text.slice(0, 600).replace(/,"note".*$/, "}")); } catch (e) { head = {}; }
  const name = VAULT + new Date().toISOString().slice(0, 10);
  const sh = ss.getSheetByName(name) || ss.insertSheet(name, ss.getSheets().length);
  sh.clear();
  const rows = [["Encrypted Ash HQ archive (" + sum + "). Opens only with your recovery kit: Ash Health → Download the encrypted copy, then scripts/recover.mjs. Don't edit this tab."]];
  for (let i = 0; i < text.length; i += CHUNK) rows.push(["~" + text.slice(i, i + CHUNK)]);
  const range = sh.getRange(1, 1, rows.length, 1);
  range.setNumberFormat("@");
  range.setValues(rows);
  sh.hideSheet();
  SpreadsheetApp.flush();
  // read it back from the sheet and check it's byte for byte what the site sent
  const back = readBackup(sh);
  const backSum = hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, back, Utilities.Charset.UTF_8));
  if (backSum !== sum) { ss.deleteSheet(sh); props.setProperty("vaultResult", "✗ The stored copy didn't read back intact"); status(ss, "Encrypted copy: didn't read back intact, removed.", false, true); return; }
  vaultTabs(ss).slice(KEEP_VAULT).forEach((s) => ss.deleteSheet(s));
  let acked = false;
  try {
    const ack = UrlFetchApp.fetch(SITE + "/api/offsite/ack", { method: "post", contentType: "application/json", muteHttpExceptions: true, headers: { Authorization: "Bearer " + LINK }, payload: JSON.stringify({ sha256: sum, bytes: bytes.length, where: "sheet" }) });
    acked = ack.getResponseCode() === 200 && JSON.parse(ack.getContentText()).ok === true;
  } catch (e) { acked = false; }
  props.setProperty("vaultOk", new Date().toISOString());
  props.setProperty("vaultResult", "✓ " + Math.round(bytes.length / 1024) + " KB, key " + (head.kid || "?") + (acked ? ", confirmed by the site" : ", kept (the site didn't confirm it)"));
  status(ss, "Encrypted copy saved and checked.", true, true);
}

/** A dialog that downloads the newest (or a chosen) encrypted copy as a file, for scripts/recover.mjs. */
function downloadVault() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tabs = vaultTabs(ss);
  if (!tabs.length) { SpreadsheetApp.getUi().alert("There's no encrypted copy yet. Use Ash Health → Save the encrypted copy now."); return; }
  const names = tabs.map((t) => t.getName());
  const html = HtmlService.createHtmlOutput(
    "<div style='font:14px sans-serif'><p>Pick a copy; it downloads as a file that only your recovery kit opens.</p>" +
    "<select id=t>" + names.map((n) => "<option>" + n + "</option>").join("") + "</select> <button id=go>Download</button><p id=s></p></div>" +
    "<script>" +
    "var parts=[];function got(r){if(r.chunk)parts.push(r.chunk);document.getElementById('s').textContent='Reading… '+parts.length;" +
    "if(r.more){google.script.run.withSuccessHandler(got).vaultPart(r.tab,r.next);}else{var b=new Blob([parts.join('')],{type:'application/json'});" +
    "var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='ash-hq-offsite-'+r.tab.slice(6)+'.ashx';document.body.appendChild(a);a.click();document.getElementById('s').textContent='Downloaded.';}}" +
    "document.getElementById('go').addEventListener('click',function(){parts=[];google.script.run.withSuccessHandler(got).vaultPart(document.getElementById('t').value,2);});" +
    "</script>").setWidth(420).setHeight(180);
  SpreadsheetApp.getUi().showModalDialog(html, "Download the encrypted copy");
}
/** Part of a stored copy for the download dialog (about 4 MB at a time). */
function vaultPart(tab, from) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tab);
  const n = sh.getLastRow();
  const upto = Math.min(n, from + 99);
  const chunk = from <= n ? sh.getRange(from, 1, upto - from + 1, 1).getValues().map((r) => String(r[0])).filter((v) => v.charAt(0) === "~").map((v) => v.slice(1)).join("") : "";
  return { tab: tab, chunk: chunk, next: upto + 1, more: upto < n };
}

/** Fetch the log and update the sheet. A failure changes nothing but the status line. */
function backupNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let res;
  try {
    res = UrlFetchApp.fetch(SITE + "/api/backup.json?sheet=1", { headers: { Authorization: "Bearer " + LINK }, muteHttpExceptions: true });
  } catch (e) {
    status(ss, "Couldn't reach the site (" + e.message + "). Nothing in this sheet was changed.", false);
    return;
  }
  let body = null;
  try { body = JSON.parse(res.getContentText()); } catch (e) { body = null; }
  if (res.getResponseCode() !== 200 || !body || !body.backup || !body.tables) {
    const why = body && body.error ? body.error : "The site answered " + res.getResponseCode();
    status(ss, why + ". Nothing in this sheet was changed.", false);
    return;
  }
  saveBackup(ss, body.backup, body.takenAt); // the full copy first
  TABS.forEach((name) => { if (body.tables[name]) writeTable(ss, name, body.tables[name]); });
  const s = body.summary || {};
  status(ss, "Backed up " + (s.days || 0) + " days, " + (s.entries || 0) + " diary entries, " + (s.foods || 0) + " saved foods.", true);
}

function writeTable(ss, name, rows) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clearContents();
  if (!rows.length) return;
  const width = rows[0].length;
  const data = rows.map((r) => { const x = r.slice(0, width); while (x.length < width) x.push(""); return x; });
  sh.getRange(1, 1, data.length, width).setValues(data);
  sh.getRange(1, 1, 1, width).setFontWeight("bold");
  sh.setFrozenRows(1);
}

function backupTabs(ss) {
  return ss.getSheets()
    .filter((s) => s.getName().indexOf(PREFIX) === 0)
    .sort((a, b) => b.getName().localeCompare(a.getName())); // newest first
}

/** The full backup, as text split across cells (each starts with ~ so nothing reads it as a number or formula). */
function saveBackup(ss, backup, takenAt) {
  const name = PREFIX + String(takenAt).slice(0, 10);
  const sh = ss.getSheetByName(name) || ss.insertSheet(name, ss.getSheets().length);
  sh.clear();
  const text = JSON.stringify(backup);
  const rows = [["Full backup from " + takenAt + ". Used by Ash Health → Restore — don't edit this tab."]];
  for (let i = 0; i < text.length; i += CHUNK) rows.push(["~" + text.slice(i, i + CHUNK)]);
  const range = sh.getRange(1, 1, rows.length, 1);
  range.setNumberFormat("@");
  range.setValues(rows);
  sh.hideSheet();
  backupTabs(ss).slice(KEEP).forEach((s) => ss.deleteSheet(s));
}

function readBackup(sh) {
  const n = sh.getLastRow();
  if (n < 2) return "";
  return sh.getRange(2, 1, n - 1, 1).getValues()
    .map((r) => String(r[0]))
    .filter((v) => v.charAt(0) === "~")
    .map((v) => v.slice(1))
    .join("");
}

/** Put one of the kept backups back on the site. Needs the site's password. */
function restoreToSite() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tabs = backupTabs(ss);
  if (!tabs.length) { ui.alert("There are no backups in this sheet yet. Use Ash Health → Back up now first."); return; }
  const dates = tabs.map((s) => s.getName().slice(PREFIX.length));
  const pick = ui.prompt("Restore to the website",
    "Which day's backup? Leave this empty for the newest (" + dates[0] + ").\\n\\nKept: " + dates.join(", "), ui.ButtonSet.OK_CANCEL);
  if (pick.getSelectedButton() !== ui.Button.OK) return;
  const want = pick.getResponseText().trim() || dates[0];
  const i = dates.indexOf(want);
  if (i < 0) { ui.alert("There's no backup from " + want + ". Kept: " + dates.join(", ")); return; }
  let backup;
  try { backup = JSON.parse(readBackup(tabs[i])); } catch (e) { ui.alert("The backup from " + want + " can't be read. Try another day."); return; }
  const days = Object.keys(backup.days || {}).length;
  const pw = ui.prompt("Website password",
    "This replaces everything on " + SITE + " with the backup from " + want + " (" + days + " days).\\n" +
    "What's on the site now is backed up there first, so this can be undone in Settings → Backups & rollback.\\n\\n" +
    "Type the password you sign in to the site with:", ui.ButtonSet.OK_CANCEL);
  if (pw.getSelectedButton() !== ui.Button.OK) return;
  // with two-step sign-in on, the site also asks for a code from your authenticator (or a recovery code)
  const send = (code) => UrlFetchApp.fetch(SITE + "/api/restore", {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ password: pw.getResponseText(), code: code || undefined, backup: backup, link: LINK }),
  });
  let res;
  try { res = send(); } catch (e) {
    ui.alert("Couldn't reach " + SITE + " (" + e.message + "). If the site moved, put its new address in SITE at the top of the script.");
    return;
  }
  let body = null;
  try { body = JSON.parse(res.getContentText()); } catch (e) { body = null; }
  if (res.getResponseCode() === 401 && body && body.needsCode) {
    const code = ui.prompt("Two-step sign-in", "Type the 6-digit code from your authenticator app (or a recovery code):", ui.ButtonSet.OK_CANCEL);
    if (code.getSelectedButton() !== ui.Button.OK) return;
    try { res = send(code.getResponseText()); } catch (e) { ui.alert("Couldn't reach " + SITE + " (" + e.message + ")."); return; }
    try { body = JSON.parse(res.getContentText()); } catch (e) { body = null; }
  }
  if (res.getResponseCode() === 200 && body && body.ok) {
    ui.alert("Done — " + body.days + " days and " + body.items + " saved foods, meals and rewards are back on the site. Reload the site to see them.");
  } else {
    ui.alert("The site didn't accept it: " + (body && body.error ? body.error : "it answered " + res.getResponseCode()));
  }
}

/** The About tab: when it last worked, and how to restore. */
function status(ss, message, ok, vault) {
  let sh = ss.getSheetByName("About");
  if (!sh) {
    const blank = ss.getSheetByName("Sheet1");
    if (blank && blank.getLastRow() === 0) { blank.setName("About"); sh = blank; } else sh = ss.insertSheet("About", 0);
  }
  const now = new Date();
  const props = PropertiesService.getScriptProperties();
  if (ok && !vault) props.setProperty("lastOk", now.toISOString());
  if (!vault) props.setProperty("lastResult", (ok ? "✓ " : "✗ ") + message);
  const lastOk = props.getProperty("lastOk");
  const kept = backupTabs(ss).map((s) => s.getName().slice(PREFIX.length)).join(", ") || "none yet";
  const vaultOk = props.getProperty("vaultOk");
  const vaultKept = vaultTabs(ss).map((s) => s.getName().slice(VAULT.length)).join(", ") || "none yet";
  const rows = [
    ["Ash Health backup", ""],
    ["", ""],
    ["Last good backup", lastOk ? new Date(lastOk) : "Not yet"],
    ["Last run", now],
    ["Result", props.getProperty("lastResult") || (ok ? "✓ " : "✗ ") + message],
    ["Full backups kept", kept],
    ["Encrypted weekly copy", vaultOk ? new Date(vaultOk) : "Not yet"],
    ["Its result", props.getProperty("vaultResult") || "Not yet"],
    ["Encrypted copies kept", vaultKept],
    ["Site", SITE],
    ["", ""],
    ["Restore", "Ash Health menu → Restore a backup to the website… You'll need the site's password. The site saves what it has first, so a restore can be undone in Settings → Backups & rollback."],
    ["Tabs", "Days · Food diary · Lifts · Workouts · My foods · Meals · Settings are for reading. They're rewritten every night, so edits there don't change the site."],
    ["Runs", "Every night around 3am, and whenever you choose Ash Health → Back up now. The encrypted copy: every Sunday around 4am."],
    ["Encrypted copies", "Everything, sealed to your recovery kit before it leaves the site: Google can't read it. To recover: Ash Health → Download the encrypted copy, then follow the steps in your recovery kit."],
  ];
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  sh.getRange(1, 1).setFontWeight("bold").setFontSize(14);
  sh.getRange(3, 1, rows.length - 2, 1).setFontWeight("bold");
  sh.setColumnWidth(1, 170);
  sh.setColumnWidth(2, 640);
  sh.getRange(3, 2, rows.length - 2, 1).setWrap(true);
}
`;
}

/**
 * The script's appsscript.json, naming exactly what it needs — for when
 * Google still blocks it. timeZone sets when "around 3am" is.
 */
export function sheetManifest(timeZone = "America/New_York") {
  return JSON.stringify({
    timeZone,
    runtimeVersion: "V8",
    exceptionLogging: "STACKDRIVER",
    oauthScopes: [
      "https://www.googleapis.com/auth/spreadsheets.currentonly", // this sheet only
      "https://www.googleapis.com/auth/script.container.ui", // the Ash Health menu and its dialogs
      "https://www.googleapis.com/auth/script.external_request", // fetching from your site
      "https://www.googleapis.com/auth/script.scriptapp", // the nightly run
    ],
  }, null, 2);
}
