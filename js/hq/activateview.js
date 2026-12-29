/* ──────────────────────────────────────────────────────────────────────────
   Get connected (#/activate): the ten steps from a fresh install to your
   real accounts, each with its actual state, read from the server, never
   assumed:
     Not set up · Ready to connect · Connected · Syncing · Needs attention ·
     Permission expired · Unavailable · Fully verified
   "Fully verified" means a real (not synthetic) connection has completed a
   sync with Google's account id confirmed, or the key is dedicated and
   everything has moved to it. Nothing here is verified by tests alone.

   Values you need elsewhere (the callback address, the site address, the
   APIs to switch on) can be copied. Secrets are never asked for here: they
   go into Railway's Variables or Google's own pages.

   Below the steps, a health check per connection: permissions, last
   success, records synced, errors and what it needs.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, plural } from "./kit.js";
import { R, H } from "./registry.js";

const A = { data: null, loading: false, at: 0, open: null };
function load(force = false) {
  if (A.loading || (!force && A.data && Date.now() - A.at < 15_000)) return;
  A.loading = true;
  H.api.activation().then((d) => { A.data = d; A.at = Date.now(); }).catch((e) => { A.data = A.data || { error: e.message }; })
    .finally(() => { A.loading = false; if (H.ctx()?.page === "activate") H.render(); });
}
export const activationCache = A;

const ST = {
  none: ["Not set up", "calm"], ready: ["Ready to authorize", "acc"], connected: ["Connected", "ok"], syncing: ["Syncing", "calm"],
  attention: ["Needs attention", "warn"], expired: ["Permission expired", "bad"], unavailable: ["Unavailable", "calm"], verified: ["Fully verified", "ok"], optional: ["Optional", "calm"],
};
const chip = (k, ready) => `<span class="hq-chip ${ST[k][1]} act-st st-${k}">${k === "verified" ? icon("check") : ""}${esc(k === "ready" && ready ? ready : ST[k][0])}</span>`;
const copy = (v, label = "Copy") => `<span class="act-copy"><code>${esc(v)}</code><button type="button" class="btn sm ghost" data-act="act-copy" data-v="${esc(v)}" aria-label="${esc(label)}">${icon("clip")}<span>Copy</span></button></span>`;
const ago = (iso) => { if (!iso) return "never"; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

/** One service of one connection → a step state. Synthetic accounts never count as verified. */
function svcState(c, s) {
  const v = c.services?.[s];
  if (!v?.allowed) return null;
  if (c.status === "auth" || v.status === "auth") return "expired";
  if (["error", "setup", "permission", "rate"].includes(v.status)) return "attention";
  if (v.running || !v.lastOk) return "syncing";
  return !c.synthetic && (c.provider !== "google" || c.identity === "verified") ? "verified" : "connected";
}
const best = (states) => ["expired", "attention", "verified", "connected", "syncing"].find((k) => states.includes(k)) || null;

function steps(d) {
  const real = d.connections.filter((c) => !c.synthetic);
  const google = real.filter((c) => c.provider === "google");
  const mail = google.filter((c) => c.services.mail?.allowed);
  const cal = google.filter((c) => c.services.calendar?.allowed);
  const sf = real.filter((c) => c.provider === "simplefin");
  const g = d.google;
  const out = [];
  // 1. the key
  const k = d.key;
  out.push({ id: "key", title: "A dedicated encryption key", state: k.state === "changed" ? "attention" : !k.dedicated ? "none" : d.migration.pending ? "syncing" : "verified",
    why: k.dedicated ? (d.migration.pending ? `${plural(d.migration.pending, "item")} are still moving to it.` : "Tokens, email, drafts and document files are sealed with your own key.") : "Seals tokens, email and documents with a key kept outside the database. Do this first: it takes two minutes.",
    how: `<ol><li>Railway → your Ash HQ service → <b>Variables</b> → <b>New variable</b>.</li><li>Name ${copy("TOKEN_KEY")} and, as its value, a long random string (a Mac or Linux terminal makes one with ${copy("openssl rand -base64 48")}). Save it in your password manager <i>before</i> you save it on Railway.</li><li>Railway redeploys; this step turns green once everything has moved to the new key.</li></ol>`,
    action: `<a class="btn sm" href="#/security">${icon("shield")}<span>Privacy &amp; security</span></a>` });
  // 2. Google's OAuth client
  out.push({ id: "google", title: "Google sign-in for Ash HQ", state: !g.configured ? "none" : google.some((c) => c.identity === "verified" && Object.values(c.services).some((v) => v.lastOk)) ? "verified" : "ready",
    why: g.configured ? "Your own Google Cloud client is set up: Ash HQ can ask Google for access." : `Needs ${g.needs.length ? g.needs.join(", ") : "a Google OAuth client"} on Railway. About 15 minutes in Google Cloud.`,
    how: `<ol>
      <li>Open <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener noreferrer">Google Cloud</a> and create a project (any name, like “Ash HQ”).</li>
      <li>APIs &amp; Services → Library: enable <b>Gmail API</b> and <b>Google Calendar API</b>.</li>
      <li>Google Auth Platform (OAuth consent screen): app name, your email; audience <b>External</b>; add yourself as a test user.</li>
      <li>Clients → Create client → <b>Web application</b>. Authorised JavaScript origin: ${copy(g.origin)} Authorised redirect URI: ${copy(g.callback)}</li>
      <li>Railway → Variables: ${copy("GOOGLE_CLIENT_ID")} and ${copy("GOOGLE_CLIENT_SECRET")} from that client${g.redirectUri ? "" : `, and ${copy("PUBLIC_URL")} = ${copy(g.here)}`}. Paste them only there.</li>
      <li>While Google lists the app as <b>Testing</b>, Google ends the access every 7 days. To avoid reconnecting weekly, set it to <b>In production</b> (no review needed for your own use; Google shows an “unverified app” notice you can pass).</li></ol>`,
    action: "" });
  // 3. first Gmail
  out.push({ id: "gmail", title: "Your first Gmail account", state: !g.configured ? "unavailable" : !mail.length ? "ready" : best(mail.map((c) => svcState(c, "mail"))),
    why: mail.length ? `${mail[0].account}${mail.length > 1 ? ` and ${plural(mail.length - 1, "more")}` : ""}.` : g.configured ? "Start read-only: tick “Read your email”. Organising and sending can be added later." : "Waits for step 2.",
    how: "", action: g.configured ? `<a class="btn sm${mail.length ? "" : " primary"}" href="/api/connect/google/start?perms=mail.read,cal.read">${icon("link")}<span>${mail.length ? "Connect again" : "Connect Gmail"}</span></a>` : "" });
  // 4. more Gmail
  out.push({ id: "gmail2", title: "More Gmail accounts", state: !g.configured ? "unavailable" : mail.length > 1 ? best(mail.slice(1).map((c) => svcState(c, "mail"))) : "optional",
    why: mail.length > 1 ? `${plural(mail.length, "account")} in one Inbox, each kept separate.` : "Personal and business accounts sit in one Inbox and stay apart. On Google's screen, pick the other account.",
    how: "", action: g.configured && mail.length ? `<a class="btn sm" href="/api/connect/google/start?perms=mail.read&amp;pick=1">${icon("plus")}<span>Add another account</span></a>` : "" });
  // 5. calendar
  out.push({ id: "calendar", title: "Google Calendar", state: !g.configured ? "unavailable" : !cal.length ? "ready" : best(cal.map((c) => svcState(c, "calendar"))),
    why: cal.length ? `${d.health.filter((h) => cal.some((c) => c.id === h.id)).reduce((n, h) => n + (h.counts.events || 0), 0)} events from ${plural(cal.length, "account")}. Choose calendars and mark private ones in Connections.` : "Read-only to start. A calendar you already subscribe to by its iCal address shows once, not twice.",
    how: "", action: `${g.configured ? `<a class="btn sm" href="/api/connect/google/start?perms=cal.read${mail[0] ? `&amp;conn=${encodeURIComponent(mail[0].id)}` : ""}">${icon("calendar")}<span>${cal.length ? "Connect another" : "Connect Calendar"}</span></a>` : ""}<a class="btn sm ghost" href="#/setup">${icon("clock")}<span>Working hours and focus time</span></a>` });
  // 6. more permissions
  const extra = google.filter((c) => c.perms.some((p) => ["mail.modify", "mail.send", "cal.write"].includes(p)));
  out.push({ id: "perms", title: "Organise, send and change events", state: !google.length ? "unavailable" : extra.length ? "connected" : "optional",
    why: extra.length ? extra.map((c) => `${c.account}: ${c.perms.filter((p) => ["mail.modify", "mail.send", "cal.write"].includes(p)).map((p) => ({ "mail.modify": "organise", "mail.send": "send", "cal.write": "change events" }[p])).join(", ")}`).join(" · ") : "Each is its own permission and its own button press. Ash HQ never sends or deletes on its own.",
    how: "", action: google.length ? `<a class="btn sm" href="#/connections">${icon("sliders")}<span>Choose in Connections</span></a>` : "" });
  // 7. financial history
  const f = d.finance;
  out.push({ id: "history", title: "Your financial history", ready: "Ready to start", state: f.imports || f.txns ? "connected" : "ready",
    why: f.imports || f.txns ? `${plural(f.txns, "transaction")} across ${plural(f.accounts, "account")}${f.holdings ? `, ${plural(f.holdings, "holding")}` : ""}${f.business ? ` (${f.business} business)` : ""}.` : "Download CSV files from Chase, Fidelity, Vanguard, Robinhood or Coinbase and import them: you see a preview first, and duplicates are skipped.",
    how: "", action: `<a class="btn sm" href="#/transactions">${icon("upload")}<span>Import a file</span></a>` });
  // 8. aggregator
  out.push({ id: "simplefin", title: "Automatic bank sync (SimpleFIN)", state: !sf.length ? "optional" : best(sf.map((c) => svcState(c, "finance"))),
    why: sf.length ? `${sf.map((c) => c.name).join(", ")}. Choose where each account goes in Connections.` : "Optional and paid ($15 a year at the SimpleFIN Bridge; check before paying). Read-only: it can't move money. CSV files work without it.",
    how: "", action: `<a class="btn sm" href="#/connections">${icon("wallet")}<span>${sf.length ? "Connections" : "Set it up"}</span></a>` });
  // 9. Ask Ash
  out.push({ id: "ask", ready: "Ready to turn on", title: "Ask Ash (optional)", state: !d.ai.keySet ? (d.ai.on ? "attention" : "optional") : d.ai.on ? "connected" : "ready",
    why: d.ai.on ? `${plural(d.ai.allowed, "category")} allowed${d.ai.keySet ? "" : ", but there's no Anthropic key yet"}.` : "Off until you turn it on. It sees only the categories you tick, within your limits, and keeps a record of what was sent.",
    how: "", action: `<a class="btn sm" href="#/ask">${icon("spark")}<span>Ask Ash</span></a>` });
  // 10. rules
  out.push({ id: "rules", title: "A few useful automations", state: d.rules.on ? "connected" : "optional",
    why: d.rules.on ? `${plural(d.rules.on, "rule")} on.` : "Start with ones that only sort and remind inside Ash HQ. None is switched on for you.",
    how: "", action: `<a class="btn sm" href="#/rules">${icon("bolt")}<span>Templates</span></a>` });
  return out;
}

function healthCard(d) {
  if (!d.connections.length) return "";
  const PERM = { "mail.read": "read mail", "mail.modify": "organise", "mail.send": "send", "cal.read": "see calendars", "cal.write": "change events", "fin.read": "read balances" };
  return `<section class="card act-health"><h2 data-ico="pulse">Connection health</h2>
    <div class="act-hl">${d.connections.map((c) => {
      const h = d.health.find((x) => x.id === c.id) || { counts: {} };
      const svcs = Object.entries(c.services).filter(([, v]) => v.allowed);
      const errs = svcs.filter(([, v]) => v.lastError && v.status !== "ok");
      const needs = [c.status === "auth" && "Reconnect: the access stopped working", ...svcs.filter(([, v]) => v.status === "setup").map(([, v]) => v.lastError?.message), ...svcs.filter(([, v]) => v.status === "permission").map(([s]) => `A permission for ${s}`)].filter(Boolean);
      const counts = [h.counts.threads != null && `${h.counts.threads} conversations (${h.counts.messages} messages)`, h.counts.events != null && `${h.counts.events} events from ${plural(h.calendars, "calendar")}`, h.counts.accounts != null && `${plural(h.counts.accounts, "account")}, ${plural(h.counts.txns, "transaction")}`].filter(Boolean);
      return `<article class="act-conn">
        <header><b>${esc(c.name)}</b><span class="hint small">${esc(c.providerName)}${c.synthetic ? " · invented test data" : ""}${c.identity === "verified" ? " · account id confirmed" : ""}</span>${chip(best(svcs.map(([s]) => svcState(c, s))) || "none")}</header>
        <dl>
          <dt>Permissions</dt><dd>${c.perms.length ? c.perms.map((p) => `<span class="hq-chip">${esc(PERM[p] || p)}</span>`).join(" ") : "None"}</dd>
          <dt>Last success</dt><dd>${svcs.map(([s, v]) => `${esc({ mail: "Email", calendar: "Calendar", finance: "Bank" }[s] || s)} ${esc(ago(v.lastOk))}`).join(" · ") || "Nothing allowed yet"}</dd>
          <dt>Synced here</dt><dd>${esc(counts.join(" · ") || "Nothing yet")}${h.recovered ? ` <span class="hint small">(last recovery ${esc(ago(h.recovered.at))}: ${h.recovered.removed} removed, ${h.recovered.relabeled} updated)</span>` : ""}</dd>
          ${errs.length ? `<dt>Errors</dt><dd class="act-err">${errs.map(([, v]) => esc(v.lastError.message)).join("<br>")}</dd>` : ""}
          ${needs.length ? `<dt>Needs</dt><dd>${needs.map(esc).join("<br>")}</dd>` : ""}
        </dl>
      </article>`;
    }).join("")}</div>
    <p class="hint small">Synthetic accounts run the same code with invented data: they never count as verified.</p>
  </section>`;
}

R.pages.activate = {
  title: "Get connected",
  render: (ctx) => {
    const d = A.data;
    const head = header(ctx, { title: "Get connected", sub: "From a fresh start to your real accounts, one step at a time. Each step shows its actual state." });
    if (!d) return `${head}<section class="card"><p class="hint">Checking each step…</p></section>`;
    if (d.error) return `${head}<section class="card"><p class="ix-err">${esc(d.error)}</p></section>`;
    const list = steps(d);
    const done = list.filter((s) => ["verified", "connected"].includes(s.state)).length;
    const next = list.find((s) => ["none", "ready", "attention", "expired"].includes(s.state));
    const open = A.open ?? next?.id;
    return `${head}
      <section class="card act-sum"><div class="act-meter" style="--p:${done / list.length}"><b>${done}</b><span>of ${list.length}</span></div>
        <div><h3 class="act-next">${next ? `Next: ${esc(next.title.toLowerCase())}` : "Everything you chose is connected"}</h3><p class="hint">${next ? esc(next.why) : "Optional steps can wait. The health check below shows each connection's state."}</p></div></section>
      <ol class="act-steps">${list.map((s, i) => `<li class="act-step st-${s.state}${open === s.id ? " open" : ""}">
        <button type="button" class="act-row" data-act="act-open" data-v="${s.id}" aria-expanded="${open === s.id}"><span class="act-n">${["verified", "connected"].includes(s.state) ? icon("check") : i + 1}</span><span class="act-t"><b>${esc(s.title)}</b><em>${esc(s.why)}</em></span>${chip(s.state, s.ready)}</button>
        ${open === s.id ? `<div class="act-body">${s.how}<div class="act-acts">${s.action}</div></div>` : ""}
      </li>`).join("")}</ol>
      ${healthCard(d)}
      <p class="hint small act-foot">${icon("lock")} Never paste a password, client secret, token or bank address into a chat or into this page's notes. Railway's Variables and Google's own pages are the only places they go.</p>`;
  },
  mount: () => { load(); },
};
R.acts["act-open"] = (el) => { const cur = A.open ?? null; A.open = cur === el.dataset.v ? "" : el.dataset.v; H.render(); return false; };
R.acts["act-copy"] = (el) => {
  navigator.clipboard?.writeText(el.dataset.v).then(() => H.toast("Copied"), () => H.toast("Couldn't copy: select it and copy instead"));
  return false;
};
