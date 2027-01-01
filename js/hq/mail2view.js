/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §8: Email Intelligence 2.0 pages, in the Inbox.
   - Follow-ups (#/mailfollow): conversations waiting on your reply, ones
     you're waiting on, things you said you'd do, dates mentioned, and
     people who wrote without a reply for a while, each with why.
   - Newsletters (#/newsletters): mailing lists grouped by sender, how many
     arrived in the last 30 days and how many you opened, and a suggestion to
     leave the ones you never read. Leaving is always yours: the sender's own
     unsubscribe page opens in a new tab after you confirm, or its address
     opens in your mail app. Nothing is deleted, sent or clicked for you.
   Email is untrusted: subjects and names are shown as text only, and
   nothing in a message can trigger anything here.
   Logic in mail.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate, relDays } from "./kit.js";
import { R, H } from "./registry.js";
import { followUps, newsletterGroups } from "./mail.js";

const cache = { follow: null, news: null, at: 0, loading: false, error: null };
async function load(force = false) {
  if (cache.loading || (!force && cache.at && Date.now() - cache.at < 60_000)) return;
  cache.loading = true; cache.error = null;
  try {
    const [all, act, wait, news] = await Promise.all([
      H.api.mailThreads({ box: "all", limit: 200 }), H.api.mailThreads({ box: "all", cat: "action", limit: 50 }),
      H.api.mailThreads({ box: "all", cat: "awaiting", limit: 50 }), H.api.mailThreads({ box: "all", cat: "newsletters", limit: 200 }),
    ]);
    const by = new Map();
    for (const t of [...(all.threads || []), ...(act.threads || []), ...(wait.threads || [])]) by.set(t.id, t);
    cache.follow = [...by.values()]; cache.news = news.threads || []; cache.at = Date.now();
  } catch (e) { cache.error = e.message || "Couldn't load mail"; }
  cache.loading = false;
  if (["mailfollow", "newsletters"].includes(location.hash.replace(/^#\/?/, "").split("?")[0])) H.render();
}
const open = (t) => `#/inbox?box=all&t=${encodeURIComponent(t.id)}`;
const who = (t) => esc(t.from?.name || t.from?.email || (t.participants || [])[0]?.email || "Someone");
const state = () => (cache.error ? `<p class="hint">${icon("alert")} ${esc(cache.error)} <a class="linkish" href="#/connections">Connections</a></p>` : "");

R.pages.mailfollow = {
  title: "Follow-ups",
  render: (ctx) => {
    if (!cache.at && !cache.error) { load(); return `${header(ctx, { title: "Follow-ups" })}<div class="ix-skel" aria-busy="true">${"<i></i>".repeat(5)}</div>`; }
    const f = followUps(cache.follow || [], new Date().toISOString());
    const group = (title, ico, rows, note) => rows.length ? section(title, `<ul class="mfx-list">${rows.slice(0, 25).map((x) => `<li><a href="${open(x.t)}"><span class="mfx-b"><b>${esc(x.t.subject)}</b><small>${who(x.t)} · ${esc(x.why)}</small></span>${x.date ? `<time>${esc(shortDate(x.date))}</time>` : x.days != null ? `<time>${x.days === 0 ? "today" : `${x.days}d`}</time>` : ""}</a></li>`).join("")}</ul>${note ? `<p class="hint small">${note}</p>` : ""}`, { ico }) : "";
    const total = f.reply.length + f.theirs.length + f.promised.length + f.deadlines.length + f.unanswered.length;
    return `${header(ctx, { title: "Follow-ups", sub: "Conversations that are waiting on someone, each with why. Nothing is sent for you; replying is always yours.", actions: `<button type="button" class="btn" data-act="mfx-reload">${icon("refresh")}<span>Refresh</span></button>` })}
    ${state()}
    ${total ? `<div class="mfx-grid">
      ${group("Waiting for your reply", "reply", f.reply)}
      ${group("You said you'd", "check", f.promised, "From your own last message in the conversation.")}
      ${group("Dates mentioned", "calendar", f.deadlines)}
      ${group("Waiting on them", "timer", f.theirs)}
      ${group("No reply yet", "mail", f.unanswered, "People who wrote in the last month without a question or a reply since. Not everything needs an answer.")}
    </div>` : section("", empty({ ico: "check", title: "Nothing to follow up", text: "Conversations waiting on you or on someone else show up here, from the mail Ash HQ has synced." }))}`;
  },
};

R.pages.newsletters = {
  title: "Newsletters",
  render: (ctx) => {
    if (!cache.at && !cache.error) { load(); return `${header(ctx, { title: "Newsletters" })}<div class="ix-skel" aria-busy="true">${"<i></i>".repeat(5)}</div>`; }
    const gs = newsletterGroups(cache.news || [], new Date().toISOString());
    return `${header(ctx, { title: "Newsletters", sub: "Mailing lists by sender: what arrives, what you read, and a way out of the ones you don't. Nothing is deleted or unsubscribed for you." })}
    ${state()}
    ${gs.length ? `<ul class="nlx-list">${gs.map((g) => `<li class="card nlx-c${g.suggest ? " sug" : ""}">
        <div class="nlx-b"><b>${esc(g.name)}</b><small>${esc(g.email)}</small>
          <span class="nlx-m"><em>${plural(g.n30, "issue")} in 30 days</em><em>${g.n30 ? `${g.n30 - g.unread} opened` : "none lately"}</em>${g.last ? `<em>last ${esc(relDays(g.last.slice(0, 10), ctx.today))}</em>` : ""}</span>
          ${g.suggest ? `<p class="nlx-why">${icon("spark")} ${esc(g.why)}. Leave this list?</p>` : ""}</div>
        <div class="nlx-a"><a class="btn sm ghost" href="#/inbox?box=all&q=${encodeURIComponent(g.email)}">Read</a>${g.unsub?.url ? `<button type="button" class="btn sm${g.suggest ? " primary" : ""}" data-act="nl-unsub" data-url="${esc(g.unsub.url)}" data-name="${esc(g.name)}">Unsubscribe…</button>` : g.unsub?.mailto ? `<a class="btn sm" href="${esc(g.unsub.mailto)}">Unsubscribe by email</a>` : `<span class="hint small">No unsubscribe link</span>`}</div>
      </li>`).join("")}</ul><p class="hint small">${icon("lock")} Unsubscribing opens the sender's own page in a new tab after you confirm. Ash HQ never clicks a link or sends an email for you, and never deletes mail.</p>`
      : section("", empty({ ico: "book", title: "No newsletters", text: "Mail from mailing lists shows up here once your inbox has synced." }))}`;
  },
};

R.acts["mfx-reload"] = () => { load(true); return false; };
R.acts["nl-unsub"] = (el) => {
  const url = el.dataset.url || "";
  if (!/^https:\/\//i.test(url)) return false;
  let host = ""; try { host = new URL(url).hostname; } catch { return false; }
  if (!confirm(`Open ${el.dataset.name}'s unsubscribe page (${host}) in a new tab? You finish it there.`)) return false;
  window.open(url, "_blank", "noopener,noreferrer");
  return false;
};
