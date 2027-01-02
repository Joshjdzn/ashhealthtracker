/* Data protection (Settings → Security & data → Data protection). What the server's protection has done and will do:
   the last verified backup, the next one, the off-site copy, the last recovery rehearsal, integrity, storage against
   its budget, the recovery kit, the history of runs and any failure still unresolved. Restores open a dialog that
   previews what changes (counts only) and asks for the typed word; keep-newer is the default, so work done after the
   backup stays. Nothing here shows a record's content. See docs/BACKUP_AND_RECOVERY.md. */
import { esc, timeText, plural } from "./kit.js";
import { icon } from "./icons.js";
import { R, H } from "./registry.js";

const DAY = 86_400_000;
const pad = (n) => String(n).padStart(2, "0");
const when = (iso) => { if (!iso) return "never"; const d = new Date(iso); return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${timeText(`${pad(d.getHours())}:${pad(d.getMinutes())}`)}`; };
const ago = (iso) => { if (!iso) return "never"; const m = (Date.now() - Date.parse(iso)) / 60_000; return m < 2 ? "just now" : m < 90 ? `${Math.round(m)} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const size = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const RUN = { backup: ["archive", "Backup"], verify: ["check", "Verification"], rehearsal: ["refresh", "Recovery rehearsal"], restore: ["history", "Restore"], prune: ["archive", "Retention"], offsite: ["cloud", "Off-site copy"], integrity: ["shield", "Integrity"], predeploy: ["lock", "Deployment gate"], postdeploy: ["check", "After an update"] };
export const TIER = { legacy: "From before the policy", premigration: "Pre-migration", protected: "Kept for good", pinned: "Pinned", verified: "Newest verified", recent: "Recent", manual: "By you", daily: "Daily", weekly: "Weekly", monthly: "Monthly" };

const tile = (state, ico, title, big, sub, extra = "") => `<div class="dp-tile ${state}"><span class="dp-ti" aria-hidden="true">${icon(ico)}</span><div><small>${esc(title)}</small><b>${big}</b><span>${sub}</span>${extra}</div><em class="sr-only">${state === "ok" ? "fine" : state === "bad" ? "needs attention" : "for information"}</em></div>`;

/** The top of the section: tiles, failures, storage, the recovery kit and the emergency actions. */
export function protectOverview(ctx) {
  const st = ctx.settings?.backups, p = ctx.settings?.protect;
  if (!st) return "";
  if (!p) return `<p class="hint">${icon("alert")} Data protection's status couldn't be read just now. Backups still run; reload to try again.</p>`;
  const now = Date.now();
  const newest = st.snapshots?.[0] || null;
  const lastVerified = p.last?.verify;
  const backupState = !st.lastAt ? "info" : now - Date.parse(st.lastAt) < 2 * DAY ? "ok" : "bad";
  const reh = p.last?.rehearsal;
  const rehState = !reh ? "info" : reh.ok && now - Date.parse(reh.at) < 10 * DAY ? "ok" : "bad";
  const off = p.offsite || {};
  const offState = off.ok ? "ok" : off.served || off.lastAck ? "bad" : "info";
  const integ = p.last?.integrity;
  const integState = !integ ? "info" : integ.ok ? "ok" : "bad";
  const budget = (st.budgetMB || 1024) * 1024 * 1024;
  const used = st.bytes || 0;
  const pct = Math.min(100, Math.round((used / budget) * 100));
  const tiles = [
    tile(backupState, "archive", "Last backup", st.lastAt ? esc(ago(st.lastAt)) : "None yet", st.lastAt ? `${esc(when(st.lastAt))}${newest?.verified ? " · verified" : lastVerified ? ` · last verified ${esc(ago(lastVerified))}` : ""}` : "One is made as soon as there's data."),
    tile("info", "clock", "Next backup", st.everyHours && st.nextAt ? esc(when(st.nextAt)) : st.everyHours ? "Soon" : "Only before updates", st.everyHours ? `Every ${st.everyHours === 24 ? "day" : `${st.everyHours} h`} if anything changed, and before every update` : "Automatic backups are off; updates are still backed up first"),
    tile(offState, "cloud", "Off-site copy", off.lastAck ? esc(ago(off.lastAck.at)) : off.served ? "Not confirmed" : "Not set up", off.lastAck ? `Encrypted, confirmed by the Google Sheet${off.ok ? "" : " · overdue (weekly)"}` : off.served ? "Sent, but the sheet hasn't confirmed it: open it and check its About tab" : "Paste the updated script into your Google Sheet (below)"),
    tile(rehState, "refresh", "Last recovery test", reh ? esc(ago(reh.at)) : "Not yet", reh ? (reh.ok ? "Restored in isolation: passed" : "Failed: see the history below") : "Runs weekly by itself, or run one now"),
    tile(integState, "shield", "Integrity", integ ? (integ.ok ? "Passed" : "Failed") : "Not yet", integ ? `${esc(ago(integ.at))} · ${integ.checks.filter((c) => c.ok).length} of ${integ.checks.length} checks` : "Checked in every recovery test"),
    tile(used > budget ? "bad" : "info", "layers", "Storage", esc(size(used)), `of ${esc(size(budget))} for backups (${pct}%)`, `<span class="dp-meter" aria-hidden="true"><i style="--dp-w:${pct}%"></i></span>`),
  ].join("");
  const fails = (p.failures || []).map((f) => `<li><span aria-hidden="true">${icon("alert")}</span><div><b>${esc(RUN[f.kind]?.[1] || f.kind)}</b><small>${esc(f.label || "")} · ${esc(when(f.at))}</small></div></li>`).join("");
  const key = p.key || {};
  const budgetTabs = `<div class="tabs" role="radiogroup" aria-label="Storage for backups">${(st.budgetChoices || []).map((mb) => `<button type="button" role="radio" class="tab${mb === st.budgetMB ? " on" : ""}" aria-checked="${mb === st.budgetMB}" data-act="dp-budget" data-v="${mb}">${mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`}</button>`).join("")}</div>`;
  return `
    <div class="dp-grid">${tiles}</div>
    ${fails ? `<div class="dp-fails" role="alert"><h3>Needs attention</h3><ul>${fails}</ul><p class="hint small">Your data hasn't been changed. Each of these clears by itself once the same check passes again.</p></div>` : ""}
    <div class="srow"><div class="sl"><b>Storage limit</b><span>Backups are thinned to fit, oldest ordinary copies first. Pre-migration copies, pinned copies, backups from before this policy and the newest verified one are never removed to make room, and the only copy is never removed at all.</span></div><div class="ctl">${budgetTabs}</div></div>
    <div class="srow"><div class="sl"><b>Emergency backup and checks</b><span>A backup now (also taken automatically before every update and every restore), then checks on demand: verify the newest backup by restoring it in isolation, a full integrity check, or a complete recovery test.</span></div><div class="ctl"><div class="actions dp-acts">
      <button type="button" class="btn primary" data-act="backup-now">Back up now</button>
      <button type="button" class="btn" data-act="dp-verify">Verify newest</button>
      <button type="button" class="btn" data-act="dp-integrity">Check integrity</button>
      <button type="button" class="btn" data-act="dp-rehearse">Run a recovery test</button></div></div></div>
    <div class="dp-kit ${key.savedAt ? "ok" : "todo"}">
      <span class="dp-ti" aria-hidden="true">${icon("key")}</span>
      <div><b>Recovery kit</b>
        <span>Opens the encrypted off-site copies if this server is ever lost. It isn't in any backup: keep it in a password manager or printed somewhere safe. Key ${esc(key.kid || "")}${key.createdAt ? `, made ${esc(when(key.createdAt))}` : ""}${key.older?.length ? ` · ${plural(key.older.length, "older key")} kept for older copies` : ""}.</span>
        <span class="dp-kit-s">${key.savedAt ? `${icon("check")} You stored it ${esc(when(key.savedAt))}` : `${icon("alert")} Not stored yet: download it, keep it safe, then mark it stored`}</span>
      </div>
      <div class="actions"><a class="btn${key.savedAt ? "" : " primary"}" href="/api/protect/recovery-kit" download>Download kit</a>${key.savedAt ? "" : `<button type="button" class="btn" data-act="dp-kit-saved">I've stored it</button>`}<button type="button" class="btn ghost" data-act="dp-rotate">New key</button></div>
    </div>`;
}

/** The history of runs (backups, verifications, rehearsals, restores, off-site copies, integrity, the deployment gate). */
export function protectHistory(ctx) {
  const p = ctx.settings?.protect;
  const runs = p?.runs || [];
  if (!runs.length) return `<h3>History</h3><div class="empty-row">Nothing yet: the first entries appear with the first backup.</div>`;
  const li = (r) => `<li class="dp-run ${r.ok ? (r.pending ? "wait" : "ok") : "bad"}"><span aria-hidden="true">${icon(RUN[r.kind]?.[0] || "info")}</span><div><b>${esc(r.label || RUN[r.kind]?.[1] || r.kind)}</b><small>${esc(RUN[r.kind]?.[1] || r.kind)} · ${esc(when(r.at))}${r.repeats > 1 ? ` · ${r.repeats} times since ${esc(when(r.firstAt))}` : ""}${r.bytes ? ` · ${esc(size(r.bytes))}` : ""}${r.encrypted ? " · encrypted" : ""}${r.appCommit ? ` · version ${esc(String(r.appCommit).slice(0, 7))}` : ""}</small></div><em class="sr-only">${r.ok ? "succeeded" : "failed"}</em></li>`;
  return `<h3>History</h3><ul class="dp-runs">${runs.slice(0, 8).map(li).join("")}</ul>
    ${runs.length > 8 ? `<details class="dp-more"><summary>All ${runs.length}</summary><ul class="dp-runs">${runs.slice(8).map(li).join("")}</ul></details>` : ""}`;
}

/** How the rollback points are kept, with how many sit in each tier. */
export function retentionText(st) {
  const n = {};
  for (const s of st.snapshots || []) n[s.tier] = (n[s.tier] || 0) + 1;
  const parts = Object.entries(TIER).filter(([k]) => n[k]).map(([k, label]) => `${label.toLowerCase()}: ${n[k]}`).join(", ");
  return `Kept: every backup from the last 2 days, the newest of each day for 30 days, of each week for 6 months and of each month for 2 years, up to 30 you make yourself, copies taken before deployments for 90 days, and the newest 3 pre-migration copies for good. Backups from before this policy started${st.policySince ? ` (${esc(when(st.policySince))})` : ""} are never thinned automatically.${parts ? ` Now: ${esc(parts)}.` : ""}`;
}

/* ── acts ── */
const busy = async (el, fn) => { if (el) el.disabled = true; try { return await fn(); } finally { if (el) el.disabled = false; } };
const checksText = (r) => (r.checks || r.steps || []).map((c) => `${c.ok ? "✓" : "✗"} ${c.name}${c.detail ? `: ${c.detail}` : ""}`).join("\n");
R.acts["dp-verify"] = async (el) => {
  const r = await busy(el, () => H.api.protectVerify()).catch((e) => { H.toast(e.message); return null; });
  if (!r) return false;
  await H.refresh();
  if (r.skipped) H.toast("No backups yet"); else alert(`${r.ok ? "The newest backup checks out: it restores cleanly." : "The newest backup has a problem. Your data hasn't been changed."}\n\n${checksText(r)}`);
  return false;
};
R.acts["dp-integrity"] = async (el) => {
  const r = await busy(el, () => H.api.protectIntegrity()).catch((e) => { H.toast(e.message); return null; });
  if (!r) return false;
  await H.refresh();
  alert(`${r.ok ? "Integrity checks passed." : "An integrity check failed. Nothing was changed."}\n\n${checksText(r)}`);
  return false;
};
R.acts["dp-rehearse"] = async (el) => {
  H.toast("Running a recovery test: this takes a moment");
  const r = await busy(el, () => H.api.protectRehearse()).catch((e) => { H.toast(e.message); return null; });
  if (!r) return false;
  await H.refresh();
  alert(`${r.ok ? "Recovery test passed: your newest backup and an encrypted off-site copy were both restored in isolation and matched." : "The recovery test failed. Your data hasn't been changed."}\n\n${checksText(r)}`);
  return false;
};
R.acts["dp-budget"] = async (el) => { await H.api.setBackupBudget(Number(el.dataset.v)).catch((e) => H.toast(e.message)); await H.refresh(); return false; };
R.acts["dp-kit-saved"] = async () => { await H.api.kitSaved().catch((e) => H.toast(e.message)); await H.refresh(); H.toast("Noted: recovery kit stored"); return false; };
R.acts["dp-rotate"] = async () => {
  if (!confirm("Make a new recovery key?\n\nFuture off-site copies use the new key, so you'll need to download and store the new kit. Copies already made still open with your current kit (and this server keeps the old key for them), so keep the old kit until those copies have been replaced (about six weeks).")) return false;
  const r = await H.api.rotateRecoveryKey().catch((e) => { H.toast(e.message); return null; });
  if (!r) return false;
  await H.refresh();
  H.toast("New recovery key made: download the new kit");
  return false;
};

/* ── restore: preview, the mode, the typed word ── */
R.acts["dp-restore"] = (el) => {
  const id = el.dataset.id, label = el.dataset.when;
  H.openPanel({ kind: "dp-restore", id, label, mode: "keep-newer", preview: {} });
  for (const mode of ["keep-newer", "replace"]) {
    H.api.previewRestore(id, mode).then((r) => { const p = H.panel(); if (p?.kind === "dp-restore" && p.id === id) { p.preview[mode] = r.counts; H.refreshPanel(); } })
      .catch((e) => { const p = H.panel(); if (p?.kind === "dp-restore") { p.error = e.message; H.refreshPanel(); } });
  }
  return false;
};
R.acts["dp-mode"] = (el) => { const p = H.panel(); if (p) { p.mode = el.dataset.v; H.refreshPanel(); } return false; };
const keepNewerText = (c) => (c ? [c.back ? `${plural(c.back, "record")} deleted since then come${c.back === 1 ? "s" : ""} back` : null, c.olderReplaced ? `${plural(c.olderReplaced, "record")} not touched since then go${c.olderReplaced === 1 ? "es" : ""} back to how ${c.olderReplaced === 1 ? "it was" : "they were"}` : null, c.keptNewer ? `${plural(c.keptNewer, "record")} you changed since then stay${c.keptNewer === 1 ? "s" : ""} as ${c.keptNewer === 1 ? "it is" : "they are"}` : null, c.keptOnlyNow ? `${plural(c.keptOnlyNow, "record")} added since then stay${c.keptOnlyNow === 1 ? "s" : ""}` : null, c.daysBack ? `${plural(c.daysBack, "Health day")} missing now come${c.daysBack === 1 ? "s" : ""} back` : null, c.daysKept ? `${plural(c.daysKept, "Health day")} edited since stay${c.daysKept === 1 ? "s" : ""} as now` : null, c.unchanged ? `${plural(c.unchanged, "record")} already match${c.unchanged === 1 ? "es" : ""} the backup` : null].filter(Boolean) : null);
R.panels["dp-restore"] = (ctx, p) => {
  const word = p.mode === "replace" ? "REPLACE" : "RESTORE";
  const kn = keepNewerText(p.preview["keep-newer"]);
  const rp = p.preview.replace;
  const opt = (v, title, desc) => `<button type="button" role="radio" class="dp-opt${p.mode === v ? " on" : ""}" aria-checked="${p.mode === v}" data-act="dp-mode" data-v="${v}"><b>${title}</b><span>${desc}</span></button>`;
  return `<form class="rse dp-rs" data-form="dp-restore" data-id="${esc(p.id)}" data-mode="${p.mode}">
    <header class="rse-h"><div><div class="eyebrow">Data protection</div><h2>Restore from ${esc(p.label || "this backup")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="dp-opts" role="radiogroup" aria-label="How to restore">
      ${opt("keep-newer", "Keep newer work (recommended)", "Brings back what's missing or damaged; anything you added or changed after the backup stays.")}
      ${opt("replace", "Replace everything", "A full rollback: records, Health days and settings exactly as they were then.")}
    </div>
    <div class="dp-pv" aria-live="polite">
      ${p.error ? `<p class="hint">${icon("alert")} ${esc(p.error)}</p>` : p.mode === "keep-newer"
        ? (kn ? (kn.length ? `<ul>${kn.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p class="hint">Nothing would change: your data already matches this backup.</p>`) : `<p class="hint">Working out what would change…</p>`)
        : (rp ? `<ul><li>${esc(plural(rp.records, "record"))} and ${esc(plural(rp.days, "Health day"))} as they were then</li>${rp.recordsOnlyNow ? `<li class="dp-warn">${esc(plural(rp.recordsOnlyNow, "record"))} added since then would be removed</li>` : ""}${rp.daysOnlyNow ? `<li class="dp-warn">${esc(plural(rp.daysOnlyNow, "Health day"))} added since then would be removed</li>` : ""}</ul>` : `<p class="hint">Working out what would change…</p>`)}
    </div>
    <p class="hint small">How things are right now is backed up first, so this can be undone from the list of rollback points. Your password, sign-in and connected accounts aren't affected.</p>
    <label class="kxf"><span class="kxf-l">Type ${word} to confirm</span><span class="kx-sv wide"><input name="confirm" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text" required aria-describedby="dp-word" data-focus></span></label>
    <p id="dp-word" class="hint small">A restore never happens by accident: it needs this word and a recent sign-in.</p>
    <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn ${p.mode === "replace" ? "danger" : "primary"}">${p.mode === "replace" ? "Replace everything" : "Restore"}</button></footer>
  </form>`;
};
R.forms["dp-restore"] = async (f) => {
  const mode = f.dataset.mode === "replace" ? "replace" : "keep-newer";
  const word = mode === "replace" ? "REPLACE" : "RESTORE";
  const typed = String(f.elements.confirm.value || "").trim().toUpperCase();
  if (typed !== word) { H.toast(`Type ${word} to confirm`); return; }
  const btn = f.querySelector("footer .btn:last-child");
  if (btn) btn.disabled = true;
  const label = H.panel()?.label || "the backup";
  const r = await H.api.restoreBackup(f.dataset.id, { mode, confirm: word }).catch((e) => { H.toast(e.message); return null; });
  if (btn) btn.disabled = false;
  if (!r) return;
  H.closePanel();
  H.state().localCopy = null;
  await H.refresh();
  H.toast(mode === "replace" ? `Rolled back to ${label}` : `Restored from ${label}, keeping newer work`);
};
