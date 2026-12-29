/* The Automation Center's logic: one honest status row for everything that
   runs on its own or connects Ash HQ to something outside it.

   Pure and Node-importable (tested in test/hqautomation.test.js). The view
   (automationview.js) gathers the facts; this decides what they mean.

   Rules:
   - Only real facts make a row "running": a sync that happened, a feed that
     answered, a backup that exists. Having a token isn't the same as syncing.
   - Something that was never set up says "Not set up" with what it would
     need; nothing pretends to be connected.
   - Actions are listed only when they work from here (the view checks the
     act exists); otherwise the row points to where it's configured.
   - Secrets never appear: tokens and links arrive masked from the server,
     and calendar addresses never reach the browser at all. */

const DAY = 86400000;

/** status: ok | attention | error | off | unset | manual | loading */
export const STATUS_TEXT = { ok: "Running", attention: "Needs attention", error: "Error", off: "Off", unset: "Not set up", manual: "Manual", loading: "Checking…" };

// times arrive as ISO strings or as { at } records (Apple Health syncs)
const iso = (v) => (typeof v === "string" ? v : typeof v?.at === "string" ? v.at : null);
const ageDays = (t, now) => (iso(t) ? (now - Date.parse(iso(t))) / DAY : null);
const latest = (...ts) => ts.map(iso).filter((t) => t && Number.isFinite(Date.parse(t))).sort().at(-1) || null;

export function appleHealthRow(x, now) {
  const tokens = x.tokens || [];
  const used = latest(x.lastSync, ...tokens.map((t) => t.lastSync || t.lastUsedAt));
  const age = ageDays(used, now);
  const has = tokens.length || x.envToken;
  const status = !has ? "unset" : !used ? "attention" : age > 2 ? "attention" : "ok";
  return {
    id: "apple", name: "Apple Health", ico: "health", dept: "health",
    source: "Health Auto Export on your iPhone, posting to this server",
    status,
    note: !has ? "No upload token yet." : !used ? "A token exists but nothing has arrived yet." : age > 2 ? `Nothing has arrived for ${Math.floor(age)} days. Check the export app on your phone.` : "",
    last: used ? { label: "Last data received", at: used } : null,
    permissions: "One way, in: weight, steps, sleep, workouts and other metrics you choose in the export app. An upload token can only send data; it can't read anything.",
    needs: has ? "" : "An upload token from Settings → Apple Health, pasted into the export app.",
    facts: [has ? `${tokens.length + (x.envToken ? 1 : 0)} upload token${tokens.length + (x.envToken ? 1 : 0) === 1 ? "" : "s"}` : null].filter(Boolean),
    actions: [{ label: "Upload tokens", href: "#/settings", jump: "sec-apple" }],
  };
}

export function calendarRow(x, now) {
  const feeds = x.feeds;
  if (feeds == null) return { id: "calendars", name: "Calendar subscriptions", ico: "calendar", dept: "time", source: "Secret iCal addresses (Google, Outlook, iCloud)", status: "loading", actions: [] };
  const on = feeds.filter((f) => f.enabled);
  const failing = on.filter((f) => f.lastError);
  const last = latest(...on.map((f) => f.lastOk));
  const status = !feeds.length ? "unset" : !on.length ? "off" : failing.length ? "error" : on.some((f) => !f.lastOk || ageDays(f.lastOk, now) > 1) ? "attention" : "ok";
  return {
    id: "calendars", name: "Calendar subscriptions", ico: "calendar", dept: "time",
    source: "Secret iCal addresses (Google, Outlook, iCloud), fetched every 3 hours",
    status,
    note: !feeds.length ? "No calendars subscribed." : !on.length ? "Every subscription is paused." : failing.length ? `${failing.length} of ${on.length} failed on the last try.` : status === "attention" ? "A subscription hasn't refreshed in over a day." : "",
    last: last ? { label: "Last refreshed", at: last } : null,
    permissions: "Read-only. Ash HQ downloads the events and never writes to your calendar; the addresses stay on the server and are never shown again.",
    needs: feeds.length ? "" : "Your calendar's secret iCal address (Google: Settings → your calendar → Integrate calendar).",
    facts: [feeds.length ? `${on.length} of ${feeds.length} on` : null, x.icsEvents ? `${x.icsEvents} events imported from .ics files (one-time copies)` : null].filter(Boolean),
    errors: failing.map((f) => `${f.name}: ${f.lastError}`),
    actions: [...(on.length ? [{ label: "Refresh now", act: "auto-cal-refresh" }] : []), { label: feeds.length ? "Manage calendars" : "Subscribe", act: "cf-open" }],
  };
}

export function calendarWriteRow() {
  return {
    id: "calwrite", name: "Writing to external calendars", ico: "calendar", dept: "time",
    source: "Google Calendar or Outlook, through their sign-in (OAuth)",
    status: "unset",
    note: "Not built. Events you add stay in Ash HQ.",
    permissions: "Would need your explicit consent to change events in your calendar.",
    needs: "Your go-ahead to register Ash HQ with Google or Microsoft and connect with your account.",
    actions: [],
  };
}

export function csvRow(x, now) {
  const imports = x.imports || [];
  const last = imports.at(-1) || null;
  return {
    id: "csv", name: "Bank statement imports", ico: "upload", dept: "wealth",
    source: "CSV files you download from your bank",
    status: imports.length ? "manual" : "unset",
    note: imports.length ? "" : "Nothing imported yet.",
    last: last ? { label: "Last import", at: last.at } : null,
    permissions: "Only the file you choose, read in your browser. Rules and saved column mappings make the next import of the same file type automatic.",
    needs: "",
    facts: [imports.length ? `${imports.length} import${imports.length === 1 ? "" : "s"}` : null, x.mappings ? `${x.mappings} saved column mapping${x.mappings === 1 ? "" : "s"}` : null, x.rules ? `${x.rules} categorisation rule${x.rules === 1 ? "" : "s"}` : null, last ? `${last.added ?? 0} added from ${last.file || "the last file"}` : null].filter(Boolean),
    actions: [{ label: "Import a CSV", act: "csv-open" }],
    ageDays: last ? ageDays(last.at, now) : null,
  };
}

export function bankRow(x) {
  // bankConns: the SimpleFIN connections there really are (Connections). The invented test bank never counts as connected.
  const live = (x.bankConns || []).filter((c) => !c.synthetic);
  const synth = (x.bankConns || []).length - live.length;
  const broken = live.filter((c) => c.status === "auth" || ["error", "auth", "permission"].includes(c.services?.finance?.status));
  const last = live.map((c) => c.services?.finance?.lastOk).filter(Boolean).sort().at(-1) || null;
  return {
    id: "banks", name: "Bank connections", ico: "wealth", dept: "wealth",
    source: live.length ? live.map((c) => c.name).join(", ") : "SimpleFIN Bridge (read-only)",
    status: !live.length ? "unset" : broken.length ? "attention" : "ok",
    note: live.length ? `${live.length === 1 ? "One connection" : `${live.length} connections`}${last ? `, last synced ${last.slice(0, 10)}` : ", not synced yet"}${broken.length ? ": one needs attention in Connections" : ""}.`
      : `Not connected${synth ? " (only the invented test bank is)" : ""}. Balances and transactions are what you record or import.`,
    permissions: "Read-only balances and transactions in, nothing out. Ash HQ never asks for your bank password.",
    needs: live.length ? "Nothing more. Choose where each new account goes in Connections." : "A SimpleFIN Bridge account (paid by you) and a setup token from it: see Get connected.",
    actions: live.length || synth ? [{ label: "Connections", href: "#/connections" }] : [],
  };
}

export function bizRow(x) {
  const n = x.bizCount || 0;
  return {
    id: "biz", name: "Business metrics (Specular)", ico: "trend", dept: "wealth",
    source: "Entered by hand or imported; Specular HQ itself stays separate",
    status: n ? "manual" : "unset",
    note: n ? "" : "No business metrics yet.",
    last: x.bizLast ? { label: "Latest period", text: x.bizLast } : null,
    permissions: "Only the figures you choose to bring in. Nothing connects to the business platform.",
    needs: "",
    facts: [n ? `${n} figure${n === 1 ? "" : "s"}` : null].filter(Boolean),
    actions: [{ label: "Add a figure", act: "hq-new", data: { kind: "bizmetric" } }],
  };
}

export function foodLookupRow(x) {
  const f = x.food || {};
  const names = [f.usda?.set ? "USDA (your key)" : "USDA (demo key)", f.fatsecret ? "FatSecret" : null, f.off ? "Open Food Facts" : null].filter(Boolean);
  return {
    id: "food", name: "Food lookup", ico: "health", dept: "health",
    source: names.join(", "),
    status: "ok",
    note: f.usda?.set ? "" : "The demo key works but is rate-limited; a free key of your own lifts that.",
    permissions: "Sends the food name or barcode you search for. Nothing else.",
    needs: f.usda?.set ? "" : "Optional: a free USDA key (Settings → Food lookup).",
    actions: [{ label: "Food lookup settings", href: "#/settings", jump: "sec-food" }],
  };
}

export function aiRow(x) {
  const on = !!x.ai?.set;
  return {
    id: "ai", name: "AI", ico: "mind", dept: "mind",
    source: on ? `Anthropic (${x.ai.source === "railway" ? "key set on Railway" : "key set in Settings"})` : "Anthropic, if you add a key",
    status: on ? "ok" : "off",
    note: on ? "Used only to read a food photo or description into calories and macros, when you ask." : "Off. Nothing is sent to an AI service.",
    permissions: "Food photos and descriptions only, one at a time when you press the button. Journals, decisions, finances and health history are never sent.",
    needs: on ? "" : "An Anthropic API key (paid per use), added in Settings → Food lookup.",
    actions: [{ label: "AI settings", href: "#/settings", jump: "sec-food" }],
  };
}

export function notifyRow(x, now) {
  const n = x.notify;
  if (n == null) return { id: "notify", name: "Notifications", ico: "bell", dept: "overview", source: "This site's own alerts, and push to devices you allow", status: "loading", actions: [] };
  const devices = n.push?.devices || [];
  const failing = devices.filter((d) => d.lastError && (!d.lastOk || d.lastError.at > d.lastOk));
  const cats = Object.values(n.settings?.categories || {});
  const anyOn = cats.some((m) => m !== "off");
  const lastPush = latest(...devices.map((d) => d.lastOk));
  return {
    id: "notify", name: "Notifications", ico: "bell", dept: "overview",
    source: "Alerts in the bell here; push to browsers and phones you allow",
    status: !anyOn ? "off" : failing.length ? "attention" : "ok",
    note: !anyOn ? "Every category is off." : devices.length ? "" : "Alerts collect in the bell; no device gets push notifications yet.",
    last: lastPush ? { label: "Last push delivered", at: lastPush } : x.notifyLatest ? { label: "Latest alert", at: x.notifyLatest } : null,
    permissions: "Push goes only to devices where you pressed Allow; private items are described discreetly. Nothing is emailed.",
    needs: devices.length ? "" : "Allow notifications on a device (Settings → Notifications).",
    facts: [`${devices.length} device${devices.length === 1 ? "" : "s"} for push`, n.settings?.quiet?.on ? `quiet ${n.settings.quiet.from}–${n.settings.quiet.to}` : null].filter(Boolean),
    errors: failing.map((d) => `A device stopped accepting pushes${d.lastError?.message ? `: ${d.lastError.message}` : ""}`),
    actions: [...(devices.length ? [{ label: "Send a test", act: "auto-push-test" }] : []), { label: "Notification settings", href: "#/settings", jump: "sec-notifications" }],
  };
}

export function remindersRow(x) {
  const r = x.notify?.settings?.reminders || {};
  const health = Object.entries(r).filter(([, v]) => v?.on).map(([k, v]) => `${{ meal: "Meals", weighIn: "Weigh-in", workout: "Workout", bedtime: "Bedtime" }[k] || k}${v.time ? ` ${v.time}` : v.before ? ` (${v.before} min before)` : ""}`);
  const mind = [x.mind?.journal ? `Journal ${x.mind.journal}` : null, x.mind?.meditate ? `Meditation ${x.mind.meditate}` : null].filter(Boolean);
  const all = [...health, ...mind, x.eventReminders ? `${x.eventReminders} event${x.eventReminders === 1 ? "" : "s"} with a reminder` : null, x.taskReminders ? `${x.taskReminders} task${x.taskReminders === 1 ? "" : "s"} with a reminder` : null].filter(Boolean);
  return {
    id: "reminders", name: "Reminders", ico: "timer", dept: "time",
    source: "Times you set on routines, events, tasks and the Mind department",
    status: all.length ? "ok" : "off",
    note: all.length ? "A reminder is skipped once the thing is already done that day." : "No reminders set.",
    permissions: "Delivered as notifications, inside quiet hours rules.",
    needs: "",
    facts: all,
    actions: [{ label: "Health reminders", href: "#/settings", jump: "sec-notifications" }, { label: "Mind reminders", href: "#/journal" }],
  };
}

export function backupRow(x, now) {
  const b = x.backup || {};
  const age = ageDays(b.lastAt, now);
  const late = b.everyHours && age != null && age * 24 > b.everyHours * 2 + 1;
  return {
    id: "backups", name: "Backups on the server", ico: "shield", dept: "overview",
    source: b.persistent === false ? "This server's disk (not persistent: lost on redeploy)" : "This server's database",
    status: !b.everyHours ? "off" : b.persistent === false || late || !b.lastAt ? "attention" : "ok",
    note: !b.everyHours ? "Automatic backups are off." : b.persistent === false ? "Backups live on temporary storage and won't survive a redeploy." : late ? "The last automatic backup is overdue." : !b.lastAt ? "No backup yet; the first one runs soon." : "",
    last: b.lastAt ? { label: "Last backup", at: b.lastAt } : null,
    next: b.nextAt ? { label: "Next", at: b.nextAt } : null,
    permissions: "Everything, including private groups: these never leave the server.",
    needs: "",
    facts: [b.everyHours ? `every ${b.everyHours === 24 ? "day" : `${b.everyHours} hours`}` : null, b.count != null ? `${b.count} kept` : null].filter(Boolean),
    actions: [{ label: "Back up now", act: "auto-backup-now" }, { label: "Backups", href: "#/settings", jump: "sec-backups" }],
  };
}

export function offsiteRow(x, now, groups = {}) {
  const links = x.backupLinks || [];
  const used = latest(...links.map((l) => l.lastUsedAt));
  const allowed = Object.keys(x.offsite || {}).filter((g) => x.offsite[g]);
  const age = ageDays(used, now);
  return {
    id: "offsite", name: "Off-site copies", ico: "upload", dept: "overview",
    source: "Backup links (for example the Google Sheet) that fetch a copy each night",
    status: !links.length ? "unset" : !used ? "attention" : age > 2 ? "attention" : "ok",
    note: !links.length ? "No copy is kept off this server." : !used ? "A link exists but nothing has fetched it yet." : age > 2 ? `Not fetched for ${Math.floor(age)} days.` : "",
    last: used ? { label: "Last fetched", at: used } : null,
    permissions: allowed.length ? `Includes ${allowed.map((g) => groups[g] || g).join(", ")} because you allowed it; other private groups are left out.` : "Private groups (journal, decisions, finance, relationships, travel) are left out.",
    needs: links.length ? "" : "A backup link from Settings → Backups, given to the Google Sheet or another service.",
    facts: [links.length ? `${links.length} link${links.length === 1 ? "" : "s"}` : null].filter(Boolean),
    actions: [{ label: "Backup links", href: "#/settings", jump: "sec-backups" }, { label: "Privacy", href: "#/settings", jump: "sec-hq" }],
  };
}

export function browserCopyRow(x, now) {
  const c = x.copy || {};
  return {
    id: "browsercopy", name: "Recovery copy in this browser", ico: "shield", dept: "overview",
    source: "This browser's own storage",
    status: c.on === false ? "off" : c.savedAt ? (ageDays(c.savedAt, now) > 7 ? "attention" : "ok") : "attention",
    note: c.on === false ? "Off for this account." : c.savedAt ? "" : "No copy in this browser yet; one is saved shortly after your next change.",
    last: c.savedAt ? { label: "Saved", at: c.savedAt } : null,
    permissions: "Stays in this browser. Groups you keep private are left out.",
    needs: "",
    actions: [{ label: "Recovery copies", href: "#/settings", jump: "sec-hq" }],
  };
}

/** Every row, grouped as the page shows them. */
export function automationGroups(x, now = Date.now(), groupLabels = {}) {
  return [
    { id: "in", ico: "pulse", title: "Coming in", sub: "Data that arrives without you typing it", rows: [appleHealthRow(x, now), calendarRow(x, now), csvRow(x, now), bankRow(x), bizRow(x), foodLookupRow(x)] },
    { id: "out", ico: "shield", title: "Going out", sub: "What leaves Ash HQ, and to where", rows: [notifyRow(x, now), offsiteRow(x, now, groupLabels), aiRow(x), calendarWriteRow()] },
    { id: "here", ico: "gear", title: "Running here", sub: "Jobs that run on their own", rows: [backupRow(x, now), remindersRow(x), browserCopyRow(x, now)] },
  ];
}

/** Counts for the summary line: running, needs attention (incl. errors), not set up / off. */
export function automationSummary(groups) {
  const rows = groups.flatMap((g) => g.rows);
  return {
    running: rows.filter((r) => r.status === "ok" || r.status === "manual").length,
    attention: rows.filter((r) => r.status === "attention" || r.status === "error").length,
    idle: rows.filter((r) => r.status === "off" || r.status === "unset").length,
    total: rows.length,
  };
}
