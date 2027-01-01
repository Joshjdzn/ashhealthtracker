/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the Ecosystem section (#/ecosystem) — Specular HQ and
   Entertainment OS, connected only as the owner allows.

   For each app: status, what it offers and what you receive, what you share
   back (with a preview of exactly what would leave), the keys in both
   directions (a key Ash HQ issues is shown once; a key you paste from the
   other app is sealed on the server and never shown again), sync history,
   and disconnect (keeping or deleting what was received). A guided setup
   walks through address → key → check → choose. Everything starts off.
   Received records are read-only copies; they change only at their source.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, relDays, timeText, shortDate } from "./kit.js";
import { R, H, list } from "./registry.js";
import { APPS, PEERS, CATEGORIES, INBOUND, OUTBOUND, APP_COLOR, CONTRACT, NEVER_SHARED, bridgedSummary, VERIFY_CHECKS } from "./ecosystem.js";
import { toggle } from "./ix.js";

const E = { data: null, at: 0, loading: null, error: null, check: {}, preview: {}, issued: null, busy: "" };
function load(force = false) {
  if (E.loading) return E.loading;
  if (!force && Date.now() - E.at < 30_000) return Promise.resolve(E.data);
  E.loading = H.api.ecosystem().then((d) => { E.data = d; E.at = Date.now(); E.error = null; return d; }).catch((e) => { E.error = e.message; return null; }).finally(() => { E.loading = null; });
  return E.loading;
}
const redraw = () => { if (location.hash.startsWith("#/ecosystem")) H.render(); };
const ago = (iso, today) => { if (!iso) return "never"; const d = String(iso).slice(0, 10); return d === today ? `today, ${timeText(new Date(iso).toTimeString().slice(0, 5))}` : relDays(d, today); };
const GLYPH = { "specular-hq": "S", "entertainment-os": "E" };

/** What the card says about a peer: not set up, set up but not working, working, paused, or sample. */
function stateOf(p, sample) {
  if (sample) return ["sample", "Sample data"];
  if (!p) return ["off", "Loading"];
  if (p.paused) return ["paused", "Paused"];
  const receiving = Object.keys(p.receive || {}).length, sharing = Object.keys(p.share || {}).length;
  if (!p.url && !p.hasKey && !sharing) return ["off", "Not connected"];
  if (p.status?.lastError) return ["attention", "Needs you"];
  if (p.hasKey && p.url && receiving && p.status?.lastOk) return ["live", "Connected"];
  if (sharing && !receiving) return ["live", "Sharing only"];
  return ["ready", "Setting up"];
}

function switchList(app, dir, cats, chosen, counts = {}) {
  return `<ul class="eco-cats">${cats.map((c) => {
    const d = CATEGORIES[c];
    return `<li>${toggle({ name: `${dir}.${c}`, checked: !!chosen[c], label: d.label, hint: esc(`${d.use}${counts[c] ? ` · ${plural(counts[c], "record")} here` : ""}${d.sensitive ? " · kept off-site like money" : ""}`) })}</li>`;
  }).join("")}</ul>`;
}

function setupSteps(app, p) {
  const name = APPS[app].name;
  const ck = E.check[app];
  const step = (n, title, done, body) => `<li class="eco-step${done ? " done" : ""}"><span class="eco-sn">${done ? icon("check") : n}</span><div><b>${esc(title)}</b>${body}</div></li>`;
  return `<ol class="eco-steps">
    ${step(1, `${name}'s address`, !!p.url, `<form data-form="eco-url" data-app="${app}" class="eco-row"><span class="kx-sv"><input name="url" type="url" inputmode="url" autocomplete="off" placeholder="https://…" value="${esc(p.url || "")}" aria-label="${esc(name)} address"></span><button class="btn sm">${p.url ? "Update" : "Save"}</button></form><small class="hint">https only, a public address. Ash HQ never follows redirects to it.</small>`)}
    ${step(2, `A key from ${name}`, p.hasKey, `<form data-form="eco-keyin" data-app="${app}" class="eco-row"><span class="kx-sv"><input name="key" type="password" autocomplete="off" spellcheck="false" placeholder="${p.hasKey ? "Saved: paste a new one to replace it" : "Paste the key it issued to Ash HQ"}" aria-label="Key from ${esc(name)}"></span><button class="btn sm">${p.hasKey ? "Replace" : "Save"}</button></form><small class="hint">Create it in ${esc(name)}'s own Ecosystem settings. It's sealed here and never shown again.</small>`)}
    ${step(3, "Check the connection", ck?.ok, `<div class="eco-row"><button type="button" class="btn sm" data-act="eco-check" data-app="${app}"${p.url && p.hasKey ? "" : " disabled"}>${icon("link")}<span>Check</span></button>${ck ? `<span class="eco-ck ${ck.ok ? "ok" : "bad"}">${ck.ok ? `Speaks ${esc(CONTRACT)}; offers ${plural((ck.offers || []).length, "category", "categories")}` : esc(ck.why || "Couldn't check")}</span>` : ""}</div>`)}
    ${step(4, "Choose what to receive", Object.keys(p.receive).length > 0, `<form data-form="eco-cats" data-app="${app}" data-dir="receive">${switchList(app, "receive", INBOUND(app), p.receive, p.received)}<button class="btn sm">Save choices</button></form>`)}
    ${step(5, `Share back with ${name} (optional)`, Object.keys(p.share).length > 0, shareBlock(app, p))}
  </ol>`;
}

function shareBlock(app, p) {
  const pv = E.preview[app];
  return `<form data-form="eco-cats" data-app="${app}" data-dir="share">${switchList(app, "share", OUTBOUND(app), p.share)}
    <p class="hint small">${icon("lock")} Only times and dates, worked out from your own records. Never titles, places, people, notes, reasons, amounts, health or journals.</p>
    <div class="eco-row"><button class="btn sm">Save sharing</button><button type="button" class="btn sm ghost" data-act="eco-preview" data-app="${app}">${icon("eye")}<span>Preview what would leave</span></button></div></form>
    ${pv ? `<div class="eco-pv" aria-live="polite">${Object.entries(pv).map(([c, v]) => `<div><b>${esc(CATEGORIES[c].label)}</b> <small>${v.on ? "shared" : "not shared"} · ${plural(v.items.length, "item")}${v.items.length === 20 ? " (first 20)" : ""}</small>${v.items.length ? `<pre>${esc(JSON.stringify(v.items.slice(0, 3).map((x) => x.payload), null, 1))}</pre>` : ""}</div>`).join("")}</div>` : ""}`;
}

function keysBlock(app, p) {
  const keys = p.keys || [];
  const iss = E.issued?.app === app ? E.issued : null;
  return `${iss ? `<div class="eco-issued" role="alert"><b>Key for ${esc(APPS[app].name)}: shown once</b><code>${esc(iss.key)}</code><div class="eco-row"><button type="button" class="btn sm" data-act="eco-copy">${icon("copy")}<span>Copy</span></button><button type="button" class="btn sm ghost" data-act="eco-issued-done">I've saved it</button></div><small>Ash HQ keeps only a fingerprint. It expires ${esc(shortDate(iss.expiresAt.slice(0, 10)))}.</small></div>` : ""}
    <ul class="eco-keys">${keys.length ? keys.slice().reverse().map((k) => `<li class="k-${k.state}"><span><b>…${esc(k.id.slice(-4))}</b><small>${esc({ active: "Active", rotating: "Being replaced", rotated: "Replaced", revoked: "Revoked", expired: "Expired" }[k.state])} · made ${esc(shortDate(k.createdAt.slice(0, 10)))}${k.lastUsedAt ? ` · last used ${esc(relDays(k.lastUsedAt.slice(0, 10), H.ctx?.().today || ""))}` : " · never used"}</small></span>${k.state === "active" ? `<button type="button" class="btn xs" data-act="eco-rotate" data-app="${app}" data-id="${esc(k.id)}">Rotate</button><button type="button" class="btn xs ghost" data-act="eco-revoke" data-id="${esc(k.id)}">Revoke</button>` : k.state === "rotating" ? `<button type="button" class="btn xs ghost" data-act="eco-revoke" data-id="${esc(k.id)}">Revoke now</button>` : ""}</li>`).join("") : `<li class="hint small">No key issued. ${esc(APPS[app].name)} needs one only to read what you share.</li>`}</ul>
    <button type="button" class="btn sm" data-act="eco-issue" data-app="${app}">${icon("key")}<span>Issue a key for ${esc(APPS[app].name)}</span></button>`;
}

/** Sprint 11 §24.1: the step-by-step contract check, as last run (never assumed). */
const VSTATE = { pass: ["check", "Passed"], fail: ["x", "Failed"], warn: ["alert", "Warning"], untested: ["minus", "Not tested"] };
function verifyBlock(app, p, today) {
  const v = p.verify;
  const can = !!(p.url && p.hasKey);
  const verdict = !v ? (can ? "Not checked yet" : "Connect it first")
    : { "not-run": "Couldn't run", problems: `${v.summary.fail} problem${v.summary.fail === 1 ? "" : "s"} found`, "works-with-gaps": `Works; ${v.summary.warn ? `${v.summary.warn} warning${v.summary.warn === 1 ? "" : "s"}` : ""}${v.summary.warn && v.summary.untested ? ", " : ""}${v.summary.untested ? `${v.summary.untested} not tested` : ""}`, "all-passed": `All ${v.checks.length} checks passed` }[v.summary.verdict];
  return `<details class="eco-d eco-vf"${E.busy === `verify-${app}` || E.vopen === app || (v && v.summary.verdict === "problems") ? " open" : ""}><summary>Contract check <span class="eco-vs v-${v ? v.summary.verdict : "none"}">${esc(verdict)}</span></summary>
    <p class="hint small">Reads from ${esc(APPS[app].name)} and changes nothing: the address, keys, ${esc(CONTRACT)}, versions, categories, event shapes, cursors, paging, deletions and errors. An app is never called compatible unless this has run.</p>
    ${v ? `<p class="hint small">Checked ${esc(ago(v.at, today))}${v.url ? ` against ${esc(v.url)}` : ""}.${v.live ? "" : " <b>This ran against a test double, not a live connection.</b>"}</p>
      <ul class="eco-vl">${v.checks.map((c) => `<li class="v-${c.state}"><span class="eco-vi" aria-label="${VSTATE[c.state]?.[1] || c.state}">${icon(VSTATE[c.state]?.[0] || "minus")}</span><span><b>${esc(c.label)}</b>${c.detail ? `<small>${esc(c.detail)}</small>` : ""}</span></li>`).join("")}</ul>` : ""}
    <div class="eco-row"><button type="button" class="btn sm" data-act="eco-verify" data-app="${app}"${can && E.busy !== `verify-${app}` ? "" : " disabled"}>${icon("shield")}<span>${E.busy === `verify-${app}` ? "Checking…" : v ? "Check again" : "Run the check"}</span></button></div>
  </details>`;
}
R.acts["eco-verify"] = (el) => {
  const app = el.dataset.app;
  E.busy = `verify-${app}`; E.vopen = app; redraw();
  H.api.ecoVerify(app).then((v) => { if (E.data?.peers?.[app]) E.data.peers[app].verify = v; H.toast(v.summary.verdict === "problems" ? "The check found problems" : "Check finished"); })
    .catch((e) => H.toast(e.message)).finally(() => { E.busy = ""; redraw(); });
  return false;
};

function card(app, p, ctx, sample) {
  const [st, label] = stateOf(p, sample);
  const today = ctx.today;
  const recv = p?.received || {}, total = p?.receivedTotal || 0;
  const setup = !sample && p && (!p.url || !p.hasKey || !Object.keys(p.receive).length);
  const hist = p?.status?.history || [];
  return `<article class="eco-card eco-${st}" style="--app:${APP_COLOR[app]}" id="eco-${app}">
    <header class="eco-h"><span class="eco-g" aria-hidden="true">${GLYPH[app]}</span><div><h2>${esc(APPS[app].name)}</h2><small>${esc(APPS[app].role)}</small></div><span class="eco-st">${esc(label)}</span></header>
    <dl class="eco-facts">
      <div><dt>Received</dt><dd>${sample ? `${total} sample` : total ? plural(total, "record") : "nothing yet"}</dd></div>
      <div><dt>You share</dt><dd>${Object.keys(p?.share || {}).length ? plural(Object.keys(p.share).length, "category", "categories") : "nothing"}</dd></div>
      <div><dt>Last sync</dt><dd>${esc(ago(p?.status?.lastOk, today))}</dd></div>
      <div><dt>Next</dt><dd>${p?.url && p?.hasKey && !p?.paused ? "within 15 min" : "—"}</dd></div>
    </dl>
    ${p?.status?.lastError ? `<p class="eco-err" role="status">${icon("shield")}<span>${esc(p.status.lastError)}</span></p>` : ""}
    ${sample ? `<p class="hint small">These are sample records. ${esc(APPS[app].name)} isn't connected; nothing is sent or received in sample mode.</p>${Object.keys(recv).length ? `<ul class="eco-counts">${Object.entries(recv).map(([c, n]) => `<li><b>${n}</b> ${esc(CATEGORIES[c]?.label || c)}</li>`).join("")}</ul>` : ""}`
      : !p ? `<p class="hint">Loading…</p>`
      : setup ? `${setupSteps(app, p)}${p.url && p.hasKey ? verifyBlock(app, p, today) : ""}`
      : `<details class="eco-d" open><summary>Receiving from ${esc(APPS[app].name)}</summary><form data-form="eco-cats" data-app="${app}" data-dir="receive">${switchList(app, "receive", INBOUND(app), p.receive, recv)}<div class="eco-row"><button class="btn sm">Save choices</button><button type="button" class="btn sm ghost" data-act="eco-sync">${icon("refresh")}<span>Sync now</span></button></div></form></details>
        <details class="eco-d"><summary>Sharing with ${esc(APPS[app].name)}</summary>${shareBlock(app, p)}</details>
        <details class="eco-d"><summary>Keys</summary><p class="hint small">Key from ${esc(APPS[app].name)}: ${p.hasKey ? `saved ${esc(relDays(String(p.keyAddedAt).slice(0, 10), today))}` : "none"}.</p><form data-form="eco-keyin" data-app="${app}" class="eco-row"><span class="kx-sv"><input name="key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste a new key from ${esc(APPS[app].name)}" aria-label="New key from ${esc(APPS[app].name)}"></span><button class="btn sm">Replace</button></form><h3 class="eco-h3">Keys you issued</h3>${keysBlock(app, p)}</details>
        ${verifyBlock(app, p, today)}
        <details class="eco-d"><summary>History${hist.length ? ` · ${hist.length}` : ""}</summary>${hist.length ? `<ul class="eco-hist">${hist.map((h) => `<li class="${h.ok ? "ok" : "bad"}"><span>${esc(ago(h.at, today))}</span><small>${esc(h.note || (h.ok ? "OK" : "Failed"))}</small></li>`).join("")}</ul>` : `<p class="hint small">No syncs yet.</p>`}</details>
        <details class="eco-d"><summary>Address, pause and disconnect</summary><form data-form="eco-url" data-app="${app}" class="eco-row"><span class="kx-sv"><input name="url" type="url" value="${esc(p.url || "")}" aria-label="Address"></span><button class="btn sm">Save</button></form>
          <div class="eco-row"><button type="button" class="btn sm ghost" data-act="eco-pause" data-app="${app}" data-v="${p.paused ? "0" : "1"}">${p.paused ? "Resume" : "Pause"}</button><button type="button" class="btn sm danger" data-act="eco-disconnect" data-app="${app}">Disconnect…</button></div></details>`}
  </article>`;
}

R.pages.ecosystem = {
  title: "Ecosystem",
  render: (ctx) => {
    const st = ctx.state, sample = !!(st.demo || st.explore);
    const d = E.data;
    const demoCounts = (app) => { const rows = list(st, "bridged").filter((r) => r.app === app && !r.deleted); const by = {}; for (const r of rows) by[r.category] = (by[r.category] || 0) + 1; return { received: by, receivedTotal: rows.length, receive: {}, share: {}, keys: [], status: {} }; };
    const peerOf = (app) => (sample ? demoCounts(app) : d?.peers?.[app] || null);
    const recent = list(st, "bridged").filter((r) => !r.deleted && !r.hidden).sort((a, b) => String(b.at || "").localeCompare(String(a.at || ""))).slice(0, 8);
    return `${header(ctx, { title: "Ecosystem", sub: "Specular HQ and Entertainment OS, connected only as you allow. Each app keeps its own data, sign-in and backups; they exchange only the categories you switch on, with keys you can revoke." })}
      ${E.error ? `<p class="ix-err">Couldn't read the ecosystem settings: ${esc(E.error)}</p>` : ""}
      <nav class="eco-switch" aria-label="Your apps"><a class="on" aria-current="page"><span class="eco-g sm" style="--app:#62D4AE">A</span>Ash HQ</a>${PEERS.map((a) => { const u = !sample && d?.peers?.[a]?.url; return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer"><span class="eco-g sm" style="--app:${APP_COLOR[a]}">${GLYPH[a]}</span>${esc(APPS[a].name)}${icon("external")}</a>` : `<span class="off" title="Not connected"><span class="eco-g sm" style="--app:${APP_COLOR[a]}">${GLYPH[a]}</span>${esc(APPS[a].name)}</span>`; }).join("")}</nav>
      <div class="eco-grid">${PEERS.map((a) => card(a, peerOf(a), ctx, sample)).join("")}</div>
      ${section("Recently received", recent.length ? `<ul class="eco-recent">${recent.map((r) => { const s = bridgedSummary(r); return `<li style="--app:${APP_COLOR[r.app]}"><span class="eco-dot" aria-hidden="true"></span><span><b>${esc(s.title)}</b><small>${esc(APPS[r.app]?.name || r.app)} · ${esc(CATEGORIES[r.category]?.label || r.category)}${s.date ? ` · ${esc(shortDate(s.date))}` : ""}</small></span>${r.payload?.url ? `<a class="btn xs ghost" href="${esc(r.payload.url)}" target="_blank" rel="noopener noreferrer">Open in ${esc(APPS[r.app]?.name || "app")}</a>` : ""}</li>`; }).join("")}</ul>` : empty({ ico: "link", title: "Nothing received yet", text: "Connect an app and choose what to receive. Received items also appear on your calendar (Other apps layer) and in briefings, labelled with where they came from." }), { ico: "inbox" })}
      <details class="eco-d eco-how"><summary>How the bridge keeps your data yours</summary><ul class="hint small">
        <li>Each app decides what leaves it. Ash HQ shares only what you switch on here, worked out from your own records, and never: ${esc(NEVER_SHARED.join(", "))}.</li>
        <li>Keys are per app and per direction, expire, can be rotated with a week's overlap, and revoked at once. Keys you paste are sealed; keys Ash HQ issues are shown once.</li>
        <li>Received records are read-only copies, labelled with their source. Receiving the same change twice has no effect, older versions never replace newer ones, and deletions at the source remove the copy.</li>
        <li>Nothing Ash HQ received is ever sent on to another app, so there are no loops. Contract: ${esc(CONTRACT)}.</li></ul></details>`;
  },
  mount: () => { if (!E.data && !E.loading) load().then(redraw); else if (Date.now() - E.at > 30_000) load(true).then(redraw); },
};

/* ── actions ── */
const guard = async (fn, ok = "") => { try { await fn(); await load(true); if (ok) H.toast(ok); } catch (e) { H.toast(e.message || "That didn't work"); } redraw(); };
R.forms["eco-url"] = (f) => { const app = f.dataset.app, url = f.elements.url.value.trim(); guard(() => H.api.ecoPeer(app, { url }), "Address saved"); return false; };
R.forms["eco-keyin"] = (f) => { const app = f.dataset.app, key = f.elements.key.value; f.elements.key.value = ""; guard(() => H.api.ecoKeyIn(app, key), "Key sealed and saved"); return false; };
R.forms["eco-cats"] = (f) => {
  const app = f.dataset.app, dir = f.dataset.dir;
  const cats = dir === "receive" ? INBOUND(app) : OUTBOUND(app);
  const chosen = Object.fromEntries(cats.map((c) => [c, !!f.elements[`${dir}.${c}`]?.checked]));
  guard(() => H.api.ecoPeer(app, { [dir]: chosen }), dir === "receive" ? "Choices saved" : "Sharing saved");
  return false;
};
R.acts["eco-check"] = (el) => { const app = el.dataset.app; H.api.ecoCheck(app).then((r) => { E.check[app] = r; redraw(); }).catch((e) => { E.check[app] = { ok: false, why: e.message }; redraw(); }); return false; };
R.acts["eco-preview"] = (el) => { const app = el.dataset.app; H.api.ecoPreview(app).then((r) => { E.preview[app] = r.categories; redraw(); }).catch((e) => H.toast(e.message)); return false; };
R.acts["eco-sync"] = () => { H.toast("Syncing…"); guard(() => H.api.ecoSync().then((r) => H.toast(r.summary || "Done"))); return false; };
R.acts["eco-issue"] = (el) => { H.api.ecoIssue(el.dataset.app).then((r) => { E.issued = { app: el.dataset.app, key: r.key, expiresAt: r.expiresAt }; return load(true); }).then(redraw).catch((e) => H.toast(e.message)); return false; };
R.acts["eco-rotate"] = (el) => { H.api.ecoIssue(el.dataset.app, el.dataset.id).then((r) => { E.issued = { app: el.dataset.app, key: r.key, expiresAt: r.expiresAt }; H.toast("New key issued; the old one works for 7 more days"); return load(true); }).then(redraw).catch((e) => H.toast(e.message)); return false; };
R.acts["eco-revoke"] = (el) => { if (!confirm("Revoke this key? The other app stops being able to read from Ash HQ at once.")) return false; guard(() => H.api.ecoRevoke(el.dataset.id), "Key revoked"); return false; };
R.acts["eco-copy"] = () => { const k = E.issued?.key; if (k) navigator.clipboard?.writeText(k).then(() => H.toast("Copied"), () => H.toast("Select the key and copy it")); return false; };
R.acts["eco-issued-done"] = () => { E.issued = null; redraw(); return false; };
R.acts["eco-pause"] = (el) => { guard(() => H.api.ecoPeer(el.dataset.app, { paused: el.dataset.v === "1" }), el.dataset.v === "1" ? "Paused: nothing is sent or received" : "Resumed"); return false; };
R.acts["eco-disconnect"] = (el) => {
  const app = el.dataset.app, name = APPS[app].name;
  if (!confirm(`Disconnect ${name}? Ash HQ stops syncing with it and revokes the keys it issued to it.`)) return false;
  const del = confirm(`Also delete the records received from ${name}? (Cancel keeps them, read-only.)`);
  guard(() => H.api.ecoDisconnect(app, del), del ? `${name} disconnected; received records deleted` : `${name} disconnected; received records kept`);
  return false;
};
R.counts = R.counts || {};
export { load as loadEcosystem, E as ecosystemState };

/* ── Overview: what your other apps sent that matters in the next few days (only when something arrived) ── */
R.ovContext.push({
  id: "linked", covers: [],
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const rows = list(st, "bridged").filter((r) => !r.deleted && !r.hidden && r.payload);
    if (!rows.length) return "";
    const add = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const soon = rows.map((r) => ({ r, s: bridgedSummary(r) })).filter(({ r, s }) => s.date && s.date >= k && s.date <= add(k, r.app === "entertainment-os" ? 7 : 3) && ["deadline", "meeting", "commitment", "production", "release", "availreq"].includes(r.type))
      .sort((a, b) => a.s.date.localeCompare(b.s.date)).slice(0, 4);
    const load = rows.find((r) => r.type === "workload");
    if (!soon.length && !load) return "";
    return `<section class="card ovc-linked" aria-label="From your other apps">
      <a class="ovc-main" href="#/ecosystem"><span class="ovc-i" aria-hidden="true" style="--acc:${APP_COLOR["specular-hq"]}">${icon("network")}</span><span class="ovc-t"><small>From your other apps</small><b>${soon.length ? plural(soon.length, "thing") : "This week"} coming up</b></span></a>
      <ul class="ovc-links">${soon.map(({ r, s }) => `<li style="--app:${APP_COLOR[r.app]}"><span class="eco-dot" aria-hidden="true"></span><span><b>${esc(s.title)}</b><small>${esc(APPS[r.app].name)} · ${esc(s.date === k ? "today" : relDays(s.date, k))}</small></span></li>`).join("")}
        ${load ? `<li style="--app:${APP_COLOR[load.app]}"><span class="eco-dot" aria-hidden="true"></span><span><b>${esc(bridgedSummary(load).title)}</b><small>${esc(bridgedSummary(load).detail)}</small></span></li>` : ""}</ul>
    </section>`;
  },
});
