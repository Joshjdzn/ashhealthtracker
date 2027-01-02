/* ──────────────────────────────────────────────────────────────────────────
   Privacy & security (#/security), rebuilt in Sprint 06 as a control centre.

   Everything shown is a fact the server reported (GET /api/security): never a
   score, a badge or an all-clear. Where something isn't checked, it says so.

     - Your security setup: the guided steps (authenticator, recovery codes,
       an optional passkey, your devices, backups and encryption), each done
       or not by its real state.
     - Sign-in: password, two-step sign-in, recovery codes, passkeys.
     - Devices and recent activity (full pages: #/devices, #/security-log).
     - Encryption: the key, and what's encrypted by Ash HQ and what isn't.
     - What leaves the server: off-site copies, Ask Ash, connections.
     - Recommendations: only from facts, each with its reason.
     - Document files' own backup.

   Three kinds of protection, kept apart on purpose:
   - Encrypted by Ash HQ: sealed with the vault key before it reaches the
     database. A copy of the database alone can't read it.
   - Database access only: stored as it is. Anyone who can open the
     database (your Railway account, its connection address) can read it.
     Whether Railway encrypts its disks is Railway's to say, not checked here.
   - Sign-in: every page and API needs your sign-in (all of the above).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, plural, shortDate, skeleton } from "./kit.js";
import { R, H } from "./registry.js";
import { hqOf } from "./records.js";
import { passkeysSupported, createPasskey, passkeyErrorText } from "../webauthn.js";
import { eventText, eventIcon } from "./devicesview.js";

const S = { data: null, loading: false, at: 0, busy: null, events: null };
export function loadSecurity(force = false) {
  if (S.loading || (!force && S.data && Date.now() - S.at < 20_000)) return Promise.resolve(S.data);
  S.loading = true;
  const ev = H.api.secEvents().then((r) => { S.events = r.events.slice(0, 6); }).catch(() => { S.events = S.events || []; });
  return Promise.all([H.api.security().then((d) => { S.data = d; S.at = Date.now(); return d; }).catch((e) => { S.data = S.data || { error: e.message }; return S.data; }), ev])
    .then(([d]) => d)
    .finally(() => { S.loading = false; if (["security", "activate"].includes(H.ctx()?.page)) H.render(); });
}
export const securityCache = S;

const when = (iso) => (iso ? new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "");
const ago = (iso) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? "yesterday" : `${Math.round(m / 1440)} days ago`;
};
const pill = (cls, text) => `<span class="cn-pill ${cls}">${esc(text)}</span>`;

/* ── the guided setup ── */
function steps(d) {
  const a = d.auth, setup = a.setup || {};
  const list = [
    { id: "mfa", title: "Add an authenticator app", why: "Then a stolen password alone can't get in.", done: a.mfa.on, act: a.mfa.on ? "" : `<button type="button" class="btn primary sm" data-act="tfa-start">Set up</button>` },
    { id: "codes", title: "Save your recovery codes", why: "They get you in if your phone is lost.", done: a.mfa.on && !!setup.codesSavedAt && a.mfa.recoveryLeft > 0, lock: !a.mfa.on, act: !a.mfa.on ? "" : setup.codesSavedAt ? "" : `<button type="button" class="btn sm" data-act="sec-codes-saved">I've saved them</button><button type="button" class="linkbtn" data-act="tfa-codes">Make new codes</button>` },
    { id: "passkey", title: "Add a passkey", why: "Sign in with Face ID, Touch ID or your device's PIN.", optional: true, done: a.passkeys.length > 0, act: a.passkeys.length ? "" : passkeysSupported() ? `<button type="button" class="btn sm" data-act="pk-add">Add a passkey</button>` : `<span class="hint small">This browser can't make passkeys.</span>` },
    { id: "devices", title: "Check your signed-in devices", why: "Sign out anything you don't recognise.", done: !!setup.sessionsReviewedAt, act: setup.sessionsReviewedAt ? "" : `<a class="btn sm" href="#/devices">Review</a>` },
    { id: "backup", title: "Confirm backups and encryption", why: "Know what's protected, and keep a copy of TOKEN_KEY.", done: !!setup.backupCheckedAt, act: setup.backupCheckedAt ? "" : `<button type="button" class="btn sm" data-act="sec-scroll" data-to="sec-enc">Review</button>` },
  ];
  return list;
}
function setupCard(d) {
  const list = steps(d);
  const required = list.filter((s) => !s.optional);
  const done = required.filter((s) => s.done).length;
  const ready = done === required.length;
  return `<section class="card scx-setup" aria-labelledby="scx-setup-h">
    <div class="scx-sh"><div><h2 id="scx-setup-h" data-ico="shield">Your security setup</h2><p class="hint">${ready ? "Every step is done." : `${done} of ${required.length} steps done. Each takes a minute or two.`}</p></div>
      <div class="scx-meter" role="img" aria-label="${done} of ${required.length} steps done">${required.map((s) => `<i class="${s.done ? "on" : ""}"></i>`).join("")}</div></div>
    <ol class="scx-steps">${list.map((s, i) => `<li class="${s.done ? "done" : ""}${s.lock ? " lock" : ""}">
      <span class="scx-n" aria-hidden="true">${s.done ? icon("check") : i + 1}</span>
      <span class="scx-t"><b>${esc(s.title)}${s.optional ? ' <em class="scx-opt">optional</em>' : ""}</b><span>${s.done ? "Done" : s.lock ? "After the authenticator" : esc(s.why)}</span></span>
      <span class="scx-a">${s.done ? "" : s.act}</span></li>`).join("")}</ol>
    <div class="scx-ready ${ready ? "on" : ""}">${icon(ready ? "check" : "wallet")}<p>${ready
      ? "<b>Ready for a limited bank connection.</b> Start with one account in Connections, check what arrives, then add the rest."
      : "<b>Before connecting banks:</b> finish the steps above. Bank access stays read-only either way."}</p>${ready ? `<a class="btn sm" href="#/connections">Connections</a>` : ""}</div>
  </section>`;
}

/* ── sign-in ── */
function signinCard(d) {
  const a = d.auth;
  const pw = a.password;
  const pwText = pw.source === "settings" ? `Set in Ash HQ${pw.updatedAt ? ` on ${when(pw.updatedAt)}` : ""}, stored as a scrypt hash${pw.strong ? "" : " (upgraded to stronger settings at your next sign-in)"}.` : pw.source === "railway" ? "Using APP_PASSWORD from Railway. Setting one in Settings keeps only a hash and stops the Railway value working." : "No password: anyone who can open this page can use it.";
  const m = a.mfa;
  const pks = a.passkeys;
  return `<section class="card scx-signin">
    <h2 data-ico="key">Sign-in</h2>
    <div class="scx-rows">
      <div class="scx-row"><span class="scx-ri">${icon("lock")}</span><div><b>Password</b><p>${esc(pwText)}</p></div><a class="btn sm ghost" href="#/settings?s=security">Change</a></div>
      <div class="scx-row"><span class="scx-ri ${m.on ? "ok" : ""}">${icon("shield")}</span><div><b>Two-step sign-in ${m.on ? pill("ok", "On") : pill("warn", "Off")}</b><p>${m.on ? `Since ${when(m.enabledAt)}${m.replacedAt ? `, authenticator replaced ${when(m.replacedAt)}` : ""}. Signing in needs your password and a code (or a passkey).` : "Signing in needs only your password. Add an authenticator app: Google Authenticator, Microsoft Authenticator, 1Password, iCloud Passwords and others all work."}</p></div>
        <span class="scx-ra">${m.on ? `<button type="button" class="btn sm ghost" data-act="tfa-start">Replace</button><button type="button" class="btn sm ghost danger" data-act="tfa-off">Turn off</button>` : `<button type="button" class="btn sm primary" data-act="tfa-start">Set up</button>`}</span></div>
      ${m.on ? `<div class="scx-row"><span class="scx-ri ${m.recoveryLeft <= 3 ? "warn" : ""}">${icon("history")}</span><div><b>Recovery codes</b><p>${m.recoveryLeft} of ${m.recoveryTotal} left${m.recoveryAt ? `, made ${when(m.recoveryAt)}` : ""}. Each works once if your phone is lost.${m.recoveryLeft <= 3 ? " Make new ones soon." : ""}</p></div><button type="button" class="btn sm ghost" data-act="tfa-codes">Make new codes</button></div>` : ""}
      <div class="scx-row scx-pkrow"><span class="scx-ri ${pks.length ? "ok" : ""}">${icon("spark")}</span><div><b>Passkeys ${pks.length ? pill("ok", String(pks.length)) : ""}</b><p>${pks.length ? "Sign in with Face ID, Touch ID, Windows Hello or a security key. Each can sign in on its own." : "Optional. A passkey signs in with your face, fingerprint or device PIN, and can't be phished."}</p>
        ${pks.length ? `<ul class="pkx-list">${pks.map((p) => `<li><span class="pkx-n">${esc(p.name)}</span><span class="pkx-m">${p.synced ? "synced across your devices" : "this device only"} · added ${when(p.createdAt)}${p.lastUsedAt ? ` · used ${ago(p.lastUsedAt)}` : ""}</span><span class="pkx-a"><button type="button" class="linkbtn" data-act="pk-rename" data-id="${esc(p.id)}" data-name="${esc(p.name)}">Rename</button><button type="button" class="linkbtn danger" data-act="pk-remove" data-id="${esc(p.id)}" data-name="${esc(p.name)}">Remove</button></span></li>`).join("")}</ul>` : ""}</div>
        ${passkeysSupported() ? `<button type="button" class="btn sm ${pks.length ? "ghost" : ""}" data-act="pk-add">${icon("plus")}<span>Add a passkey</span></button>` : `<span class="hint small">Not in this browser</span>`}</div>
    </div>
    ${a.legacy.open ? `<p class="hint small scx-legacy">Devices signed in before this update keep working until ${when(a.legacy.until)} (or until two-step sign-in is on). <button type="button" class="linkbtn" data-act="sec-legacy-close">End that now</button></p>` : ""}
  </section>`;
}

function devicesCard(d) {
  const n = d.auth.sessions.active;
  return `<section class="card scx-dev">
    <h2 data-ico="layout">Devices &amp; sessions</h2>
    <p class="scx-big"><b>${n}</b> <span>signed-in session${n === 1 ? "" : "s"}</span></p>
    <p class="hint small">Sessions end after ${d.auth.policy.lifetimeDays} day${d.auth.policy.lifetimeDays === 1 ? "" : "s"}, or ${idleText(d.auth.policy.idleHours)} without use. Signing one out takes effect on the server at once.</p>
    <div class="scx-acts"><a class="btn sm" href="#/devices">Manage devices</a><button type="button" class="btn sm ghost" data-act="sec-end-others">Sign out all others</button></div>
  </section>`;
}
export const idleText = (h) => (h < 24 ? `${h} hour${h === 1 ? "" : "s"}` : h % 168 === 0 ? `${h / 168} week${h === 168 ? "" : "s"}` : `${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? "" : "s"}`);

function activityCard() {
  const ev = S.events;
  return `<section class="card scx-act">
    <div class="cardhead"><h2 data-ico="history">Recent security activity</h2><a class="linkbtn" href="#/security-log">See all</a></div>
    ${ev == null ? skeleton({ rows: 3, label: "Loading recent activity" }) : ev.length ? `<ul class="slg-list compact">${ev.map((e) => `<li><span class="slg-i ${eventIcon(e).cls}">${icon(eventIcon(e).ico)}</span><span class="slg-t"><b>${esc(eventText(e))}</b><span>${esc([e.device, ago(e.at)].filter(Boolean).join(" · "))}</span></span></li>`).join("")}</ul>` : `<p class="hint">Nothing recorded yet. Sign-ins, sign-outs and security changes appear here.</p>`}
  </section>`;
}

/* ── encryption ── */
const ENC = "Encrypted by Ash HQ", DB = "Database access only";
function rows(d) {
  const recs = d.records?.on ? ENC : DB;
  const snaps = d.records?.on ? "Encrypted backups (since switched on)" : "Yes";
  return [
    ["Connection credentials (Google tokens, SimpleFIN access)", ENC, "Never", "Never"],
    ["Two-step sign-in secret, recovery codes, passkeys", `${ENC} (codes as hashes)`, "Never", "Never"],
    ["Secret calendar addresses", ENC, "Never: re-add after a restore", "Never"],
    ["Email messages and conversations", `${ENC} (search uses keyed tokens, not words)`, "No: synced again from Gmail", "Never"],
    ["Drafts written here, and send receipts", ENC, "No", "Never"],
    ["Document files", ENC, "In the documents archive below", "Never"],
    ["Automation history, Ask Ash record, security log", ENC, "No", "Never"],
    ["Money: accounts, transactions, holdings", recs, snaps, "Only if you allow it"],
    ["Calendar events, including Google's", recs, snaps, "Only if you allow it"],
    ["Journal, decisions, people, trips, documents' details", recs, snaps, "Only if you allow it (identity documents never)"],
    ["Health logs and progress photos", recs, snaps, "Health logs yes; photos never"],
    ["Tasks, goals and everything else", recs, snaps, "Yes"],
  ];
}
function keyCard(d) {
  const k = d.key;
  const where = k.dedicated ? "a dedicated key, TOKEN_KEY, set on Railway" : k.source === "SESSION_SECRET" ? "the session secret set on Railway (shared with sign-in)" : "a key kept in the database itself";
  const state = k.state === "changed" ? ["bad", "The key changed"] : !k.dedicated ? ["warn", k.outsideDb ? "No dedicated key" : "Key stored with the data"] : d.migration.pending ? ["warn", "Moving to the dedicated key"] : ["ok", "Dedicated key in use"];
  return `<section class="card sec-key" id="sec-enc">
    <h2 data-ico="lock">Encryption key</h2>
    <div class="sec-head"><div><p>${pill(state[0], state[1])} Sealed data uses ${esc(where)}. Key fingerprint <code>${esc(k.id)}</code> (it names the key without revealing it).</p></div></div>
    ${k.state === "changed" ? `<div class="sec-alert"><p><b>Data sealed with the previous key can't be opened.</b> This happens when TOKEN_KEY is changed or deleted. Putting the previous value back on Railway restores everything. If it's lost, Google and bank connections need reconnecting, and email is synced again on its own. Document files sealed with the old key stay unreadable (they aren't deleted, in case the key turns up), so restore them from a documents archive.</p>
      <button type="button" class="btn danger" data-act="sec-reset">The old key is gone: start fresh with this one</button></div>` : ""}
    ${!k.dedicated ? `<div class="sec-steps"><p>${k.outsideDb ? "Your encryption key comes from the session secret. A dedicated key is better: it can't be confused with sign-in, and it's what identity documents require." : "<b>Right now the key is derived from a secret stored in the same database.</b> A copy of the database would hold both the lock and the key. Set a dedicated key:"}</p>
      <ol><li>On Railway, open your Ash HQ service → <b>Variables</b> → <b>New variable</b>.</li><li>Name: <code>TOKEN_KEY</code>. Value: a long random string. On a Mac or Linux terminal, <code>openssl rand -base64 48</code> makes one. Save a copy in your password manager first.</li><li>Railway redeploys. Ash HQ moves everything already sealed to the new key on its own.</li></ol>
      <p class="hint small">Never paste the key anywhere else, including here or into a chat.</p></div>` : ""}
    ${k.dedicated && d.migration.pending ? `<p class="hint">${plural(d.migration.pending, "item")} still use the previous key or aren't sealed yet. They're moved automatically after each start. <button type="button" class="linkbtn" data-act="sec-rekey"${S.busy ? " disabled" : ""}>${S.busy === "rekey" ? "Moving…" : "Move them now"}</button></p>` : ""}
    ${d.migration.unreadable ? `<p class="hint warnline">${plural(d.migration.unreadable, "sealed item")} couldn't be opened with the current key.</p>` : ""}
    <p class="hint small">Keep a copy of TOKEN_KEY in your password manager and don't change it: with a different key nothing sealed before can be read.${d.records?.on ? " Your records are encrypted with it too, so the key is also what restores them from this server's backups." : " Your records (money, calendar, journal, health) don't depend on it yet."}</p>
    ${d.auth.setup?.backupCheckedAt ? `<p class="hint small">${icon("check")} You confirmed this on ${when(d.auth.setup.backupCheckedAt)}.</p>` : `<div class="scx-confirm"><button type="button" class="btn sm" data-act="sec-backup-ok">I've saved TOKEN_KEY and checked my backups</button></div>`}
  </section>`;
}
function tableCard(d) {
  return `<section class="card sec-table">
    <h2 data-ico="list">What protects what</h2>
    <p class="hint">Everything needs your sign-in. On top of that, some information is encrypted by Ash HQ before it's stored, so a copy of the database alone can't read it. The rest is readable by anyone with access to the database itself (your Railway account or its connection address). Whether Railway encrypts its disks is Railway's to say: that isn't checked here. Encryption inside the app doesn't protect against someone who controls the running server itself.</p>
    <div class="sec-rows" role="table" aria-label="Protection by kind of information">
      <div class="sec-row sec-th" role="row"><span role="columnheader">Information</span><span role="columnheader">Protection</span><span role="columnheader">In your backups</span><span role="columnheader">Off-site copy</span></div>
      ${rows(d).map(([w, p, b, o]) => `<div class="sec-row" role="row"><span role="cell"><b>${esc(w)}</b></span><span role="cell"><i class="sec-tag ${p.startsWith(ENC) ? "enc" : "db"}">${icon(p.startsWith(ENC) ? "lock" : "grid")}${esc(p)}</i></span><span role="cell" data-l="Backups">${esc(b)}</span><span role="cell" data-l="Off-site">${esc(o)}</span></div>`).join("")}
    </div>
  </section>`;
}

/* ── records encryption and backups (Sprint 06) ── */
function recordsCard(d) {
  const r = d.records || {};
  if (r.error) return `<section class="card" id="sec-records"><h2 data-ico="lock">Encrypt your records</h2><p class="ix-err">${esc(r.error)}</p></section>`;
  const c = r.counts || {};
  const job = r.job;
  const state = r.on ? (job?.state === "running" ? ["warn", "Encrypting"] : r.plain ? ["warn", "Partly encrypted"] : ["ok", "On"]) : job?.state === "running" ? ["warn", "Interrupted"] : ["", "Off"];
  return `<section class="card scx-rec" id="sec-records">
    <h2 data-ico="lock">Encrypt your records ${pill(state[0] || "", state[1])}</h2>
    ${r.on ? `<p>Your records, days, personal settings and progress photos are stored encrypted${r.since ? ` (since ${when(r.since)})` : ""}. A copy of the database alone can't read them. New backups are encrypted too.</p>
      <div class="scx-nums"><span><b>${(c.items?.sealed || 0) + (c.days?.sealed || 0) + (c.meta?.sealed || 0)}</b> values encrypted</span><span><b>${c.photos?.sealed || 0}</b> photos</span><span><b>${r.plain || 0}</b> still plain</span>${r.unreadable ? `<span class="bad"><b>${r.unreadable}</b> won't open</span>` : ""}</div>
      ${job?.verify ? `<p class="hint small">${icon(job.state === "done" ? "check" : "alert")} Last run ${esc(job.state === "done" ? "finished and checked" : "needs attention")} ${when(job.finishedAt)}: ${job.verify.ok ? "every record that was there is still there" : `${job.verify.missing?.length || 0} missing`}${job.problems?.length ? `, ${job.problems.length} left plain (couldn't be checked)` : ""}.${r.backupId ? " The backup taken first is kept for good." : ""}</p>` : ""}
      ${r.unreadable ? `<p class="sec-alert">${plural(r.unreadable, "encrypted value")} can't be opened with the current key. They're left exactly as stored. Putting the previous TOKEN_KEY back on Railway brings them back.</p>` : ""}
      ${r.plain && !r.running ? `<button type="button" class="btn sm" data-act="rec-run">Finish encrypting</button>` : ""}
      <p class="hint small">Want them plain again? <button type="button" class="linkbtn" data-act="rec-off">Decrypt my records</button></p>`
    : `<p>Today your money, journal, calendar, people, trips and health logs are readable by anyone who can open the database (your Railway account, or a leaked database address). Encrypting them means a copy of the database alone shows only scrambled values.</p>
      <ul class="scx-facts">
        <li>${icon("check")} Everything keeps working: search, charts, the briefing, backups, exports.</li>
        <li>${icon("check")} A backup is taken first and kept for good; each value is checked after it's encrypted; nothing is deleted.</li>
        <li>${icon("alert")} This server's copies then need TOKEN_KEY. Keep it in your password manager: without it they can't be read. Your downloaded exports and the off-site copy stay readable without it.</li>
        <li>${icon("help")} Still readable: each record's kind, id and update time, dates, and how many there are.</li>
      </ul>
      ${r.canStart ? `<button type="button" class="btn primary" data-act="rec-start">Encrypt my records…</button>` : `<p class="hint warnline">${esc(r.why || "Not available")}</p>`}
      <p class="hint small">${(r.plain || 0).toLocaleString()} values are stored plain right now.</p>`}
  </section>`;
}
function backupsCard(d) {
  const b = d.backups || { total: 0 };
  const on = !!d.records?.on;
  return `<section class="card scx-bk" id="sec-backups-sec">
    <h2 data-ico="history">Backups</h2>
    <div class="scx-nums"><span><b>${b.total}</b> kept</span><span><b>${b.encrypted}</b> encrypted</span><span><b>${b.checked}</b> with a checksum</span>${b.protected ? `<span><b>${b.protected}</b> kept for good</span>` : ""}</div>
    <p class="hint small">Each new backup has a checksum, so a damaged one is refused instead of restored. ${on ? "New backups are encrypted." : "Backups are encrypted once your records are."} Older backups ${b.total - b.encrypted ? `(${b.total - b.encrypted} not encrypted) stay as they were until you choose otherwise` : "are all encrypted"}; none are deleted except by the usual thinning-out.</p>
    ${S.verify ? `<ul class="scx-checks">${S.verify.checks.map((c) => `<li class="${c.ok ? "ok" : "bad"}">${icon(c.ok ? "check" : "alert")}<span><b>${esc(c.name)}</b> ${esc(c.detail)}</span></li>`).join("")}</ul>` : ""}
    <div class="scx-acts">
      <button type="button" class="btn sm" data-act="bk-verify-latest"${S.busy === "verify" || !b.total ? " disabled" : ""}>${S.busy === "verify" ? "Checking…" : "Verify the latest backup"}</button>
      ${on && b.total > b.encrypted ? `<button type="button" class="btn sm" data-act="bk-seal-older"${S.busy === "seal" ? " disabled" : ""}>${S.busy === "seal" ? "Encrypting…" : "Encrypt older backups"}</button>` : ""}
      <button type="button" class="btn sm ghost" data-act="export-sealed">Download an encrypted copy</button>
      <a class="btn sm ghost" href="#/settings?s=backups">All backups</a>
    </div>
    <p class="hint small">Verify checks the checksum, opens it, checks its contents, and restores it into a separate temporary store to make sure it comes back the same. Your data isn't touched.</p>
  </section>`;
}
R.acts["bk-verify-latest"] = async () => {
  S.busy = "verify"; H.render();
  try {
    const list = (await H.api.backups()).snapshots || [];
    S.verify = list[0] ? await H.api.verifyBackup(list[0].id) : { ok: false, checks: [{ name: "backups", ok: false, detail: "None yet" }] };
  } catch (e) { H.toast(e.message); }
  S.busy = null; H.render();
  return false;
};
R.acts["bk-seal-older"] = () => {
  if (!confirm("Encrypt the backups that aren't encrypted yet?\n\nEach one is encrypted in place and checked; none are deleted. Afterwards they open only with TOKEN_KEY.")) return false;
  S.busy = "seal"; H.render();
  H.api.sealOlderBackups().then((r) => H.toast(`${plural(r.sealed, "backup")} encrypted${r.failed.length ? `, ${r.failed.length} left as they were` : ""}`)).catch((e) => { if (!e.cancelled) H.toast(e.message); })
    .finally(() => { S.busy = null; refresh(); });
  return false;
};
R.acts["rec-start"] = () => { Object.assign(RE, { step: "confirm", result: null, error: "" }); H.openPanel({ kind: "recenc" }); return false; };
R.acts["rec-run"] = () => runEncrypt();
R.acts["rec-off"] = () => {
  if (!confirm("Decrypt your records?\n\nEverything goes back to being stored plain (each value checked). Backups already encrypted stay encrypted and still open with TOKEN_KEY.")) return false;
  H.api.recordsDecrypt().then((r) => H.toast(r.job.state === "decrypted" ? "Records are stored plain again" : "Decrypted, with some items needing attention")).catch((e) => { if (!e.cancelled) H.toast(e.message); }).finally(refresh);
  return false;
};
const RE = { step: "confirm", result: null, error: "" };
function runEncrypt() {
  RE.step = "running"; H.refreshPanel();
  H.api.recordsEncrypt().then((r) => { RE.result = r; RE.step = "done"; }).catch((e) => { RE.error = e.cancelled ? "" : e.message; RE.step = e.cancelled ? "confirm" : "error"; })
    .finally(() => { H.refreshPanel(); refresh(); });
  return false;
}
R.acts["rec-go"] = () => {
  const a = document.querySelector("[data-rec-key]")?.checked, b = document.querySelector("[data-rec-understand]")?.checked;
  if (!a || !b) { RE.error = "Tick both boxes first."; H.refreshPanel(); return false; }
  RE.error = "";
  return runEncrypt();
};
R.panels.recenc = () => {
  const head = `<header><div><div class="eyebrow">Privacy &amp; security</div><h2>Encrypt your records</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>`;
  if (RE.step === "running") return `<div class="qk tfa">${head}<div class="scx-run" role="status"><span class="scx-spin" aria-hidden="true"></span><p>Taking a backup, then encrypting and checking every value. This usually takes a few seconds.</p></div></div>`;
  if (RE.step === "done") {
    const j = RE.result?.job || {}, st = RE.result?.status || {};
    return `<div class="qk tfa">${head}<div class="scx-done">${icon(j.state === "done" ? "check" : "alert")}<p><b>${j.state === "done" ? "Your records are encrypted." : "Encrypted, with something to look at."}</b></p></div>
      <ul class="scx-checks">
        <li class="ok">${icon("check")}<span><b>Backup first</b> taken and kept for good</span></li>
        <li class="ok">${icon("check")}<span><b>Encrypted and checked</b> ${(j.done?.items || 0)} records, ${(j.done?.days || 0)} days, ${(j.done?.meta || 0)} settings, ${(j.done?.photos || 0)} photos</span></li>
        <li class="${j.verify?.ok ? "ok" : "bad"}">${icon(j.verify?.ok ? "check" : "alert")}<span><b>Nothing missing</b> ${j.verify?.ok ? "every record that was there is still there" : `${j.verify?.missing?.length || 0} not found: see the status page`}</span></li>
        <li class="${st.plain ? "bad" : "ok"}">${icon(st.plain ? "alert" : "check")}<span><b>Nothing left plain</b> ${st.plain ? `${st.plain} values couldn't be checked and were left as they were` : "every value is encrypted"}</span></li>
      </ul>
      <p class="hint small">Older backups aren't encrypted yet: you can do that from the Backups card.</p>
      <div class="formfoot"><button type="button" class="btn primary" data-close>Done</button></div></div>`;
  }
  return `<div class="qk tfa">${head}
    <p class="hint">Before starting, make sure of two things:</p>
    ${RE.error ? `<p class="rau-err" role="alert">${esc(RE.error)}</p>` : ""}
    <label class="hq-check tfa-saved"><input type="checkbox" data-rec-key> <span><b>I have a copy of TOKEN_KEY</b><em>In my password manager, not only on Railway. Without it this server's records can't be read.</em></span></label>
    <label class="hq-check tfa-saved"><input type="checkbox" data-rec-understand> <span><b>I understand what stays readable</b><em>Downloaded exports and the off-site copy stay readable without the key; this server's copies won't be.</em></span></label>
    <p class="hint small">A backup is taken first and kept for good. You can decrypt again at any time.</p>
    <div class="formfoot"><button type="button" class="btn" data-close>Not now</button><button type="button" class="btn primary" data-act="rec-go">Encrypt now</button></div></div>`;
};

/* ── what leaves the server ── */
const GROUP_NAMES = { journal: "Journal", decisions: "Private decisions", finance: "Money", relationships: "People", travel: "Trips", calendar: "Calendars", documents: "Documents' details" };
function outCard(ctx) {
  const hq = hqOf(ctx.state);
  const off = Object.entries(hq.privacy?.offsite || {}).filter(([, v]) => v).map(([g]) => GROUP_NAMES[g] || g);
  const ai = hq.ai || {};
  const allowed = Object.entries(ai.allow || {}).filter(([, v]) => v).map(([c]) => c);
  return `<section class="card scx-out">
    <h2 data-ico="upload">What leaves the server</h2>
    <ul class="scx-out-l">
      <li><span class="scx-ri ${off.length ? "warn" : "ok"}">${icon("history")}</span><div><b>Off-site copies</b><p>${off.length ? `The Google Sheet and backup link include: ${esc(off.join(", "))}.` : "The Google Sheet and backup link leave out journal, private decisions, money, people, trips, calendars and documents."}</p></div><a class="linkbtn" href="#/settings?s=hq">Change</a></li>
      <li><span class="scx-ri ${ai.on ? "warn" : "ok"}">${icon("spark")}</span><div><b>Ask Ash</b><p>${ai.on ? `On. It may see: ${allowed.length ? esc(allowed.join(", ")) : "nothing yet"}. Never journal entries, health logs, document files or anything private.` : "Off: nothing is sent to an AI service."}</p></div><a class="linkbtn" href="#/ask">Change</a></li>
      <li><span class="scx-ri">${icon("link")}</span><div><b>Connections</b><p>Each outside account, what it may do, and how to remove it.</p></div><a class="linkbtn" href="#/connections">Review</a></li>
    </ul>
  </section>`;
}

/* ── recommendations: facts only, each with its reason ── */
function recommendations(d, ctx) {
  const a = d.auth, out = [];
  if (!a.mfa.on) out.push(["Turn on two-step sign-in", "Right now your password alone signs in.", `<button type="button" class="btn sm primary" data-act="tfa-start">Set up</button>`]);
  if (a.mfa.on && a.mfa.recoveryLeft <= 3) out.push(["Make new recovery codes", `Only ${a.mfa.recoveryLeft} left.`, `<button type="button" class="btn sm" data-act="tfa-codes">Make new codes</button>`]);
  if (a.password.source === "railway") out.push(["Set your password in Ash HQ", "It's stored only as a hash there, and the plain value in Railway stops working.", `<a class="btn sm" href="#/settings?s=security">Set password</a>`]);
  if (!d.key.dedicated) out.push(["Add a dedicated encryption key", "TOKEN_KEY keeps the key outside the database.", `<button type="button" class="btn sm" data-act="sec-scroll" data-to="sec-enc">How</button>`]);
  if (a.legacy.open && a.mfa.on === false) out.push(["End older sign-ins", "Cookies from before this update still work for a few days.", `<button type="button" class="btn sm" data-act="sec-legacy-close">End now</button>`]);
  if (d.records && !d.records.on && d.key.dedicated) out.push(["Encrypt your records", "Money, journal, calendar and health records are readable in the database today.", `<button type="button" class="btn sm" data-act="sec-scroll" data-to="sec-records">Review</button>`]);
  if (d.migration.unreadable) out.push(["Some sealed items can't be opened", `${d.migration.unreadable} with the current key: see Encryption key.`, ""]);
  const hq = hqOf(ctx.state);
  if (Object.values(hq.privacy?.offsite || {}).some(Boolean)) out.push(["Off-site copies include private groups", "You allowed some in Settings. That's your call; this is a reminder.", `<a class="btn sm" href="#/settings?s=hq">Review</a>`]);
  return `<section class="card scx-recs">
    <h2 data-ico="bulb">Recommendations</h2>
    ${out.length ? `<ul class="scx-rec-l">${out.map(([t, w, act]) => `<li><div><b>${esc(t)}</b><p>${esc(w)}</p></div>${act}</li>`).join("")}</ul>` : `<p class="hint">Nothing outstanding from what Ash HQ can check. That isn't a guarantee: keep your Google, Railway and email accounts protected with their own two-step sign-in too.</p>`}
  </section>`;
}

function docsCard(d) {
  const n = d.documents.count, miss = d.documents.missing;
  return `<section class="card sec-docs">
    <h2 data-ico="camera">Document files</h2>
    <div class="sec-head"><div><p>${n ? `${plural(n, "file")} stored, encrypted.` : "No document files stored yet."} Your backups hold each document's details; the files themselves are backed up here.</p></div></div>
    ${miss ? `<p class="sec-alert">${plural(miss, "document")} ${miss === 1 ? "has" : "have"} details but no file (a backup was restored without its files). Restore them from a documents archive.</p>` : ""}
    <div class="sec-acts">
      <label class="hq-check"><input type="checkbox" data-sec-identity> <span><b>Include identity documents</b><em>Passports, licences, ID cards. The archive isn't encrypted, so keep it somewhere private.</em></span></label>
      <a class="btn" href="/api/docs/archive" data-sec-archive download>${icon("upload")}<span>Download all files (.zip)</span></a>
      <label class="btn">${icon("history")}<span>${S.busy === "restore" ? "Restoring…" : "Restore files from an archive"}</span><input type="file" accept=".zip,application/zip" data-sec-restore hidden></label>
    </div>
    <p class="hint small">Downloading asks you to confirm it's you. Restoring checks each file against the fingerprint recorded when it was archived, encrypts it with the current key and keeps files that are already here.</p>
  </section>`;
}

R.pages.security = {
  title: "Privacy & security",
  render: (ctx) => {
    const head = header(ctx, { title: "Privacy & security", sub: "How you sign in, which devices are signed in, what's encrypted, and what leaves the server." });
    const d = S.data;
    if (!d) return `${head}<section class="card">${skeleton({ lines: 4, label: "Checking" })}</section>`;
    if (d.error) return `${head}<section class="card"><p class="ix-err">${esc(d.error)}</p></section>`;
    const recovered = ctx.params?.recovery === "used" ? `<div class="card scx-alert" role="status">${icon("alert")}<p><b>You signed in with a recovery code.</b> ${d.auth.mfa.recoveryLeft} left. If you lost your phone, replace your authenticator below and make new codes.</p></div>` : "";
    const broken = d.auth.broken ? `<div class="card scx-alert bad" role="alert">${icon("alert")}<p><b>The security settings couldn't be read, so new sign-ins are paused.</b> This device stays signed in. If TOKEN_KEY was changed on Railway, put the previous value back; otherwise follow the recovery guide (SECURITY_RESET).</p></div>` : "";
    return `${head}${broken}${recovered}<div class="scx">
      ${d.auth.open ? `<section class="card scx-alert">${icon("alert")}<p><b>No password is set</b>, so sign-in, two-step sign-in and passkeys don't apply. Set a password in Settings first.</p></section>` : setupCard(d)}
      <div class="scx-grid">
        <div class="scx-col">${d.auth.open ? "" : signinCard(d)}${recommendations(d, ctx)}${outCard(ctx)}</div>
        <div class="scx-col">${d.auth.open ? "" : devicesCard(d)}${activityCard()}${keyCard(d)}</div>
      </div>
      <div class="scx-grid">${recordsCard(d)}${backupsCard(d)}</div>
      ${tableCard(d)}${docsCard(d)}
    </div>`;
  },
  mount: () => { loadSecurity(); },
};

/* ── actions ── */
const refresh = () => loadSecurity(true);
R.acts["sec-scroll"] = (el) => { document.getElementById(el.dataset.to)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); return false; };
R.acts["sec-codes-saved"] = () => { H.api.secSetup({ codesSaved: true }).then(refresh).catch((e) => H.toast(e.message)); return false; };
R.acts["sec-backup-ok"] = () => { H.api.secSetup({ backupChecked: true }).then(() => { H.toast("Noted"); refresh(); }).catch((e) => H.toast(e.message)); return false; };
R.acts["sec-legacy-close"] = () => { H.api.secLegacyClose().then(() => { H.toast("Older sign-ins no longer work"); refresh(); }).catch((e) => H.toast(e.message)); return false; };
R.acts["sec-end-others"] = () => {
  if (!confirm("Sign out every other device?\n\nThis browser stays signed in (with a fresh cookie). The others need to sign in again.")) return false;
  H.api.secEndOthers().then((r) => { H.toast(r.count ? `${plural(r.count, "session")} signed out` : "No other sessions were signed in"); refresh(); }).catch((e) => H.toast(e.message));
  return false;
};
R.acts["sec-rekey"] = () => {
  S.busy = "rekey"; H.render();
  H.api.securityRekey().then((r) => H.toast(r.pending ? `${plural(r.pending, "item")} still waiting` : "Everything uses the current key")).catch((e) => H.toast(e.message))
    .finally(() => { S.busy = null; refresh(); });
  return false;
};
R.acts["sec-reset"] = () => {
  if (!confirm("Start fresh with the current key?\n\nNothing is deleted. Google and bank connections will ask to be reconnected, email syncs again, and document files sealed with the old key stay unreadable until restored from an archive.")) return false;
  H.api.securityReset().then(() => { H.toast("Started fresh with the current key. Reconnect your accounts in Connections."); refresh(); }).catch((e) => H.toast(e.message));
  return false;
};

/* ── the authenticator setup (a panel: scan → code → recovery codes) ── */
const E = { step: "scan", data: null, codes: null, error: "", busy: false, showKey: false, replacing: false };
R.acts["tfa-start"] = () => {
  Object.assign(E, { step: "scan", data: null, codes: null, error: "", busy: true, showKey: false });
  H.openPanel({ kind: "tfa" });
  H.api.secMfaStart().then((d) => { E.data = d; E.replacing = d.replacing; }).catch((e) => { if (e.cancelled) { H.closePanel(); return; } E.error = e.message; })
    .finally(() => { E.busy = false; H.refreshPanel(); });
  return false;
};
R.acts["tfa-next"] = () => { E.step = "code"; E.error = ""; H.refreshPanel(); setTimeout(() => document.querySelector("[data-tfa-code]")?.focus(), 30); return false; };
R.acts["tfa-back"] = () => { E.step = "scan"; E.error = ""; H.refreshPanel(); return false; };
R.acts["tfa-key"] = () => { E.showKey = !E.showKey; H.refreshPanel(); return false; };
R.acts["tfa-copy"] = (el) => { navigator.clipboard?.writeText(el.dataset.v).then(() => H.toast("Copied"), () => H.toast("Couldn't copy: select it instead")); return false; };
R.acts["tfa-codes"] = () => {
  if (!confirm("Make new recovery codes?\n\nThe ones you have now stop working.")) return false;
  H.api.secRecovery().then((r) => { Object.assign(E, { step: "codes", codes: r.codes, error: "", regenerated: true }); H.openPanel({ kind: "tfa" }); }).catch((e) => { if (!e.cancelled) H.toast(e.message); });
  return false;
};
R.acts["tfa-done"] = () => {
  const saved = document.querySelector("[data-tfa-saved]")?.checked;
  (saved ? H.api.secSetup({ codesSaved: true }) : Promise.resolve()).finally(() => { H.closePanel(); refresh(); });
  return false;
};
R.acts["tfa-download"] = () => {
  const text = `Ash HQ recovery codes\nMade ${new Date().toLocaleString()}\nEach code works once. Keep this file somewhere private.\n\n${(E.codes || []).join("\n")}\n`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = "ash-hq-recovery-codes.txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return false;
};
R.acts["tfa-off"] = () => { Object.assign(E, { step: "off", error: "" }); H.openPanel({ kind: "tfa" }); return false; };

R.panels.tfa = () => {
  const head = (title, eyebrow = "Two-step sign-in") => `<header><div><div class="eyebrow">${esc(eyebrow)}</div><h2>${esc(title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>`;
  const dots = (n) => `<ol class="tfa-dots" aria-label="Step ${n} of 3">${[1, 2, 3].map((i) => `<li class="${i < n ? "done" : i === n ? "on" : ""}"></li>`).join("")}</ol>`;
  const err = E.error ? `<p class="rau-err" role="alert">${esc(E.error)}</p>` : "";
  if (E.step === "off") {
    return `<form class="qk tfa" data-form="tfa-off">${head("Turn off two-step sign-in")}
      <p class="hint">Your password alone will sign in again. To make sure it's you, enter your password and a current code (or a recovery code).</p>${err}
      <label class="field"><span>Password</span><span class="inp"><input type="password" name="password" autocomplete="current-password" required data-focus></span></label>
      <label class="field"><span>Code</span><span class="inp"><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="14" class="rau-code" required></span></label>
      <div class="formfoot"><button type="button" class="btn" data-close>Keep it on</button><button type="submit" class="btn danger">Turn off</button></div></form>`;
  }
  if (E.step === "codes") {
    const codes = E.codes;
    return `<div class="qk tfa">${head(E.regenerated ? "New recovery codes" : codes ? "Two-step sign-in is on" : "Authenticator replaced", "Recovery codes")}${E.regenerated ? "" : dots(3)}
      ${codes ? `<p class="hint">Save these somewhere only you can reach: your password manager, or printed and put away. Each one signs in once if your phone is lost. <b>They won't be shown again.</b></p>
      <ol class="tfa-codes" aria-label="Recovery codes">${codes.map((c) => `<li><code>${esc(c)}</code></li>`).join("")}</ol>
      <div class="tfa-cacts"><button type="button" class="btn sm" data-act="tfa-copy" data-v="${esc(codes.join("\n"))}">${icon("clip")}<span>Copy all</span></button><button type="button" class="btn sm" data-act="tfa-download">${icon("upload")}<span>Download .txt</span></button></div>
      <label class="hq-check tfa-saved"><input type="checkbox" data-tfa-saved> <span><b>I've saved these codes</b><em>Somewhere other than this device.</em></span></label>`
      : `<p class="hint">Codes from your previous authenticator no longer work. Your recovery codes stay the same.</p>`}
      <div class="formfoot"><button type="button" class="btn primary" data-act="tfa-done">Done</button></div></div>`;
  }
  if (E.busy || (!E.data && !E.error)) return `<div class="qk tfa">${head(E.replacing ? "Replace your authenticator" : "Set up two-step sign-in")}<p class="hint">Preparing…</p></div>`;
  if (!E.data) return `<div class="qk tfa">${head("Set up two-step sign-in")}${err}<div class="formfoot"><button type="button" class="btn" data-close>Close</button></div></div>`;
  if (E.step === "scan") {
    return `<div class="qk tfa">${head(E.replacing ? "Replace your authenticator" : "Set up two-step sign-in")}${dots(1)}
      <p class="hint">Open your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, iCloud Passwords…), add an account, and scan this code.${E.replacing ? " Your current authenticator keeps working until you finish." : ""}</p>
      <div class="tfa-qr" data-tfa-qr>${E.data.qr}</div>
      ${E.showKey ? `<div class="tfa-key"><span>Or type this key</span><code data-tfa-key>${esc(E.data.key)}</code><button type="button" class="linkbtn" data-act="tfa-copy" data-v="${esc(E.data.key.replace(/ /g, ""))}">Copy</button><em>Time-based, 6 digits, every 30 seconds.</em></div>`
        : `<button type="button" class="linkbtn tfa-show" data-act="tfa-key">Can't scan? Show the key to type in</button>`}
      <p class="hint small">${icon("lock")} This code is the secret for your authenticator. Don't share it or take a screenshot to send anywhere.</p>
      <div class="formfoot"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" data-act="tfa-next">I've added it</button></div></div>`;
  }
  return `<form class="qk tfa" data-form="tfa-code">${head("Enter the code")}${dots(2)}
    <p class="hint">Type the 6-digit code your authenticator now shows for Ash HQ.</p>${err}
    <label class="field tfa-cf"><span class="sr-only">Code</span><span class="inp"><input name="code" data-tfa-code inputmode="numeric" pattern="[0-9 ]*" autocomplete="one-time-code" maxlength="7" placeholder="000000" class="rau-code tfa-big" required></span></label>
    <div class="formfoot"><button type="button" class="btn" data-act="tfa-back">Back</button><button type="submit" class="btn primary"${E.busy ? " disabled" : ""}>Turn on</button></div></form>`;
};

R.forms["tfa-code"] = (f) => {
  E.busy = true;
  H.api.secMfaConfirm(f.elements.code.value).then((r) => {
    Object.assign(E, { step: "codes", codes: r.codes, error: "", regenerated: false });
    H.toast(r.replaced ? "Authenticator replaced" : r.endedSessions ? `Two-step sign-in is on. ${plural(r.endedSessions, "other session")} signed out.` : "Two-step sign-in is on");
  }).catch((e) => { E.error = e.message; }).finally(() => { E.busy = false; H.refreshPanel(); });
  return false;
};
R.forms["tfa-off"] = (f) => {
  H.api.secMfaDisable(f.elements.password.value, f.elements.code.value).then(() => { H.closePanel(); H.toast("Two-step sign-in is off"); refresh(); })
    .catch((e) => { E.error = e.message; H.refreshPanel(); });
  return false;
};
if (globalThis.document) {
  // the code box submits itself at six digits
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.matches?.("[data-tfa-code]") && /^\d{6}$/.test(t.value.replace(/\s/g, "")) && !E.busy) t.form?.requestSubmit();
  });
}

/* ── passkeys ── */
R.acts["pk-add"] = async () => {
  const guess = /iPhone/.test(navigator.userAgent) ? "iPhone" : /iPad/.test(navigator.userAgent) ? "iPad" : /Mac/.test(navigator.userAgent) ? "Mac" : /Android/.test(navigator.userAgent) ? "Android phone" : /Windows/.test(navigator.userAgent) ? "Windows PC" : "My device";
  const name = prompt("Name this passkey (so you can tell them apart):", guess);
  if (name === null) return false;
  try {
    const o = await H.api.secPasskeyOptions();
    const response = await createPasskey(o);
    await H.api.secPasskeyVerify(response, name.trim() || guess);
    H.toast("Passkey added");
  } catch (e) {
    if (!e.cancelled) H.toast(e.status ? e.message : passkeyErrorText(e));
  }
  refresh();
  return false;
};
R.acts["pk-rename"] = (el) => {
  const name = prompt("New name:", el.dataset.name || "");
  if (!name?.trim()) return false;
  H.api.secPasskeyRename(el.dataset.id, name.trim()).then(refresh).catch((e) => H.toast(e.message));
  return false;
};
R.acts["pk-remove"] = (el) => {
  if (!confirm(`Remove the passkey “${el.dataset.name}”?\n\nIt won't be able to sign in any more. Remove it from the device's password settings too.`)) return false;
  H.api.secPasskeyRemove(el.dataset.id).then(() => { H.toast("Passkey removed"); refresh(); }).catch((e) => { if (!e.cancelled) H.toast(e.message); });
  return false;
};

if (globalThis.document) {
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches?.("[data-sec-identity]")) { const a = document.querySelector("[data-sec-archive]"); if (a) a.href = t.checked ? "/api/docs/archive?identity=1" : "/api/docs/archive"; }
    if (t.matches?.("[data-sec-restore]") && t.files?.[0]) {
      const f = t.files[0];
      S.busy = "restore"; H.render();
      f.arrayBuffer().then((buf) => H.api.restoreDocs(buf)).then((r) => {
        H.toast(`${plural(r.restored, "file")} restored${r.present ? `, ${r.present} already here` : ""}${r.failed?.length ? `, ${r.failed.length} not restored (${r.failed[0].name}: ${r.failed[0].why})` : ""}${r.identityRefused ? `, ${plural(r.identityRefused, "identity document")} waiting for TOKEN_KEY` : ""}`);
      }).catch((e2) => { if (!e2.cancelled) H.toast(e2.message); }).finally(() => { S.busy = null; t.value = ""; refresh(); });
    }
  });
}
export { shortDate as _sd };
