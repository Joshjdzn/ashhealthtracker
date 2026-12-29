/* ──────────────────────────────────────────────────────────────────────────
   Privacy & security (#/security): what protects each kind of information,
   in plain words and without overstating it; the encryption key's state
   (never the key); moving everything to a dedicated key; and the document
   files' own backup and restore.

   Three kinds of protection, kept apart on purpose:
   - Encrypted by Ash HQ: sealed with the vault key before it reaches the
     database. A copy of the database alone can't read it.
   - Database access only: stored as it is. Anyone who can open the
     database (your Railway account, its connection address) can read it.
     Whether Railway encrypts its disks is Railway's to say, not checked here.
   - Sign-in: every page and API needs your password (all of the above).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, plural } from "./kit.js";
import { R, H } from "./registry.js";

const S = { data: null, loading: false, at: 0, busy: null };
export function loadSecurity(force = false) {
  if (S.loading || (!force && S.data && Date.now() - S.at < 20_000)) return Promise.resolve(S.data);
  S.loading = true;
  return H.api.security().then((d) => { S.data = d; S.at = Date.now(); return d; }).catch((e) => { S.data = S.data || { error: e.message }; return S.data; })
    .finally(() => { S.loading = false; if (["security", "activate"].includes(H.ctx()?.page)) H.render(); });
}
export const securityCache = S;

const ENC = "Encrypted by Ash HQ", DB = "Database access only";
/** [what, protection, in your backups, off-site copy] */
const ROWS = [
  ["Connection credentials (Google tokens, SimpleFIN access)", ENC, "Never", "Never"],
  ["Secret calendar addresses", ENC, "Never: re-add after a restore", "Never"],
  ["Email messages and conversations", `${ENC} (search uses keyed tokens, not words)`, "No: synced again from Gmail", "Never"],
  ["Drafts written here, and send receipts", ENC, "No", "Never"],
  ["Document files", ENC, "In the documents archive below", "Never"],
  ["Automation history", ENC, "No", "Never"],
  ["What Ask Ash sent (30-day record)", ENC, "No", "Never"],
  ["Document details (titles, dates, notes)", DB, "Yes", "Only if you allow it (identity documents never)"],
  ["Money: accounts, transactions, holdings", DB, "Yes", "Only if you allow it"],
  ["Calendar events, including Google's", DB, "Yes", "Only if you allow it"],
  ["Journal, decisions, people, trips", DB, "Yes", "Only if you allow it"],
  ["Health logs, tasks, goals and everything else", DB, "Yes", "Yes"],
];

function keyCard(d) {
  const k = d.key;
  const where = k.dedicated ? "a dedicated key, TOKEN_KEY, set on Railway" : k.source === "SESSION_SECRET" ? "the session secret set on Railway (shared with sign-in)" : "a key kept in the database itself";
  const state = k.state === "changed" ? ["bad", "The key changed"] : !k.dedicated ? ["warn", k.outsideDb ? "No dedicated key" : "Key stored with the data"] : d.migration.pending ? ["warn", "Moving to the dedicated key"] : ["ok", "Dedicated key in use"];
  return `<section class="card sec-key">
    <h2 data-ico="shield">Encryption key</h2>
    <div class="sec-head"><div><p><span class="cn-pill ${state[0]}">${esc(state[1])}</span> Sealed data uses ${esc(where)}. Key fingerprint <code>${esc(k.id)}</code> (it names the key without revealing it).</p></div></div>
    ${k.state === "changed" ? `<div class="sec-alert"><p><b>Data sealed with the previous key can't be opened.</b> This happens when TOKEN_KEY is changed or deleted. Putting the previous value back on Railway restores everything. If it's lost, Google and bank connections need reconnecting, and email is synced again on its own. Document files sealed with the old key stay unreadable (they aren't deleted, in case the key turns up), so restore them from a documents archive.</p>
      <button type="button" class="btn danger" data-act="sec-reset">The old key is gone: start fresh with this one</button></div>` : ""}
    ${!k.dedicated ? `<div class="sec-steps"><p>${k.outsideDb ? "Your encryption key comes from the session secret. A dedicated key is better: it can't be confused with sign-in, and it's what identity documents require." : "<b>Right now the key is derived from a secret stored in the same database.</b> A copy of the database would hold both the lock and the key. Set a dedicated key:"}</p>
      <ol><li>On Railway, open your Ash HQ service → <b>Variables</b> → <b>New variable</b>.</li><li>Name: <code>TOKEN_KEY</code>. Value: a long random string. On a Mac or Linux terminal, <code>openssl rand -base64 48</code> makes one. Save a copy in your password manager first.</li><li>Railway redeploys. Ash HQ moves everything already sealed to the new key on its own.</li></ol>
      <p class="hint small">Never paste the key anywhere else, including here or into a chat.</p></div>` : ""}
    ${k.dedicated && d.migration.pending ? `<p class="hint">${plural(d.migration.pending, "item")} still use the previous key or aren't sealed yet. They're moved automatically after each start. <button type="button" class="linkbtn" data-act="sec-rekey"${S.busy ? " disabled" : ""}>${S.busy === "rekey" ? "Moving…" : "Move them now"}</button></p>` : ""}
    ${d.migration.unreadable ? `<p class="hint warnline">${plural(d.migration.unreadable, "sealed item")} couldn't be opened with the current key.</p>` : ""}
    <p class="hint small">Keep TOKEN_KEY safe and don't change it: with a different key nothing sealed before can be read. Losing it means reconnecting accounts and restoring document files from an archive. Your records (money, calendar, journal, health) don't depend on it.</p>
  </section>`;
}
function tableCard() {
  return `<section class="card sec-table">
    <h2 data-ico="list">What protects what</h2>
    <p class="hint">Everything needs your sign-in. On top of that, some information is encrypted by Ash HQ before it's stored, so a copy of the database alone can't read it. The rest is readable by anyone with access to the database itself (your Railway account or its connection address). Whether Railway encrypts its disks is Railway's to say: that isn't checked here.</p>
    <div class="sec-rows" role="table" aria-label="Protection by kind of information">
      <div class="sec-row sec-th" role="row"><span role="columnheader">Information</span><span role="columnheader">Protection</span><span role="columnheader">In your backups</span><span role="columnheader">Off-site copy</span></div>
      ${ROWS.map(([w, p, b, o]) => `<div class="sec-row" role="row"><span role="cell"><b>${esc(w)}</b></span><span role="cell"><i class="sec-tag ${p.startsWith(ENC) ? "enc" : "db"}">${icon(p.startsWith(ENC) ? "lock" : "grid")}${esc(p)}</i></span><span role="cell" data-l="Backups">${esc(b)}</span><span role="cell" data-l="Off-site">${esc(o)}</span></div>`).join("")}
    </div>
    <p class="hint small">Off-site copies (the Google Sheet and the off-site backup link) leave out journal, private decisions, money, people, travel, calendars and documents unless you allow each in Settings → Ash HQ → Off-site copies. Ask Ash only sees the categories you tick, and never journal entries, health logs, document files or anything marked private.</p>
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
    <p class="hint small">Restoring checks each file against the fingerprint recorded when it was archived, encrypts it with the current key and keeps files that are already here. Do this after restoring a backup on a new server. A download once a month, or after adding important papers, is enough.</p>
  </section>`;
}

R.pages.security = {
  title: "Privacy & security",
  render: (ctx) => {
    const head = header(ctx, { title: "Privacy & security", sub: "What protects your information, the encryption key, and backing up document files." });
    const d = S.data;
    if (!d) return `${head}<section class="card"><p class="hint">Checking…</p></section>`;
    if (d.error) return `${head}<section class="card"><p class="ix-err">${esc(d.error)}</p></section>`;
    return `${head}<div class="sec">${keyCard(d)}${tableCard()}${docsCard(d)}</div>`;
  },
  mount: () => { loadSecurity(); },
};

R.acts["sec-rekey"] = () => {
  S.busy = "rekey"; H.render();
  H.api.securityRekey().then((r) => H.toast(r.pending ? `${plural(r.pending, "item")} still waiting` : "Everything uses the current key")).catch((e) => H.toast(e.message))
    .finally(() => { S.busy = null; loadSecurity(true); });
  return false;
};
R.acts["sec-reset"] = () => {
  if (!confirm("Start fresh with the current key?\n\nNothing is deleted. Google and bank connections will ask to be reconnected, email syncs again, and document files sealed with the old key stay unreadable until restored from an archive.")) return false;
  H.api.securityReset().then(() => { H.toast("Started fresh with the current key. Reconnect your accounts in Connections."); loadSecurity(true); }).catch((e) => H.toast(e.message));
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
      }).catch((e2) => H.toast(e2.message)).finally(() => { S.busy = null; t.value = ""; loadSecurity(true); });
    }
  });
}
