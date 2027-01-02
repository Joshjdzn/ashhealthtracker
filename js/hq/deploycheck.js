/* Sprint 12 §8: Deployment check (#/deploycheck). What the running server can show about itself, in one place, so a
   deployment can be verified from the inside: the version it's running, the database, how many records it can read,
   sign-in and two-step, encryption, background jobs, backups and connections. Counts, states and dates only.
   Each line says what it checked; anything the server can't know (say, whether Google still accepts a token right
   now) is shown as "last worked", never as a green light. */
import { esc, icon, header, plural } from "./kit.js";
import { R, H } from "./registry.js";

const S = { data: null, err: null, loading: false };
function load() {
  if (S.loading) return;
  S.loading = true;
  H.api.systemCheck().then((d) => { S.data = d; S.err = null; }).catch((e) => { S.err = e.message; }).finally(() => { S.loading = false; if (H.ctx().page === "deploycheck") H.render(); });
}
const ago = (iso) => { if (!iso) return "never"; const h = (Date.now() - Date.parse(iso)) / 3_600_000; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };
const line = (state, title, detail) => `<li class="dc-l ${state}"><span class="dc-s" aria-hidden="true">${icon(state === "ok" ? "check" : state === "bad" ? "alert" : "info")}</span><div><b>${esc(title)}</b><small>${detail}</small></div><em class="sr-only">${state === "ok" ? "fine" : state === "bad" ? "needs attention" : "for information"}</em></li>`;

R.pages.deploycheck = {
  title: "Deployment check",
  render: (ctx) => {
    if (!S.data && !S.err) load();
    const d = S.data;
    const head = header(ctx, { title: "Deployment check", sub: "What this running copy of Ash HQ can show about itself. Counts, states and dates only: nothing private is shown.", actions: `<button type="button" class="btn" data-act="dc-run"${S.loading ? " disabled" : ""}>${icon("refresh")}<span>${S.loading ? "Checking…" : "Check again"}</span></button>` });
    if (!d) return `${head}<section class="card"><p class="hint">${S.err ? `${icon("alert")} ${esc(S.err)}` : "Checking…"}</p></section>`;
    const jobsBad = (d.jobs?.list || []).filter((j) => j.failures > 0);
    const conns = d.connections.filter((c) => !c.synthetic);
    const connLines = conns.length ? conns.map((c) => { const sv = Object.entries(c.services); const failing = sv.filter(([, v]) => v.failing).map(([k]) => k); const last = sv.map(([, v]) => v.lastOk).filter(Boolean).sort().at(-1); return line(c.status === "auth" || failing.length ? "bad" : "info", `${c.provider}${c.kind ? ` (${c.kind})` : ""}`, c.status === "auth" ? "Asked to sign in again: reconnect on the Connections page." : `${sv.filter(([, v]) => v.allowed).map(([k]) => k).join(", ") || "no services on"}; last worked ${ago(last)}${failing.length ? `; failing: ${esc(failing.join(", "))}` : ""}.`); }).join("") : line("info", "No outside accounts connected", "Google, SimpleFIN and the like appear here once connected.");
    return `${head}
      <div class="dc-grid">
        <section class="card"><div class="cardhead"><h2 data-ico="layers">Running</h2></div><ul class="dc-list">
          ${line(d.version ? "ok" : "info", d.version ? `Version ${d.version.slice(0, 7)}` : "Version not reported", d.version ? `The commit Railway built. Compare it with the latest commit you pushed. Started ${ago(d.startedAt)}; Node ${esc(d.node)}.` : "Running outside Railway (no commit given).")}
          ${line(d.database.ok ? "ok" : "bad", d.database.ok ? `Database answers (${esc(d.database.kind)}, ${d.database.ms} ms)` : "Database didn't answer", d.database.ok ? (d.database.persistent ? "Stored persistently." : "Not persistent: data would be lost on restart.") : esc(d.database.error || ""))}
          ${line(d.records.unreadable ? "bad" : d.records.total ? "ok" : "info", `${plural(d.records.total, "record")} readable in ${plural(d.records.kinds, "kind")}`, `${d.records.days != null ? `${plural(d.records.days, "tracked day")}. ` : ""}${d.records.unreadable ? `${plural(d.records.unreadable, "kind")} couldn't be read.` : "Every kind could be read."}`)}
        </ul></section>
        <section class="card"><div class="cardhead"><h2 data-ico="shield">Sign-in and encryption</h2></div><ul class="dc-list">
          ${line(d.signIn.password ? "ok" : "bad", d.signIn.password ? "A password is set" : "No password set", `${plural(d.signIn.sessions, "signed-in device")}.`)}
          ${line(d.signIn.twoStep ? "ok" : "info", d.signIn.twoStep ? "Two-step sign-in is on" : "Two-step sign-in is off", d.signIn.twoStep ? `${plural(d.signIn.recoveryLeft, "recovery code")} left; ${plural(d.signIn.passkeys, "passkey")}.` : `Turn it on in Privacy & security. ${plural(d.signIn.passkeys, "passkey")}.`)}
          ${line(d.encryption.keyOutsideDatabase ? "ok" : "info", d.encryption.keyOutsideDatabase ? "Encryption key kept outside the database" : "Encryption key kept in the database", `Key ${esc(d.encryption.keyId || "unknown")}${d.encryption.olderKey ? "; an older key is still held for data not yet moved" : ""}. Credentials and documents are always sealed.`)}
          ${line(d.encryption.unreadableSealed ? "bad" : "info", d.encryption.recordsSealed ? "Records are encrypted at rest" : "Records aren't encrypted at rest", d.encryption.unreadableSealed ? `${plural(d.encryption.unreadableSealed, "sealed value")} couldn't be opened.` : "Switch in Privacy & security.")}
        </ul></section>
        <section class="card"><div class="cardhead"><h2 data-ico="history">Backups and jobs</h2></div><ul class="dc-list">
          ${d.backups ? line(d.backups.lastAt && Date.now() - Date.parse(d.backups.lastAt) < (d.backups.everyHours || 24) * 2 * 3_600_000 ? "ok" : "bad", d.backups.lastAt ? `Last backup ${ago(d.backups.lastAt)}` : "No backup yet", `Every ${d.backups.everyHours || "?"} h${d.backups.persistent ? "" : "; storage isn't persistent"}. Restore from Settings → Backups.`) : line("bad", "Backups didn't report", "")}
          ${d.jobs ? line(!d.jobs.scheduler ? "info" : jobsBad.length ? "bad" : "ok", !d.jobs.scheduler ? "Background jobs are off on this server" : jobsBad.length ? `${plural(jobsBad.length, "job")} failing` : "Background jobs running", d.jobs.scheduler ? `${plural(d.jobs.list.length, "job")}${d.jobs.paused ? ", all paused by you" : ""}. Last success: ${esc(d.jobs.list.map((j) => `${j.id} ${ago(j.lastOkAt)}`).slice(0, 4).join(", "))}.` : "ASH_JOBS is 0 here.") : ""}
        </ul></section>
        <section class="card"><div class="cardhead"><h2 data-ico="link">Connections</h2></div><ul class="dc-list">${connLines}</ul>
          <p class="hint small">"Last worked" is the last time a sync succeeded. Whether a provider still accepts the connection is only known at the next sync.</p></section>
      </div>
      <p class="hint small">Checked ${esc(new Date(d.checkedAt).toLocaleString())}. Also see <a href="#/connect">Connections</a>, <a href="#/automation">Automation</a> and <a href="#/settings?s=security">Privacy &amp; security</a>.</p>`;
  },
};
R.acts["dc-run"] = () => { S.data = null; load(); H.render(); return false; };
