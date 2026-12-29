/* The Automation Center (#/automation): every automation and integration in
   one place, with what it is, whether it's working, when it last did
   something, what it may touch, what it would need, and the actions that
   genuinely work from here. The decisions are in automation.js; this file
   gathers the facts and draws them.

   Facts come from the app state (already loaded) and four reads made when the
   page opens: Settings (tokens and links arrive masked), notification
   settings, the calendar subscriptions (names and status only, never their
   addresses) and the notification list. Nothing here can reveal a secret. */

import { esc, icon, header, plural } from "./kit.js";
import { R, H, list } from "./registry.js";
import { hqOf, SENSITIVE_GROUPS } from "./records.js";
import { automationGroups, automationSummary, STATUS_TEXT } from "./automation.js";
import { connectionsCache, loadConnections } from "./connectionsview.js";
import { api } from "../store.js";
import { ago } from "../metrics.js";

let facts = null;   // the fetched part, once loaded
let loading = null;

async function load() {
  if (loading) return loading;
  loading = (async () => {
    const [settings, notif, feeds, items] = await Promise.all([
      api.settings().catch(() => null),
      api.notifSettings().catch(() => null),
      api.calFeeds().catch(() => null),
      api.notifications().catch(() => null),
    ]);
    facts = {
      settings, notif,
      feeds: Array.isArray(feeds) ? feeds : Array.isArray(feeds?.feeds) ? feeds.feeds : null,
      notifyLatest: (items?.items || []).map((i) => i.at || i.createdAt).filter(Boolean).sort().at(-1) || null,
      at: Date.now(),
    };
    loading = null;
    H.render();
  })();
  return loading;
}

/** Everything automation.js needs, from state plus what was fetched. */
function gather(ctx) {
  const st = ctx.state, hq = hqOf(st), f = facts || {};
  const s = f.settings || {};
  const events = list(st, "event"), tasks = list(st, "task");
  return {
    lastSync: st.lastSync?.at || null,
    tokens: s.tokens || [], envToken: !!s.envToken,
    feeds: facts ? f.feeds ?? [] : null,
    icsEvents: events.filter((e) => e.extId && !e.sub).length,
    imports: hq.wealth.imports || [],
    mappings: Object.keys(hq.wealth.mappings || {}).length,
    rules: (hq.wealth.rules || []).length,
    bankConns: (connectionsCache.data?.connections || []).filter((c) => c.provider === "simplefin" || c.provider === "synthfin"),
    bizCount: list(st, "bizmetric").length,
    bizLast: list(st, "bizmetric").map((b) => b.period).sort().at(-1) || null,
    food: { usda: { set: st.lookup?.usda === "key" }, fatsecret: !!st.lookup?.fatsecret, off: !!st.lookup?.off },
    ai: { set: !!st.lookup?.ai, source: s.food?.anthropic?.source || null },
    notify: facts ? (f.notif ? { settings: f.notif.settings, push: f.notif.push } : { settings: null, push: { devices: [] } }) : null,
    notifyLatest: f.notifyLatest || null,
    mind: hq.mind.reminder,
    eventReminders: events.filter((e) => e.remind != null && e.status !== "cancelled").length,
    taskReminders: tasks.filter((t) => t.remind != null && t.status !== "done").length,
    backup: { ...(st.backup || {}), ...(s.backups ? { nextAt: s.backups.nextAt, count: s.backups.count, lastAt: s.backups.lastAt, everyHours: s.backups.everyHours } : {}), persistent: st.backup?.persistent },
    backupLinks: s.backupLinks || [],
    offsite: hq.privacy.offsite,
    copy: { on: hq.privacy.browserCopy, savedAt: st.copyInfo?.savedAt || null },
  };
}

/** "in 25 min", "in 3 h", "in 2 days" — for things scheduled ahead. */
function until(iso) {
  const m = Math.round((Date.parse(iso) - Date.now()) / 60000);
  if (!Number.isFinite(m)) return "";
  if (m <= 1) return "any minute";
  if (m < 60) return `in ${m} min`;
  if (m < 48 * 60) return `in ${Math.round(m / 60)} h`;
  return `in ${Math.round(m / 1440)} days`;
}
const when = (l) => (l?.at ? `${esc(l.label)} ${esc(ago(new Date(l.at)))}` : l?.text ? `${esc(l.label)}: ${esc(l.text)}` : "");

function actionHtml(a) {
  if (a.href) return `<a class="btn sm" href="${esc(a.href)}"${a.jump ? ` data-jump="${esc(a.jump)}"` : ""}>${esc(a.label)}</a>`;
  // only actions that exist on this page are offered
  if (!R.acts[a.act] && !ACTS_HERE[a.act]) return "";
  const data = Object.entries(a.data || {}).map(([k, v]) => ` data-${esc(k)}="${esc(v)}"`).join("");
  return `<button type="button" class="btn sm" data-act="${esc(a.act)}"${data}>${esc(a.label)}</button>`;
}
const ACTS_HERE = {};

function row(r) {
  const meta = [when(r.last), r.next?.at ? `${esc(r.next.label)} ${esc(until(r.next.at))}` : ""].filter(Boolean);
  return `<li class="au-row st-${r.status}" id="au-${esc(r.id)}">
    <span class="au-ico" style="--acc:var(--a-${esc(r.dept || "overview")})">${icon(r.ico || "bolt")}</span>
    <div class="au-main">
      <div class="au-top"><b>${esc(r.name)}</b><span class="au-pill st-${r.status}">${esc(STATUS_TEXT[r.status] || r.status)}</span></div>
      <p class="au-src">${esc(r.source || "")}</p>
      ${r.note ? `<p class="au-note">${esc(r.note)}</p>` : ""}
      ${meta.length || r.facts?.length ? `<p class="au-meta">${[...meta, ...(r.facts || []).map(esc)].join('<span aria-hidden="true"> · </span>')}</p>` : ""}
      ${r.errors?.length ? `<ul class="au-err">${r.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : ""}
      ${r.permissions || r.needs ? `<dl class="au-dl">${r.permissions ? `<div><dt>Can touch</dt><dd>${esc(r.permissions)}</dd></div>` : ""}${r.needs ? `<div><dt>Needs</dt><dd>${esc(r.needs)}</dd></div>` : ""}</dl>` : ""}
      ${r.actions?.length ? `<div class="au-acts">${r.actions.map(actionHtml).join("")}</div>` : ""}
    </div>
  </li>`;
}

R.pages.automation = {
  title: "Automation",
  render: (ctx) => {
    const groups = automationGroups(gather(ctx), Date.now(), Object.fromEntries(Object.entries(SENSITIVE_GROUPS).map(([k, v]) => [k, String(typeof v === "string" ? v : v.label || k).toLowerCase()])));
    const sum = automationSummary(groups);
    const demo = ctx.state.demo;
    const nRules = (ctx.state.library?.autorules || []).filter((r) => !r.archived);
    return `${header(ctx, { title: "Automation Center", sub: "Everything that runs on its own or connects Ash HQ to something outside it: whether it's working, what it can touch, and what it would need.", actions: `<a class="btn" href="#/rules">${icon("bolt")}<span>Your rules${nRules.length ? ` · ${nRules.filter((r) => r.on && !r.paused).length} on` : ""}</span></a><a class="btn" href="#/connections">${icon("link")}<span>Connections</span></a>` })}
      ${demo ? `<div class="banner sample" role="note"><span><b>Sample mode.</b> These are this server's real connections: sample records don't connect to anything.</span></div>` : ""}
      <section class="au-sum" aria-label="Summary">
        <div><b>${sum.running}</b><span>running</span></div>
        <div class="${sum.attention ? "warn" : ""}"><b>${sum.attention}</b><span>${sum.attention === 1 ? "needs" : "need"} attention</span></div>
        <div><b>${sum.idle}</b><span>off or not set up</span></div>
        <p class="hint small">${facts ? `Checked ${esc(ago(new Date(facts.at)))}.` : "Checking…"} Nothing here is simulated: a row says Running only after something real happened.</p>
        <button type="button" class="btn sm" data-act="auto-reload">Check again</button>
      </section>
      ${groups.map((g) => `<section class="card au-group" aria-labelledby="aug-${g.id}">
        <div class="cardhead"><h2 id="aug-${g.id}" data-ico="${g.ico}">${esc(g.title)} <span class="sub">${esc(g.sub)}</span></h2></div>
        <ul class="au-list">${g.rows.map(row).join("")}</ul>
      </section>`).join("")}`;
  },
  mount: () => { if (!facts && !loading) load(); if (!connectionsCache.data) loadConnections(); },
};

R.acts["auto-reload"] = () => { facts = null; load(); return false; };
R.acts["auto-backup-now"] = async () => {
  try {
    await api.backupNow();
    H.toast("Backed up");
    facts = null; await H.refresh?.(); load();
  } catch (err) { H.toast(`Couldn't back up: ${err.message}`); }
  return false;
};
R.acts["auto-push-test"] = async () => {
  try {
    const r = await api.pushTest();
    H.toast(r?.sent ? `Sent to ${plural(r.sent, "device")}` : "Sent. If nothing arrives, allow notifications on that device again.");
  } catch (err) { H.toast(`Couldn't send: ${err.message}`); }
  return false;
};
R.acts["auto-cal-refresh"] = async () => {
  try {
    await api.refreshCalFeed();
    H.toast("Calendars refreshed");
    facts = null; await H.refresh?.(); load();
  } catch (err) { H.toast(`Couldn't refresh: ${err.message}`); }
  return false;
};
