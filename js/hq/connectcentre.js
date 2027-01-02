/* ──────────────────────────────────────────────────────────────────────────
   Sprint 09: the Connections Centre (#/connect). Every outside account in one
   place: what it gives you, how it connects, when it last worked, what went
   wrong, how often it syncs, what's covered, what it may do, whether you need
   to act, and the file import you can use instead. Statuses come from real
   facts (integrations.js); nothing claims to work until it has.
   Connecting, reconnecting and disconnecting Google and SimpleFIN happen on
   the Connections page, which this links to.
   ────────────────────────────────────────────────────────────────────────── */
import { R, H, list } from "./registry.js";
import { hqOf } from "./records.js";
import { CATALOG, CATEGORY, integrationStatus } from "./integrations.js";
import { esc, icon, header, relDays, plural, timeText } from "./kit.js";

const C = { data: null, at: 0, loading: null, error: null };
function load(force = false) {
  const st = H.state();
  if (st.demo || st.explore) return Promise.resolve(null);
  if (C.loading) return C.loading;
  if (!force && Date.now() - C.at < 60_000) return Promise.resolve(C.data);
  C.loading = H.api.connections().then((d) => { C.data = d; C.at = Date.now(); C.error = null; return d; }).catch((e) => { C.error = e.message; return null; }).finally(() => { C.loading = null; });
  return C.loading;
}

const when = (iso, today) => { if (!iso) return "never"; const d = String(iso).slice(0, 10); return d === today && String(iso).length > 10 ? `today, ${timeText(new Date(iso).toTimeString().slice(0, 5))}` : relDays(d, today); };
const STATE_TXT = { live: "Working", attention: "Needs you", ready: "Ready", files: "From files", off: "Not set up" };

function facts(ctx) {
  const st = ctx.state, hq = hqOf(st);
  return {
    today: ctx.today, conns: C.data?.connections || [], google: { configured: !!C.data?.providers?.google?.configured },
    apple: st.demo || st.explore ? null : st.lastSync, ai: { key: !!ctx.settings?.food?.anthropic?.set, on: !!hq.ai?.on }, weather: hq.weather, feeds: hq.radar?.feeds || [],
    accounts: list(st, "account"), txns: list(st, "txn"), holdings: list(st, "holding"), peers: list(st, "peer"), imports: hq.wealth?.imports || [],
  };
}

function card(e, s, ctx) {
  return `<article class="ccn ccn-${s.state}" data-flip="ccn:${e.id}">
    <header class="ccn-h"><span class="ccn-i">${icon(e.ico)}</span><div><h3>${esc(e.name)}</h3><small class="ccn-cat">${esc(CATEGORY[e.cat])}</small></div><span class="ccn-st">${esc(STATE_TXT[s.state])}</span></header>
    <p class="ccn-l"><b>${esc(s.label)}</b>${s.last ? ` · last ${esc(when(s.last, ctx.today))}` : ""}</p>
    ${s.error ? `<p class="ccn-err" role="status">${icon("shield")}<span>${esc(s.error)}</span></p>` : ""}
    ${s.manual ? `<p class="ccn-todo">${icon("check")}<span>${esc(s.manual)}</span></p>` : ""}
    <details class="ccn-more"><summary>Details</summary>
      <dl>
        <div><dt>How it connects</dt><dd>${esc(e.route)}</dd></div>
        <div><dt>Gives you</dt><dd>${e.can.map(esc).join("; ")}</dd></div>
        ${s.coverage.length ? `<div><dt>Covered now</dt><dd>${s.coverage.map(esc).join("; ")}</dd></div>` : ""}
        <div><dt>Syncs</dt><dd>${esc(e.every)}</dd></div>
        <div><dt>May</dt><dd>${esc(e.perms)}</dd></div>
        <div><dt>Instead, import</dt><dd>${esc(e.imports)}</dd></div>
        <div><dt>Evidence</dt><dd>Implemented${e.synthetic ? ` · tested with synthetic data (${esc(e.synthetic)})` : ""} · live status comes from your own data, not a developer test${e.blocked ? ` · <b>Limited by the provider:</b> ${esc(e.blocked)}` : ""}</dd></div>
      </dl>
    </details>
    <div class="ccn-a"><a class="btn sm" href="${esc(e.manage)}">${s.state === "attention" ? "Fix it" : s.state === "off" || s.state === "ready" ? "Set up" : "Manage"}</a></div>
  </article>`;
}

R.pages.connect = {
  title: "Connections Centre",
  render: (ctx) => {
    const st = ctx.state, f = facts(ctx);
    const rows = CATALOG.map((e) => ({ e, s: integrationStatus(e, f) }));
    const n = (k) => rows.filter((r) => r.s.state === k).length;
    const order = ["attention", "live", "files", "ready", "off"];
    const sample = st.demo || st.explore;
    return `${header(ctx, { title: "Connections Centre", sub: "Every outside account Ash HQ reads from: what it gives you, whether it's working, and what to do if it isn't. Financial connections are read-only; nothing here can move money, trade or send." })}
      ${sample ? `<div class="banner sample" role="note"><span><b>Sample data.</b> Statuses below come from sample records; your own connections show once you're using your data.</span></div>` : ""}
      ${C.error ? `<p class="ix-err">Couldn't read your connections: ${esc(C.error)}</p>` : ""}
      <a class="eco-link" href="#/ecosystem">${icon("network")}<span><b>Your other apps</b><small>Specular HQ and Entertainment OS: connect, choose what's shared, see what arrived</small></span>${icon("chevr")}</a>
      <div class="ccn-sum" role="list">${order.map((k) => `<span role="listitem" class="ccn-sn ccn-${k}"><b>${n(k)}</b>${esc(STATE_TXT[k])}</span>`).join("")}</div>
      <div class="ccn-grid" data-flip-list>${rows.slice().sort((a, b) => order.indexOf(a.s.state) - order.indexOf(b.s.state)).map((r) => card(r.e, r.s, ctx)).join("")}</div>
      <p class="hint small">"Working" and "Needs you" come from what actually arrived on your deployment. Anything marked "Limited by the provider" has no authorised automatic route: Ash HQ never asks for bank passwords or uses unofficial connections, so those use file imports. The full matrix, with test evidence, is in the Sprint 09 integration status document.</p>`;
  },
  mount: () => { const before = C.at; load().then(() => { if (C.at !== before && location.hash.startsWith("#/connect")) H.render(); }); },
};
