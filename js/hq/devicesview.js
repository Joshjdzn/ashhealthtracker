/* ──────────────────────────────────────────────────────────────────────────
   Devices & sessions (#/devices) and Security activity (#/security-log),
   Sprint 06.

   Devices: every session the server knows, this one marked. The device name
   comes from the browser's own description and the network is coarsened
   (203.0.113.x): both are hints for recognising your own devices, never
   proof of who or where. Signing a session out is enforced by the server at
   once. "Lost device" also asks that browser to clear its copy of your data
   (Clear-Site-Data) the next time it connects.

   Security activity: the sealed security log, newest first, filterable.
   It records what happened (signed in, signed out, two-step changes,
   passkeys, exports, restores, permission changes), never a password, code
   or token.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, plural, skeleton } from "./kit.js";
import { R, H } from "./registry.js";
import { idleText } from "./securityview.js";

const METHOD = {
  password: "Password", "password+totp": "Password + authenticator code", "password+recovery": "Password + recovery code",
  "password+passkey": "Password + passkey", passkey: "Passkey", legacy: "Signed in before Sprint 06",
};
const ENDED = { "two-step sign-in": "when two-step sign-in was turned on", "password change": "when the password was changed" };
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const ago = (iso) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? "yesterday" : `${Math.round(m / 1440)} days ago`;
};
const until = (iso) => {
  const m = Math.round((Date.parse(iso) - Date.now()) / 60000);
  return m < 60 ? `in ${Math.max(1, m)} min` : m < 1440 ? `in ${Math.round(m / 60)} h` : `in ${Math.round(m / 1440)} days`;
};
const devIcon = (label) => (/iPhone|Android/.test(label) ? "phone" : /iPad/.test(label) ? "tablet" : "laptop");
const GLYPH = {
  phone: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="2.5" width="8" height="15" rx="2"/><path d="M9 15h2"/></svg>',
  tablet: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="2.5" width="12" height="15" rx="2"/><path d="M9 15h2"/></svg>',
  laptop: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="4" width="12" height="8.5" rx="1.4"/><path d="M2.5 15.5h15"/></svg>',
};

const D = { data: null, loading: false, busy: null };
function load(force = false) {
  if (D.loading || (!force && D.data && Date.now() - D.at < 15_000)) return;
  D.loading = true;
  Promise.all([H.api.secSessions(), H.api.security().catch(() => null)])
    .then(([s, sec]) => { D.data = { ...s, setup: sec?.auth?.setup || {}, choices: sec?.auth?.choices || { lifetimes: [1, 7, 14, 30, 60, 90], idles: [1, 8, 24, 72, 168, 336, 720] } }; D.at = Date.now(); })
    .catch((e) => { D.data = { error: e.message }; })
    .finally(() => { D.loading = false; if (H.ctx()?.page === "devices") H.render(); });
}

function sessionRow(s) {
  const active = s.state === "active";
  return `<li class="dv-row ${s.current ? "cur" : ""} ${active ? "" : "ended"}">
    <span class="dv-ico" aria-hidden="true">${GLYPH[devIcon(s.device)]}</span>
    <span class="dv-main">
      <b>${esc(s.device)}${s.current ? ' <em class="dv-me">This device</em>' : ""}</b>
      <span class="dv-meta">${esc(METHOD[s.method] || s.method)} · signed in ${esc(when(s.createdAt))}</span>
      <span class="dv-meta">${active ? `Last active ${esc(ago(s.lastSeenAt))} · ends ${esc(until(s.expiresAt))}` : s.state === "signed-out" ? `Signed out ${esc(ago(s.endedAt))}${ENDED[s.endedBy] ? ` · ${ENDED[s.endedBy]}` : ""}${s.wipe ? " · will clear its copy when it next connects" : s.wipedAt ? " · its copy was cleared" : ""}` : "Expired"}${s.network ? ` · network near ${esc(s.network)}` : ""}</span>
    </span>
    <span class="dv-acts">${!active ? "" : s.current
      ? `<form method="post" action="/logout"><button type="submit" class="btn sm ghost">Sign out</button></form>`
      : `<button type="button" class="btn sm ghost" data-act="dv-end" data-id="${esc(s.id)}">Sign out</button><button type="button" class="btn sm ghost danger" data-act="dv-lost" data-id="${esc(s.id)}" data-name="${esc(s.device)}">Lost device</button>`}</span>
  </li>`;
}

R.pages.devices = {
  title: "Devices & sessions",
  render: (ctx) => {
    const head = header(ctx, { title: "Devices & sessions", eyebrow: "Privacy & security", sub: "Everywhere you're signed in. Signing one out works immediately, on the server.", actions: `<button type="button" class="btn" data-act="sec-end-others">Sign out all others</button>` });
    const d = D.data;
    if (!d) return `${head}<section class="card">${skeleton({ rows: 3, label: "Loading your devices" })}</section>`;
    if (d.error) return `${head}<section class="card"><p class="ix-err">${esc(d.error)}</p></section>`;
    const active = d.sessions.filter((s) => s.state === "active"), ended = d.sessions.filter((s) => s.state !== "active");
    const p = d.policy;
    return `${head}<div class="dv">
      <section class="card dv-card">
        <div class="cardhead"><h2 data-ico="layout">Signed in now <span class="sub">${active.length}</span></h2>${d.setup.sessionsReviewedAt ? `<span class="hint small">${icon("check")} Checked ${esc(ago(d.setup.sessionsReviewedAt))}</span>` : `<button type="button" class="btn sm" data-act="dv-reviewed">These are all mine</button>`}</div>
        <ul class="dv-list">${active.map(sessionRow).join("") || `<li class="hint">No active sessions.</li>`}</ul>
        <p class="hint small">${icon("help")} Device names come from each browser's own description and networks are approximate: they help you recognise your devices but don't prove who or where. If you don't recognise one, sign it out, change your password and turn on two-step sign-in.</p>
      </section>
      <section class="card dv-card">
        <h2 data-ico="clock">How long sessions last</h2>
        <div class="dv-pol">
          <div><span class="dv-pl">Sign in again after</span><div class="seg" role="group" aria-label="Session lifetime">${d.choices.lifetimes.map((n) => `<button type="button" class="${p.lifetimeDays === n ? "on" : ""}" aria-pressed="${p.lifetimeDays === n}" data-act="dv-pol" data-k="lifetimeDays" data-v="${n}">${n === 1 ? "1 day" : n < 30 ? `${n} days` : n === 30 ? "30 days" : `${n} days`}</button>`).join("")}</div></div>
          <div><span class="dv-pl">Or when unused for</span><div class="seg" role="group" aria-label="Inactivity limit">${d.choices.idles.map((h) => `<button type="button" class="${p.idleHours === h ? "on" : ""}" aria-pressed="${p.idleHours === h}" data-act="dv-pol" data-k="idleHours" data-v="${h}">${esc(idleText(h))}</button>`).join("")}</div></div>
        </div>
        <p class="hint small">Shorter limits apply to sessions already signed in, too. Changing these asks you to confirm it's you.</p>
      </section>
      ${ended.length ? `<section class="card dv-card"><h2 data-ico="history">Recently ended <span class="sub">${ended.length}</span></h2><ul class="dv-list">${ended.slice(0, 20).map(sessionRow).join("")}</ul></section>` : ""}
      <form method="post" action="/logout?forget=1" class="hint small dv-foot">On a shared computer? <button type="submit" class="linkbtn">Sign out and clear this browser</button> removes its copy of your data too.</form>
    </div>`;
  },
  mount: () => load(),
};

R.acts["dv-end"] = (el) => { H.api.secEndSession(el.dataset.id).then(() => { H.toast("Signed out"); load(true); }).catch((e) => H.toast(e.message)); return false; };
R.acts["dv-lost"] = (el) => {
  if (!confirm(`Sign out “${el.dataset.name}” and clear Ash HQ's data in that browser?\n\nIt's signed out now. Its local copy (the recovery copy and saved preferences) is cleared the next time it reaches Ash HQ. If it never connects again, nothing more can be done from here: change your password too.`)) return false;
  H.api.secEndSession(el.dataset.id, true).then(() => { H.toast("Signed out. Its copy is cleared when it next connects."); load(true); }).catch((e) => H.toast(e.message));
  return false;
};
R.acts["dv-reviewed"] = () => { H.api.secSetup({ sessionsReviewed: true }).then(() => { H.toast("Noted"); load(true); }).catch((e) => H.toast(e.message)); return false; };
R.acts["dv-pol"] = (el) => {
  H.api.secPolicy({ ...D.data.policy, [el.dataset.k]: Number(el.dataset.v) }).then((r) => { D.data.policy = r.policy; H.toast("Saved"); H.render(); }).catch((e) => { if (!e.cancelled) H.toast(e.message); });
  return false;
};

/* ── the security log ── */
const KINDS = [["", "Everything"], ["login", "Sign-ins"], ["session", "Devices"], ["mfa", "Two-step"], ["recovery", "Recovery codes"], ["passkey", "Passkeys"], ["export", "Downloads"], ["backup", "Restores"], ["token", "Upload tokens"], ["privacy", "Sharing"], ["integration", "Connections"]];
/** One line for an event, in plain words. */
export function eventText(e) {
  const d = e.detail || {};
  const t = {
    "login.ok": `Signed in with ${(METHOD[d.method] || d.method || "password").toLowerCase()}${d.newDevice ? " on a new device" : ""}`,
    "login.password": "Password accepted; waiting for the code",
    "login.fail": d.step === "code" ? "Wrong two-step code" : d.step === "passkey" ? "Passkey sign-in refused" : "Wrong password",
    logout: "Signed out", "session.revoked": d.self ? "Signed out this session" : d.wipe ? "Signed out a lost device (and asked it to clear its copy)" : "Signed out another session",
    "session.cleared": "A signed-out browser cleared its copy", "session.upgraded": "A device signed in before the update moved to a server session",
    "sessions.revoked": `Signed out every other session${d.count != null ? ` (${d.count})` : ""}`,
    "policy.changed": `Session limits changed: ${d.lifetimeDays} days, or ${d.idleHours ? idleText(d.idleHours) : "?"} unused`,
    "reauth.ok": `Confirmed it was you (${d.with || "password"})`, "reauth.fail": "Couldn't confirm it was you",
    "mfa.enabled": `Two-step sign-in turned on${d.endedSessions ? `; ${plural(d.endedSessions, "password-only session")} signed out` : ""}`, "mfa.replaced": "Authenticator replaced", "mfa.disabled": "Two-step sign-in turned off", "mfa.fail": "A two-step change was refused",
    "recovery.used": `Recovery code used (${d.left} left)`, "recovery.regenerated": "New recovery codes made",
    "passkey.added": `Passkey “${d.name}” added`, "passkey.removed": `Passkey “${d.name}” removed`, "passkey.renamed": `Passkey renamed to “${d.name}”`, "passkey.used": `Signed in with passkey “${d.name}”`, "passkey.fail": "A passkey was refused",
    "password.changed": "Password changed", "password.fail": "Wrong current password when changing it",
    "legacy.closed": "Older sign-ins ended", "security.reset": "Security settings reset from Railway",
    "export.backup": "Downloaded a backup", "export.documents": d.identity ? "Downloaded the documents archive (with identity documents)" : "Downloaded the documents archive",
    "backup.restored": "Rolled back to a backup", "share.created": "A trip share link was created", "share.revoked": "A trip share link was turned off", "restore.sheet": "Restored from the Google Sheet", "restore.fail": "A restore from the Google Sheet was refused",
    "data.imported": "Imported a file", "data.erased": "Erased every day",
    "token.created": `Upload token “${d.name}” created`, "token.revealed": `Upload token “${d.name}” shown`, "token.rotated": `Upload token “${d.name}” replaced`, "token.deleted": `Upload token “${d.name}” deleted`,
    "backuplink.created": `Backup link “${d.name}” created`, "backuplink.revealed": `Backup link “${d.name}” shown`, "backuplink.deleted": `Backup link “${d.name}” deleted`,
    "privacy.changed": `${d.what}${d.group ? ` · ${d.group}` : ""}: ${d.now}`,
    "integration.connected": `Connected ${d.provider || "an account"}${d.services?.length ? ` (${d.services.join(", ")})` : ""}`, "integration.disconnected": "Disconnected an account",
    "key.reset": "Started fresh with the current encryption key",
    "records.encrypted": "Records encrypted", "records.decrypted": "Records decrypted", "backups.sealed": "Older backups encrypted",
  }[e.type];
  return t || e.type;
}
export function eventIcon(e) {
  if (/fail|disabled|security\.reset|lost/.test(e.type) || (e.type === "session.revoked" && e.detail?.wipe)) return { ico: "alert", cls: "warn" };
  if (/^(mfa|recovery)/.test(e.type)) return { ico: "shield", cls: "ok" };
  if (/^passkey/.test(e.type)) return { ico: "key", cls: "ok" };
  if (/^(export|backup|restore|data)/.test(e.type)) return { ico: "upload", cls: "" };
  if (/^(login|logout|session)/.test(e.type)) return { ico: "lock", cls: "" };
  if (/^(privacy|integration)/.test(e.type)) return { ico: "link", cls: "" };
  return { ico: "history", cls: "" };
}

const L = { kind: "", rows: null, next: null, loading: false };
function loadLog(more = false) {
  if (L.loading) return;
  L.loading = true;
  H.api.secEvents(more ? L.next : undefined, L.kind || undefined)
    .then((r) => { L.rows = more ? [...(L.rows || []), ...r.events] : r.events; L.next = r.next; })
    .catch((e) => { L.error = e.message; })
    .finally(() => { L.loading = false; if (H.ctx()?.page === "security-log") H.render(); });
}
R.pages["security-log"] = {
  title: "Security activity",
  render: (ctx) => {
    const head = header(ctx, { title: "Security activity", eyebrow: "Privacy & security", sub: "Sign-ins, devices, two-step and passkey changes, downloads and permission changes. Kept for about a year, encrypted. Never a password or a code." });
    const days = new Map();
    for (const e of L.rows || []) { const k = new Date(e.at).toDateString(); if (!days.has(k)) days.set(k, []); days.get(k).push(e); }
    return `${head}<div class="slg">
      <div class="slg-f" role="group" aria-label="Show">${KINDS.map(([k, l]) => `<button type="button" class="hq-chip ${L.kind === k ? "on" : ""}" aria-pressed="${L.kind === k}" data-act="slg-kind" data-k="${k}">${esc(l)}</button>`).join("")}</div>
      <section class="card">${L.rows == null ? skeleton({ rows: 5, label: "Loading security activity" }) : L.rows.length ? [...days].map(([k, list]) => `<h3 class="slg-day">${esc(new Date(list[0].at).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }))}</h3>
        <ul class="slg-list">${list.map((e) => `<li><span class="slg-i ${eventIcon(e).cls}">${icon(eventIcon(e).ico)}</span><span class="slg-t"><b>${esc(eventText(e))}</b><span>${esc([new Date(e.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), e.device, e.network ? `network near ${e.network}` : ""].filter(Boolean).join(" · "))}</span></span></li>`).join("")}</ul>`).join("")
        : `<p class="hint">Nothing here yet.</p>`}
        ${L.next ? `<div class="formfoot"><button type="button" class="btn" data-act="slg-more"${L.loading ? " disabled" : ""}>Show older</button></div>` : ""}</section>
    </div>`;
  },
  mount: () => { if (L.rows == null) loadLog(); },
};
R.acts["slg-kind"] = (el) => { L.kind = el.dataset.k; L.rows = null; L.next = null; H.render(); loadLog(); return false; };
R.acts["slg-more"] = () => { loadLog(true); return false; };
