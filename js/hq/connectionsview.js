/* Connections (#/connections): the outside accounts Ash HQ may read from or
   act in, each with what it's allowed to do, whether it's working, and how
   to change or remove it.

   Connecting Google sends you to Google's own consent page with only the
   permissions you tick; you can add more later (Google asks again) or
   disconnect, which revokes access at Google and deletes the synced copies.
   A synthetic test account fills the Inbox and calendar with invented data
   so everything can be tried first; it is labelled everywhere and never
   presented as a real account. Tokens never reach this page. */

import { esc, icon, header, plural, empty } from "./kit.js";
import { R, H } from "./registry.js";
import { ago } from "../metrics.js";
import { gcalAccounts, loadGcals } from "./gcalview.js";

const c = { data: null, loading: false, at: 0, error: null };
async function load(force = false) {
  if (c.loading || (!force && c.data && Date.now() - c.at < 20_000)) return;
  c.loading = true;
  try { [c.data] = await Promise.all([H.api.connections(), loadGcals(true)]); c.error = null; } catch (e) { c.error = e.message; }
  c.loading = false; c.at = Date.now();
  H.render();
}
export const connectionsCache = c;

const STATUS = { ok: ["Working", "ok"], waiting: ["Waiting for first sync", "calm"], rate: ["Paused: Google asked to slow down", "warn"], error: ["Failing", "bad"], auth: ["Reconnect needed", "bad"], permission: ["Needs a permission", "warn"], off: ["Not allowed", "calm"] };
const PERM_ORDER = ["mail.read", "mail.modify", "mail.send", "cal.read", "cal.write"];

function serviceRow(conn, s, name) {
  const v = conn.services[s];
  if (!v) return "";
  const [label, cls] = v.running ? ["Syncing now…", "calm"] : STATUS[v.allowed ? v.status : "off"] || [v.status, "calm"];
  return `<li class="cn-svc">
    <span class="cn-sname">${icon(s === "mail" ? "mail" : "calendar")}${esc(name)}</span>
    <span class="hq-chip ${cls}">${esc(label)}</span>
    <span class="cn-when">${v.lastOk ? `Last synced ${esc(ago(new Date(v.lastOk)))}` : v.allowed ? "Not synced yet" : "Not allowed for this account"}${v.stats?.fetched ? ` · ${plural(v.stats.fetched, "item")} last time` : ""}${v.phase === "initial" && v.lastOk ? " · first read still going" : ""}</span>
    ${v.lastError && v.status !== "ok" ? `<span class="cn-err">${esc(v.lastError.message)}</span>` : ""}
    ${v.allowed ? `<span class="cn-sact"><button type="button" class="btn sm" data-act="cn-sync" data-id="${conn.id}" data-v="${s}"${v.running ? " disabled" : ""}>Sync now</button>
      <button type="button" class="switch${v.on ? " on" : ""}" role="switch" aria-checked="${v.on}" aria-label="Sync ${esc(name)} automatically" data-act="cn-svc" data-id="${conn.id}" data-v="${s}"><i></i></button></span>` : ""}
  </li>`;
}

/** Each Google calendar of an account: shown here or not, and private or not (private keeps its events
    off-site, out of search and never named in notifications, like a private event). */
function calRows(conn) {
  const acct = (gcalAccounts() || []).find((a) => a.id === conn.id);
  if (!acct?.calendars.length) return "";
  return `<ul class="cn-cals" aria-label="Calendars in ${esc(conn.account)}">${acct.calendars.map((k) => `<li>
    <span class="cn-cdot" style="--cc:${esc(k.color || "var(--a-time)")}"></span>
    <span class="cn-cname"><b>${esc(k.name)}</b><em>${k.writable ? "Can be changed here" : ["owner", "writer"].includes(k.role) ? "Read only (permission not given)" : "Read only"}</em></span>
    <label class="chk sm"><input type="checkbox" data-act="cn-cal" data-id="${conn.id}" data-cal="${esc(k.id)}" data-f="private"${k.private ? " checked" : ""}${k.on ? "" : " disabled"}><i></i>Private</label>
    <button type="button" class="switch${k.on ? " on" : ""}" role="switch" aria-checked="${k.on}" aria-label="Show ${esc(k.name)}" data-act="cn-cal" data-id="${conn.id}" data-cal="${esc(k.id)}" data-f="on"><i></i></button>
  </li>`).join("")}</ul>`;
}
R.acts["cn-cal"] = async (el) => {
  const acct = (gcalAccounts() || []).find((a) => a.id === el.dataset.id);
  if (!acct) return false;
  const cals = Object.fromEntries(acct.calendars.map((k) => [k.id, k.on]));
  const priv = Object.fromEntries(acct.calendars.map((k) => [k.id, !!k.private]));
  const k = acct.calendars.find((x) => x.id === el.dataset.cal);
  if (el.dataset.f === "on") cals[k.id] = !k.on; else priv[k.id] = !k.private;
  try {
    await H.api.putConnection(acct.id, { services: { calendar: { options: { cals, priv } } } });
    H.toast(el.dataset.f === "on" ? (cals[k.id] ? `Showing “${k.name}”` : `“${k.name}” hidden: its events are removed here, not in Google`) : priv[k.id] ? `“${k.name}” is private: kept off-site, out of search and notifications` : `“${k.name}” is no longer private`);
    await H.api.syncConnection(acct.id, "calendar");
    await H.refresh();
  } catch (e) { H.toast(e.message); }
  load(true);
  return false;
};

function card(conn, perms) {
  const missing = PERM_ORDER.filter((p) => !conn.perms.includes(p) && !(p === "mail.read" && conn.perms.includes("mail.modify")));
  return `<article class="card cn" id="cn-${conn.id}">
    <header class="cn-h">
      <span class="cn-logo ${conn.synthetic ? "synth" : "google"}" aria-hidden="true">${conn.synthetic ? "S" : "G"}</span>
      <div class="cn-who"><b>${esc(conn.name)}</b><span>${esc(conn.providerName)} · ${esc(conn.account)}${conn.synthetic ? ` · <em class="ix-synth">invented data, not a real account</em>` : ""}</span></div>
      ${conn.status === "auth" ? `<span class="hq-chip bad">Reconnect needed</span>` : ""}
    </header>
    <ul class="cn-svcs">${serviceRow(conn, "mail", "Email")}${serviceRow(conn, "calendar", "Calendar")}</ul>
    ${calRows(conn)}
    <div class="cn-perms"><span class="hs-l">Allowed</span>${conn.perms.length ? conn.perms.filter((p) => perms[p]).map((p) => `<span class="cn-perm" title="${esc(perms[p].detail)}">${esc(perms[p].label)}</span>`).join("") : "<em>nothing</em>"}</div>
    <form class="cn-edit" data-form="cn-edit" data-id="${conn.id}">
      <label class="field"><span>Name</span><span class="inp"><input name="name" value="${esc(conn.name)}" maxlength="60"></span></label>
      <label class="field"><span>This account is</span><span class="inp"><select name="kind"><option value="personal"${conn.kind === "personal" ? " selected" : ""}>Personal</option><option value="business"${conn.kind === "business" ? " selected" : ""}>Business</option></select></span></label>
      <button type="submit" class="btn sm">Save</button>
    </form>
    <div class="cn-foot">
      ${!conn.synthetic && (missing.length || conn.status === "auth") ? `<details class="cn-more"><summary class="btn sm">${conn.status === "auth" ? "Reconnect" : "Allow more"}</summary>
        <form class="cn-grant" data-form="cn-grant" data-id="${conn.id}" data-hint="${esc(conn.account)}">
          ${(conn.status === "auth" ? PERM_ORDER : missing).map((p) => `<label class="hq-check"><input type="checkbox" name="perm" value="${p}"${conn.perms.includes(p) ? " checked" : ""}> <span><b>${esc(perms[p].label)}</b><em>${esc(perms[p].detail)}</em></span></label>`).join("")}
          <button type="submit" class="btn sm primary">Continue to Google</button>
        </form></details>` : ""}
      <button type="button" class="btn sm ghost" data-act="cn-del" data-id="${conn.id}" data-name="${esc(conn.name)}" data-synth="${conn.synthetic ? 1 : 0}">Disconnect</button>
    </div>
  </article>`;
}

R.pages.connections = {
  title: "Connections",
  render: (ctx) => {
    const d = c.data;
    const p = ctx.params || {};
    const notice = p.connected ? `<div class="banner ok" role="status"><span><b>Connected.</b> The first sync has started; mail and events appear as they arrive.</span></div>` : p.error ? `<div class="banner" role="alert"><span><b>Not connected.</b> ${esc(p.error)}</span></div>` : "";
    const head = header(ctx, { title: "Connections", sub: "Outside accounts Ash HQ may read from or act in. You choose each permission; tokens stay sealed on the server and never reach this page." });
    if (!d) return `${head}${notice}${c.error ? `<p class="ix-err">${esc(c.error)}</p>` : `<div class="ix-skel">${"<i></i>".repeat(3)}</div>`}`;
    const g = d.providers.google;
    const perms = d.perms;
    const list = d.connections;
    return `${head}${notice}
      ${list.length ? list.map((x) => card(x, perms)).join("") : `<section class="card">${empty({ ico: "link", title: "Nothing connected yet", text: "Connect your Google account for Inbox and Calendar, or try everything first with a synthetic test account." })}</section>`}
      <div class="hq-cols"><div class="col">
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="pulse">Connect Google (Gmail, Calendar)</h2></div>
          ${g.configured ? `<form data-form="cn-google" class="cn-grant">
            <p class="hint small">Start with reading only; add organising, sending or calendar changes whenever you want them. Google shows exactly what you're allowing. Several Google accounts can be connected.</p>
            ${PERM_ORDER.map((k) => `<label class="hq-check"><input type="checkbox" name="perm" value="${k}"${k === "mail.read" || k === "cal.read" ? " checked" : ""}> <span><b>${esc(perms[k].label)}</b><em>${esc(perms[k].detail)}</em></span></label>`).join("")}
            <div class="formfoot"><button type="submit" class="btn primary">${icon("link")}<span>Continue to Google</span></button></div>
          </form>` : `<div class="cn-setup"><p><b>Not set up on this server yet.</b> Connecting Google needs your own Google Cloud OAuth client, so no one else's app ever holds your access.</p>
            <ol><li>Create an OAuth client (type “Web application”) in Google Cloud Console and enable the Gmail and Google Calendar APIs.</li>
            <li>Add this redirect address: <code>${esc(g.redirectUri || "https://<your site>/api/connect/google/callback")}</code></li>
            <li>On Railway, set ${g.needs.map((n) => `<code>${esc(n)}</code>`).join(", ") || "the variables"}${d.providers.vault !== "TOKEN_KEY" ? " and <code>TOKEN_KEY</code> (any long random text; it seals the tokens)" : ""}, then redeploy.</li></ol>
            <p class="hint small">The full steps, and what Google's “Testing” mode means (access lapses after 7 days), are in OWNER_SETUP.md.</p></div>`}
        </section>
      </div><div class="col">
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="grid">Try it with invented data</h2></div>
          <p class="hint">A synthetic test account runs the real Gmail and Calendar connectors against a stand-in for Google, filled with made-up messages and events (bank notices, orders, a flight, friends asking things). It's labelled “synthetic” everywhere and can be removed at any time.</p>
          <form data-form="cn-synth" class="cn-synth"><label class="field"><span>Kind</span><span class="inp"><select name="preset"><option value="personal">Personal mailbox</option><option value="business">Business mailbox</option></select></span></label><button type="submit" class="btn">Add a synthetic account</button></form>
        </section>
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="shield">How access is kept</h2></div>
          <ul class="fresh"><li>Tokens are sealed with ${d.providers.vault === "TOKEN_KEY" ? "your TOKEN_KEY" : "the session secret (setting TOKEN_KEY on Railway is stronger)"} and never sent to the browser, logs or backups.</li>
          <li>Synced mail isn't part of backups or exports: it comes back from Google.</li>
          <li>Disconnecting revokes Ash HQ's access at Google and deletes the synced copies.</li>
          <li>Nothing is sent, changed or deleted at Google unless you press the button for it.</li></ul>
        </section>
      </div></div>`;
  },
  mount: () => { load(); if (c.data?.connections?.some((x) => Object.values(x.services).some((s) => s.running || s.status === "waiting"))) setTimeout(() => load(true), 4000); },
};

R.forms["cn-google"] = (f) => {
  const perms = [...f.querySelectorAll("input[name=perm]:checked")].map((x) => x.value);
  if (!perms.length) { H.toast("Tick at least one permission"); return; }
  location.href = `/api/connect/google/start?perms=${encodeURIComponent(perms.join(","))}`;
};
R.forms["cn-grant"] = (f) => {
  const perms = [...f.querySelectorAll("input[name=perm]:checked")].map((x) => x.value);
  if (!perms.length) { H.toast("Tick at least one permission"); return; }
  location.href = `/api/connect/google/start?perms=${encodeURIComponent(perms.join(","))}&conn=${encodeURIComponent(f.dataset.id)}&hint=${encodeURIComponent(f.dataset.hint || "")}`;
};
R.forms["cn-synth"] = async (f) => {
  try { await H.api.addSynthetic(f.elements.preset.value); H.toast("Synthetic account added; its invented mail is loading"); } catch (e) { H.toast(e.message); }
  await load(true);
  setTimeout(() => load(true), 2500);
};
R.forms["cn-edit"] = async (f) => {
  try { await H.api.putConnection(f.dataset.id, { name: f.elements.name.value, kind: f.elements.kind.value }); H.toast("Saved"); } catch (e) { H.toast(e.message); }
  load(true);
};
R.acts["cn-sync"] = async (el) => {
  el.disabled = true;
  try {
    const r = await H.api.syncConnection(el.dataset.id, el.dataset.v);
    const res = r.results?.[el.dataset.v];
    H.toast(res?.ok ? `Up to date${res.fetched ? `: ${plural(res.fetched, "new item")}` : ""}` : `Didn't sync: ${res?.error || res?.reason || "see the status"}`);
  } catch (e) { H.toast(e.message); }
  load(true);
  return false;
};
R.acts["cn-svc"] = async (el) => {
  const conn = c.data?.connections.find((x) => x.id === el.dataset.id);
  const on = !conn?.services[el.dataset.v]?.on;
  try { await H.api.putConnection(el.dataset.id, { services: { [el.dataset.v]: { on } } }); H.toast(on ? "Syncing automatically" : "Automatic sync off (Sync now still works)"); } catch (e) { H.toast(e.message); }
  load(true);
  return false;
};
R.acts["cn-del"] = async (el) => {
  const synth = el.dataset.synth === "1";
  if (!confirm(synth ? `Remove “${el.dataset.name}”? Its invented mail and events go with it.` : `Disconnect “${el.dataset.name}”? Ash HQ's access is revoked at Google and the synced mail and events are deleted here. Nothing in your Google account is deleted.`)) return false;
  try {
    const r = await H.api.deleteConnection(el.dataset.id);
    H.toast(synth ? "Removed" : r.revoked === false ? "Disconnected here; Google didn't confirm the revoke, so remove Ash HQ under your Google Account → Security → Third-party access too" : "Disconnected and revoked at Google");
  } catch (e) { H.toast(e.message); }
  load(true);
  return false;
};
