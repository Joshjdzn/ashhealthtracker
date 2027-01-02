/* Sprint 12: the Opportunity Radar's feeds. RSS or Atom feeds you add (a venue's events, a course catalogue, a deals
   newsletter with a feed, a release tracker) are read by the server when this page opens, at most hourly. New items
   are suggestions: Save makes an opportunity record you can edit; × sets it aside so it doesn't come back. Nothing is
   followed, bought, booked or signed up for, and feed text is shown as plain, untrusted text. */
import { esc, icon, section, shortDate, plural, timeText } from "./kit.js";
import { R, H, list, saveRecord, saveHQ } from "./registry.js";
import { hqOf, RADAR_TYPES } from "./records.js";
import { freshItems } from "./feeds.js";

const S = { at: 0, loading: false, feeds: null, err: null, checking: false, check: null };
function load(force = false) {
  if (S.loading || (!force && S.feeds && Date.now() - S.at < 10 * 60_000)) return;
  S.loading = true;
  H.api.radarFeeds().then((r) => { S.feeds = r.feeds || []; S.err = null; }).catch((e) => { S.err = e.message; })
    .finally(() => { S.loading = false; S.at = Date.now(); if (H.ctx().page === "radar") H.render(); });
}
const TYPE_LABEL = { travel: "Travel", event: "Events", learning: "Learning", experience: "Experiences", purchase: "Purchases", release: "Releases", project: "Projects", finance: "Money", social: "Social", other: "Other" };

R.radarFeeds = (ctx) => {
  const hq = hqOf(ctx.state), mine = hq.radar.feeds;
  if (mine.length) load();
  const saved = new Set(list(ctx.state, "opportunity").map((o) => o.origin).filter(Boolean));
  const byId = new Map((S.feeds || []).map((f) => [f.id, f]));
  const items = mine.filter((f) => f.on).flatMap((f) => (byId.get(f.id)?.items ? freshItems(f, byId.get(f.id).items, { dismissed: hq.radar.dismissed, savedOrigins: saved }) : [])).slice(0, 30);
  const status = (f) => { const r = byId.get(f.id); if (!f.on) return "paused"; if (!r) return S.loading ? "reading…" : "not read yet"; if (!r.ok) return `couldn't read: ${r.error}`; return `${plural(r.items.length, "item")}${r.stale ? " (last good copy)" : ""} · read ${r.fetchedAt ? timeText(`${String(new Date(r.fetchedAt).getHours()).padStart(2, "0")}:${String(new Date(r.fetchedAt).getMinutes()).padStart(2, "0")}`) : ""}`; };
  const itemRow = (it) => `<li><span class="mdr-i">${icon("bookmark")}</span><span><b>${esc(it.title)}</b><small>${esc([it.feedName, it.date ? `published ${shortDate(it.date)}` : "", it.matched.length ? `matches ${it.matched.join(", ")}` : ""].filter(Boolean).join(" · "))}</small>${it.summary ? `<em class="rf-sum">${esc(it.summary)}</em>` : ""}</span>
    ${it.link ? `<a class="btn xs ghost" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer nofollow" aria-label="Open the source">${icon("external")}</a>` : ""}<button type="button" class="btn xs" data-act="rf-save" data-key="${esc(it.key)}">Save</button><button type="button" class="btn xs ghost" data-act="rf-no" data-key="${esc(it.key)}" aria-label="Not interested">×</button></li>`;
  const feedsList = mine.length ? `<ul class="rf-feeds">${mine.map((f) => `<li class="${byId.get(f.id) && !byId.get(f.id).ok ? "bad" : ""}"><span><b>${esc(f.name)}</b><small>${esc(TYPE_LABEL[f.type] || "Other")}${f.keywords.length ? ` · only items mentioning ${esc(f.keywords.join(", "))}` : ""} · ${esc(status(f))}</small></span><label class="kx-tog rf-tog" title="${f.on ? "Pause" : "Resume"}"><input type="checkbox" data-act-change="rf-on" data-id="${esc(f.id)}"${f.on ? " checked" : ""} aria-label="Read ${esc(f.name)}"><i></i></label><button type="button" class="btn xs ghost" data-act="rf-del" data-id="${esc(f.id)}" aria-label="Remove ${esc(f.name)}">${icon("trash")}</button></li>`).join("")}</ul>` : "";
  const add = `<details class="rf-add"${mine.length ? "" : " open"}><summary>${icon("plus")} Add a feed</summary>
    <form class="rf-form" data-form="rf-add">
      <label class="kxf wide"><span class="kxf-l">Feed address (https)</span><span class="kx-sv wide"><input name="url" type="url" inputmode="url" placeholder="https://example.org/events/feed.xml" required maxlength="500" autocomplete="off"></span></label>
      <div class="rf-g"><label class="kxf"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="name" maxlength="80" placeholder="Filled in from the feed"></span></label>
      <label class="kxf"><span class="kxf-l">What it's for</span><select name="type">${RADAR_TYPES.map((t) => `<option value="${t}">${esc(TYPE_LABEL[t])}</option>`).join("")}</select></label></div>
      <label class="kxf wide"><span class="kxf-l">Only items mentioning <small>(optional, comma separated)</small></span><span class="kx-sv wide"><input name="keywords" maxlength="300" placeholder="jazz, workshop, Lisbon"></span></label>
      ${S.check ? `<p class="${S.check.ok ? "rf-ok" : "ix-err"}">${S.check.ok ? `${icon("check")} ${esc(S.check.title || "Feed")} · ${plural(S.check.count, "item")}${S.check.sample?.length ? `: ${esc(S.check.sample.join(" · "))}` : ""}` : esc(S.check.error)}</p>` : ""}
      <div class="formfoot"><button type="submit" class="btn primary"${S.checking ? " disabled" : ""}>${S.checking ? "Checking…" : "Check and add"}</button></div>
      <p class="hint small">The server reads the address you give, about once an hour while you use this page. Its items only ever appear here as suggestions.</p>
    </form></details>`;
  return `<div class="tw-cols rf">
    ${section("From your feeds", mine.length ? (items.length ? `<ul class="mdr-list rf-items">${items.map(itemRow).join("")}</ul>` : `<p class="hint small">${S.loading ? "Reading your feeds…" : S.err ? `${icon("alert")} ${esc(S.err)}` : "Nothing new in your feeds."}</p>`) : `<p class="hint small">Add a feed from a source you trust (a venue, a school, a release tracker) and its new items show up here to save or set aside.</p>`, { ico: "bookmark", action: mine.length ? `<button type="button" class="btn xs ghost" data-act="rf-refresh"${S.loading ? " disabled" : ""}>${icon("refresh")}<span>Read now</span></button>` : "" })}
    ${section("Feeds", `${feedsList}${add}`, { ico: "list" })}
  </div>`;
};

const findItem = (key) => {
  const [, feedId] = key.split(":");
  const hq = hqOf(H.state()), f = hq.radar.feeds.find((x) => x.id === feedId), r = (S.feeds || []).find((x) => x.id === feedId);
  const it = f && r?.items && freshItems(f, r.items, {}).find((x) => x.key === key);
  return it ? { f, it } : null;
};
R.acts["rf-save"] = (el) => {
  const hit = findItem(el.dataset.key); if (!hit) return false;
  const { f, it } = hit, k = H.ctx().today;
  if (saveRecord("opportunity", { title: it.title.slice(0, 200), type: f.type, url: it.link || undefined, site: f.name.slice(0, 160), why: it.summary.slice(0, 500) || undefined, status: "saved", checkedOn: k, origin: it.key, notes: it.date ? `Published ${it.date} in ${f.name}.` : undefined }, { silent: true })) H.toast("Saved to your opportunities");
  return false;
};
R.acts["rf-no"] = (el) => { const hq = structuredClone(hqOf(H.state())); hq.radar.dismissed[el.dataset.key] = H.ctx().today; saveHQ(hq); H.render(); return false; };
R.acts["rf-refresh"] = () => { S.feeds = S.feeds || []; S.at = 0; load(true); H.render(); return false; };
R.acts["rf-on"] = (el) => { const hq = structuredClone(hqOf(H.state())); const f = hq.radar.feeds.find((x) => x.id === el.dataset.id); if (f) { f.on = el.checked; saveHQ(hq); load(true); } return true; };
R.acts["rf-del"] = (el) => {
  const hq = structuredClone(hqOf(H.state())), f = hq.radar.feeds.find((x) => x.id === el.dataset.id);
  if (!f || !confirm(`Stop reading ${f.name}? Opportunities you saved from it stay.`)) return false;
  hq.radar.feeds = hq.radar.feeds.filter((x) => x.id !== f.id);
  for (const key of Object.keys(hq.radar.dismissed)) if (key.startsWith(`feed:${f.id}:`)) delete hq.radar.dismissed[key];
  saveHQ(hq); H.toast(`Removed ${f.name}`); return true;
};
R.forms["rf-add"] = (f) => {
  const url = f.elements.url.value.trim(), name = f.elements.name.value.trim(), type = f.elements.type.value;
  const keywords = f.elements.keywords.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10);
  const hq = hqOf(H.state());
  if (hq.radar.feeds.some((x) => x.url === url)) { S.check = { ok: false, error: "That feed is already on your list." }; H.render(); return; }
  if (hq.radar.feeds.length >= 20) { S.check = { ok: false, error: "Twenty feeds at most. Remove one first." }; H.render(); return; }
  S.checking = true; S.check = null; H.render();
  H.api.radarCheck(url).then((r) => {
    S.check = r;
    const next = structuredClone(hqOf(H.state()));
    next.radar.feeds.push({ url, name: name || r.title || new URL(url).hostname, type, keywords, on: true });
    saveHQ(next); S.at = 0; S.feeds = null; load(true);
    H.toast(`Added ${name || r.title || "the feed"}`);
  }).catch((e) => { S.check = { ok: false, error: e.message }; })
    .finally(() => { S.checking = false; if (H.ctx().page === "radar") H.render(); });
};
