/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: People 3.0 pages. #/people (everyone, coming up, catch-ups),
   #/person?id= (one person's workspace: prep, timeline, about, interests,
   talk, connections, private), #/circles (the map and your circles),
   #/social (plans, promises, follow-ups, gifts).

   Profiles grow in small contextual editors, not one giant form: each tab
   edits only its part. Lists (questions, updates, promises, plans) are added
   to inline and ticked off. Nothing here scores or ranks anyone, and
   boundaries stay private (never searched, shared or sent to AI).
   Logic lives in people.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, relDays, shortDate, dateText, timeText } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hue, initials, tiles, people as pickPeople, toggle, more } from "./ix.js";
import { ageOf, nextYearly, relationsOf, relationLine, lastContact, catchUps, upcomingFor, prepFor, circlesOf, mapLayout, sharedAmong, openItems, giftPlan, interactionsWith, INTEREST_FIELDS, REL_LABEL, TYPE_LABEL, daysBetween } from "./people.js";
import { hqOf } from "./records.js";

const TABS = [["overview", "Overview"], ["timeline", "Timeline"], ["about", "About"], ["interests", "Interests"], ["talk", "Talk"], ["connections", "Connections"], ["private", "Private"]];
const TYPE_ICO = { meeting: "users", call: "phone", message: "send", outing: "compass", meal: "utensils", trip: "plane", conversation: "quote", gift: "gift", celebration: "sparkles", project: "folder", event: "calendar", other: "spark" };
const me = (st) => ({ interests: hqOf(st).ecosystem?.interests || hqOf(st).profile?.interests || [] });

export function face(p, size = "") {
  if (p?.photo && /^data:image\//.test(p.photo)) return `<img class="prs-face ${size}" src="${esc(p.photo)}" alt="" loading="lazy">`;
  return `<span class="prs-face ${size}" style="--h:${hue(p?.id || p?.name)}" aria-hidden="true">${esc(initials(p?.preferred || p?.name))}</span>`;
}
const personHref = (p, tab = "") => `#/person?id=${encodeURIComponent(p.id)}${tab ? `&tab=${tab}` : ""}`;
const localTime = (tz) => { if (!tz) return ""; try { return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: !document.documentElement.classList.contains("clock24") }).format(new Date()); } catch { return ""; } };

function card(p, ctx, ix) {
  const k = ctx.today, lc = lastContact(p.id, ix, k), rl = relationLine(p, k);
  const next = upcomingFor(p, k, 14).find((x) => ["birthday", "anniversary", "date"].includes(x.kind));
  return `<a class="prs-card" href="${personHref(p)}" style="--h:${hue(p.id)}" data-flip="pp:${esc(p.id)}">
    ${face(p)}<span class="prs-cn"><b>${esc(p.preferred || p.name)}${p.favorite ? ` ${icon("star", "fav")}` : ""}</b><small>${esc(rl || "Add how you know them")}</small>
    <em>${lc.touch ? `${esc(TYPE_LABEL[lc.touch.type] || "In touch")} ${esc(relDays(lc.touch.date, k))}` : "No time together recorded"}</em></span>
    ${next ? `<span class="prs-badge" title="${esc(next.label)}">${icon(next.kind === "birthday" ? "gift" : "calendar")}${esc(next.date === k ? "today" : relDays(next.date, k))}</span>` : ""}
  </a>`;
}

/* ══ #/people ═══════════════════════════════════════════════════════════ */
R.pages.people = {
  title: "People",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const all = list(st, "person").sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (a.preferred || a.name).localeCompare(b.preferred || b.name));
    const ix = list(st, "interaction");
    const q = String(ctx.params?.q || "").toLowerCase().trim(), c = ctx.params?.c || "";
    const circles = circlesOf(all, k);
    const shown = all.filter((p) => (!q || `${p.name} ${p.preferred || ""} ${relationLine(p, k)} ${(p.circles || []).join(" ")}`.toLowerCase().includes(q)) && (!c || circles.find((g) => g.id === c)?.people.includes(p)));
    const coming = all.flatMap((p) => upcomingFor(p, k, 30).map((x) => ({ ...x, p }))).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
    const cu = catchUps(all, ix, k).slice(0, 6);
    const recent = ix.filter((x) => x.date <= k).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    return `${header(ctx, { title: "People", sub: `${icon("lock")} A private memory of the people in your life: what they've shared, what you want to ask, the moments you've had. Never scored, never shared.`, actions: `<button type="button" class="btn" data-act="pp-log">${icon("plus")}<span>Log a moment</span></button><button type="button" class="btn primary" data-act="pp-new">${icon("user")}<span>Add person</span></button>` })}
      <section class="prs-strip">
        <a href="#/people"><b data-count="${all.length}">${all.length}</b><span>people</span></a>
        <a href="#/circles"><b>${circles.filter((g) => g.id.startsWith("c:")).length}</b><span>circles</span></a>
        <a href="#/social"><b>${openItems(all, k).filter((x) => x.overdue || (x.date && x.date <= k)).length}</b><span>follow-ups due</span></a>
        <a href="#/social"><b>${coming.length}</b><span>coming up in 30 days</span></a>
      </section>
      ${all.length ? `<div class="prs-tools"><form class="prs-search" data-form="pp-search" role="search"><span class="kx-sv">${icon("search")}<input name="q" type="search" value="${esc(ctx.params?.q || "")}" placeholder="Find someone" aria-label="Find someone"></span></form>
        ${circles.length ? `<div class="prs-chips" role="group" aria-label="Circle">${[["", "Everyone"], ...circles.slice(0, 10).map((g) => [g.id, g.label])].map(([id, l]) => `<button type="button" class="srcchip${c === id ? " on" : ""}" aria-pressed="${c === id}" data-act="pp-circle" data-c="${esc(id)}">${esc(l)}</button>`).join("")}</div>` : ""}</div>` : ""}
      <div class="prs-cols">
        <div>${all.length ? (shown.length ? `<div class="prs-grid" data-flip-list>${shown.map((p) => card(p, ctx, ix)).join("")}</div>` : `<p class="hint">Nobody matches.</p>`)
          : section("", empty({ ico: "people", title: "Start with the people who matter most", text: "Add someone, then let their profile grow: what they're into, what they've told you, what you want to ask next time.", action: `<button type="button" class="btn primary" data-act="pp-new">Add person</button>` }))}</div>
        <div role="complementary" class="prs-side">
          ${section("Coming up", coming.length ? `<ul class="prs-list">${coming.map((x) => `<li><a href="${personHref(x.p)}">${face(x.p, "xs")}<span><b>${esc(x.p.preferred || x.p.name)}: ${esc(x.label)}${x.years ? ` (${x.years})` : ""}</b><small class="${x.overdue ? "late" : ""}">${esc(x.date === k ? "Today" : relDays(x.date, k))}</small></span></a></li>`).join("")}</ul>` : `<p class="hint small">Birthdays, dates, plans and promises in the next 30 days.</p>`, { ico: "calendar" })}
          ${cu.length ? section("Time to catch up?", `<ul class="prs-list">${cu.map((x) => `<li><a href="${personHref(x.p)}">${face(x.p, "xs")}<span><b>${esc(x.p.preferred || x.p.name)}</b><small>${esc(x.text)} · you like every ${esc(x.every < 14 ? `${x.every} days` : `${Math.round(x.every / 7)} weeks`)}</small></span></a></li>`).join("")}</ul><p class="hint small">Only for people you set a rhythm for. No pressure: it's a nudge, not a score.</p>`, { ico: "repeat" }) : ""}
          ${recent.length ? section("Recently", `<ul class="prs-list">${recent.map((x) => { const who = (x.people || []).map((id) => byId(st, "person", id)).filter(Boolean); return `<li><button type="button" class="prs-ixr" data-act="pp-log" data-id="${esc(x.id)}">${icon(TYPE_ICO[x.type] || "spark")}<span><b>${esc(x.title || TYPE_LABEL[x.type])}</b><small>${esc(who.map((p) => p.preferred || p.name).join(", ") || "—")} · ${esc(relDays(x.date, k))}</small></span></button></li>`; }).join("")}</ul>`, { ico: "history" }) : ""}
        </div>
      </div>`;
  },
};
R.forms["pp-search"] = (f) => { H.setRouteParams({ ...(H.ctx().params?.c ? { c: H.ctx().params.c } : {}), ...(f.elements.q.value.trim() ? { q: f.elements.q.value.trim() } : {}) }); return false; };
R.acts["pp-circle"] = (el) => { const p = { ...(H.ctx().params || {}) }; if (el.dataset.c) p.c = el.dataset.c; else delete p.c; H.setRouteParams(p); return false; };

/* ══ #/person?id= ═══════════════════════════════════════════════════════ */
function prepHtml(sections, k) {
  if (!sections.length) return "";
  const KIND = { fact: ["Recorded", "fact"], note: ["Your note", "note"], suggestion: ["Suggestion", "sug"], unknown: ["Not recorded", "unk"] };
  return `<div class="prs-prep">${sections.map((s) => `<section class="prs-ps prs-ps-${esc(s.id)}"><h3>${esc(s.title)}</h3><ul>${s.items.map((it) => `<li class="k-${KIND[it.kind][1]}${it.overdue ? " late" : ""}"><span>${it.href ? `<a href="${esc(it.href)}">${esc(it.text)}</a>` : esc(it.text)}</span><small>${esc(KIND[it.kind][0])}${it.source ? ` · ${esc(it.source)}` : ""}${it.date ? ` · ${esc(it.date === k ? "today" : it.date > k ? relDays(it.date, k) : shortDate(it.date))}` : ""}</small></li>`).join("")}</ul></section>`).join("")}</div>`;
}

function listBlock(p, field, { title, placeholder, date = "", tick = true, ico = "check" }) {
  const rows = (p[field] || []).slice().sort((a, b) => Number(!!a.done) - Number(!!b.done));
  return `<section class="prs-lb"><header><h3>${icon(ico)}${esc(title)}</h3></header>
    <ul class="prs-lbl">${rows.map((x) => `<li class="${x.done ? "done" : ""}">${tick ? `<button type="button" class="rcheck${x.done ? " on" : ""}" data-act="pp-tick" data-f="${field}" data-i="${esc(x.id)}" aria-label="${x.done ? "Mark not done" : "Mark done"}" aria-pressed="${!!x.done}"></button>` : ""}<span>${esc(x.text)}${x[date] ? `<small>${esc(shortDate(x[date]))}</small>` : x.on ? `<small>${esc(shortDate(x.on))}</small>` : ""}</span><button type="button" class="x sm" data-act="pp-drop" data-f="${field}" data-i="${esc(x.id)}" aria-label="Remove">×</button></li>`).join("") || `<li class="hint small">Nothing yet.</li>`}</ul>
    <form class="prs-add" data-form="pp-add" data-f="${field}" data-date="${date}"><span class="kx-sv"><input name="text" maxlength="300" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"></span>${date ? `<span class="kx-sv sm"><input name="date" type="date" aria-label="Date"></span>` : ""}<button class="btn sm" aria-label="Add">${icon("plus")}</button></form>
  </section>`;
}

R.pages.person = {
  title: "Person",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const p = byId(st, "person", ctx.params?.id || "");
    if (!p) return `${header(ctx, { title: "Person" })}${section("", empty({ ico: "people", title: "Not found", text: "This person may have been removed.", action: `<a class="btn" href="#/people">Back to People</a>` }))}`;
    const tab = TABS.some(([t]) => t === ctx.params?.tab) ? ctx.params.tab : "overview";
    const ix = list(st, "interaction"), all = list(st, "person");
    const rels = relationsOf(p, k), age = ageOf(p.birthday, k), bd = p.birthday ? nextYearly(p.birthday, k) : null;
    const lc = lastContact(p.id, ix, k), lt = localTime(p.tz);
    const contact = [p.phone ? `<a class="btn sm ghost" href="sms:${esc(p.phone)}">${icon("send")}<span>Message</span></a><a class="btn sm ghost" href="tel:${esc(p.phone)}">${icon("phone")}<span>Call</span></a>` : "", p.email ? `<a class="btn sm ghost" href="mailto:${esc(p.email)}">${icon("mail")}<span>Email</span></a>` : ""].join("");
    const hero = `<section class="prs-hero" style="--h:${hue(p.id)}">
      <div class="prs-hface">${face(p, "xl")}<button type="button" class="prs-photo" data-act="pp-photo" data-id="${esc(p.id)}" aria-label="Choose a photo">${icon("camera")}</button></div>
      <div class="prs-hid">
        <h1>${esc(p.name)}${p.favorite ? ` ${icon("star", "fav")}` : ""}</h1>
        <p class="prs-sub">${[p.preferred && p.preferred !== p.name ? `goes by ${esc(p.preferred)}` : "", p.pronunciation ? `<span class="prs-say">/${esc(p.pronunciation)}/</span>` : "", p.pronouns ? esc(p.pronouns) : ""].filter(Boolean).join(" · ")}</p>
        <div class="prs-rels">${rels.now.map((r) => `<span class="prs-rel">${esc(r.label)}${r.since ? `<small> since ${esc(String(r.since).slice(0, 4))}</small>` : ""}</span>`).join("")}${rels.past.map((r) => `<span class="prs-rel past">was ${esc(r.label.toLowerCase())}${r.since || r.until ? `<small> ${esc([r.since, r.until].map((x) => (x ? String(x).slice(0, 4) : "")).join("–"))}</small>` : ""}</span>`).join("")}${!rels.now.length && !rels.past.length ? `<button type="button" class="prs-rel add" data-act="pp-edit" data-sec="relations">${icon("plus")}How you know them</button>` : ""}</div>
        <dl class="prs-facts">
          ${bd ? `<div><dt>Birthday</dt><dd>${esc(shortDate(bd))}${age != null ? ` · ${age}` : ""}<small>${esc(bd === k ? "today" : relDays(bd, k))}</small></dd></div>` : ""}
          ${p.location ? `<div><dt>Lives in</dt><dd>${esc(p.location)}${lt ? `<small>${esc(lt)} there</small>` : ""}</dd></div>` : lt ? `<div><dt>Their time</dt><dd>${esc(lt)}</dd></div>` : ""}
          <div><dt>Last together</dt><dd>${lc.seen ? esc(relDays(lc.seen.date, k)) : "—"}${lc.touch && lc.touch !== lc.seen ? `<small>in touch ${esc(relDays(lc.touch.date, k))}</small>` : ""}</dd></div>
          ${p.prefMethod ? `<div><dt>Best way</dt><dd>${esc(p.prefMethod)}${p.prefTimes ? `<small>${esc(p.prefTimes)}</small>` : ""}</dd></div>` : ""}
        </dl>
        <div class="prs-acts"><button type="button" class="btn primary sm" data-act="pp-log" data-p="${esc(p.id)}">${icon("plus")}<span>Log a moment</span></button>${contact}<button type="button" class="btn sm ghost" data-act="pp-fav" data-id="${esc(p.id)}" aria-pressed="${!!p.favorite}">${icon("star")}<span>${p.favorite ? "Favourite" : "Add to favourites"}</span></button></div>
      </div>
    </section>`;
    const tabs = `<nav class="kx-seg prs-tabs" role="tablist" aria-label="Sections">${TABS.map(([t, l]) => `<button type="button" role="tab" class="kx-sgb${t === tab ? " on" : ""}" aria-selected="${t === tab}" data-act="pp-tab" data-t="${t}">${t === "private" ? icon("lock") : ""}${esc(l)}</button>`).join("")}</nav>`;
    let body = "";
    if (tab === "overview") {
      const prep = prepFor(p, { interactions: ix, events: list(st, "event"), trips: list(st, "trip"), people: all, me: me(st), today: k });
      body = `<div class="prs-ov">
        <div>${section("Before you see them", prepHtml(prep, k) || `<p class="hint">Add what they've shared, questions for next time, or log a moment together, and this fills in.</p>`, { ico: "spark", sub: "What you recorded, with where it came from and when. Suggestions are marked." })}</div>
        <div role="complementary">${section("Quick note", `<form class="prs-quick" data-form="pp-quick" data-id="${esc(p.id)}"><div class="kx-seg sm" role="radiogroup" aria-label="Kind of note">${[["questions", "Ask next time"], ["updates", "They shared"], ["remember", "Remember"], ["promises", "I'll do"]].map(([v, l], i) => `<label class="kx-sgo"><input type="radio" name="f" value="${v}"${i === 0 ? " checked" : ""}><span>${l}</span></label>`).join("")}</div><span class="kx-sv wide"><input name="text" maxlength="300" placeholder="Type and press Enter" aria-label="Note"></span></form>`, { ico: "edit" })}
          ${p.howMet || p.work || (p.languages || []).length || p.diet ? section("Key facts", `<dl class="prs-kv">${p.howMet ? `<div><dt>How you met</dt><dd>${esc(p.howMet)}${p.metOn ? ` <small>${esc(p.metOn.slice(0, 4) === k.slice(0, 4) ? shortDate(p.metOn) : `${shortDate(p.metOn)}, ${p.metOn.slice(0, 4)}`)}</small>` : ""}</dd></div>` : ""}${p.work ? `<div><dt>Work</dt><dd>${esc(p.work)}</dd></div>` : ""}${(p.languages || []).length ? `<div><dt>Languages</dt><dd>${esc(p.languages.join(", "))}</dd></div>` : ""}${p.diet ? `<div><dt>Food</dt><dd>${esc(p.diet)}</dd></div>` : ""}</dl>`, { ico: "user" }) : ""}
          ${(p.gifts || []).length ? section("Gift ideas", `<ul class="prs-chipl">${p.gifts.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>`, { ico: "gift" }) : ""}
        </div></div>`;
    } else if (tab === "timeline") {
      const mine = interactionsWith(p.id, ix);
      const trips = list(st, "trip").filter((t) => (t.with || []).includes(p.id));
      const items = [...mine.map((x) => ({ date: x.date, x })), ...trips.map((t) => ({ date: t.start || "", t }))].filter((y) => y.date).sort((a, b) => b.date.localeCompare(a.date));
      const years = [...new Set(items.map((y) => y.date.slice(0, 4)))];
      body = items.length ? `<div class="prs-tl">${years.map((yr) => `<section><h3 class="prs-yr">${yr}</h3><ol>${items.filter((y) => y.date.startsWith(yr)).map((y) => y.x ? `<li class="prs-tli${y.x.date > k ? " future" : ""}${y.x.highlight ? " hl" : ""}"><span class="prs-tld">${esc(shortDate(y.x.date))}</span><span class="prs-tlic">${icon(TYPE_ICO[y.x.type] || "spark")}</span><button type="button" class="prs-tlb" data-act="pp-log" data-id="${esc(y.x.id)}"><b>${esc(y.x.title || TYPE_LABEL[y.x.type])}</b><small>${esc([TYPE_LABEL[y.x.type], y.x.place, y.x.gift?.item ? `${y.x.gift.dir === "received" ? "received" : "gave"} ${y.x.gift.item}` : "", (y.x.people || []).length > 1 ? `with ${(y.x.people || []).filter((id) => id !== p.id).map((id) => byId(st, "person", id)?.preferred || byId(st, "person", id)?.name).filter(Boolean).join(", ")}` : ""].filter(Boolean).join(" · "))}</small>${y.x.notes ? `<p>${esc(String(y.x.notes).slice(0, 240))}</p>` : ""}</button></li>`
        : `<li class="prs-tli trip"><span class="prs-tld">${esc(shortDate(y.t.start))}</span><span class="prs-tlic">${icon("plane")}</span><a class="prs-tlb" href="#/trip?id=${encodeURIComponent(y.t.id)}"><b>${esc(y.t.name)}</b><small>Trip together${y.t.destination ? ` · ${esc(y.t.destination)}` : ""}</small></a></li>`).join("")}</ol></section>`).join("")}</div>`
        : section("", empty({ ico: "history", title: "No moments yet", text: "Log calls, meals, trips, gifts and conversations you want to remember. Trips you go on together appear here too.", action: `<button type="button" class="btn primary" data-act="pp-log" data-p="${esc(p.id)}">Log a moment</button>` }));
      body = `<div class="prs-tlh"><a class="btn sm ghost" href="#/memory?p=${encodeURIComponent(p.id)}">${icon("history")}<span>Everything in memory</span></a><button type="button" class="btn sm" data-act="pp-log" data-p="${esc(p.id)}">${icon("plus")}<span>Log a moment</span></button></div>${body}`;
    } else if (tab === "about") {
      const kv = (pairs) => `<dl class="prs-kv">${pairs.filter(([, v]) => v).map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join("") || `<p class="hint small">Nothing recorded.</p>`}</dl>`;
      body = `<div class="prs-2">
        ${section("Identity", kv([["Full name", p.name], ["Goes by", p.preferred], ["Pronunciation", p.pronunciation], ["Pronouns", p.pronouns], ["Birthday", p.birthday], ["Lives in", p.location], ["Time zone", p.tz], ["Languages", (p.languages || []).join(", ")], ["Email", p.email], ["Phone", p.phone], ["Elsewhere", (p.handles || []).join(", ")], ["How you met", p.howMet], ["Met", p.metOn]]), { ico: "user", action: `<button type="button" class="linkbtn" data-act="pp-edit" data-sec="identity">Edit</button>` })}
        ${section("Background", kv([["Work", p.work], ["Education", p.education], ["Career interests", p.career], ["Achievements", p.achievements], ["Goals they've shared", p.goals], ["Circumstances", p.circumstances]]) + ((p.milestones || []).length ? `<ul class="prs-ms">${p.milestones.slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).map((m) => `<li><span>${esc(m.date ? shortDate(m.date) : "")}</span>${esc(m.title)}</li>`).join("")}</ul>` : ""), { ico: "graduation", action: `<button type="button" class="linkbtn" data-act="pp-edit" data-sec="background">Edit</button>` })}
        ${section("Dates to remember", (p.dates || []).length || p.anniversary ? `<ul class="prs-ms">${p.anniversary ? `<li><span>${esc(p.anniversary)}</span>Anniversary</li>` : ""}${(p.dates || []).map((d) => `<li><span>${esc(d.date)}</span>${esc(d.label)}</li>`).join("")}</ul>` : `<p class="hint small">Anniversaries, name days, the day they moved…</p>`, { ico: "calendar", action: `<button type="button" class="linkbtn" data-act="pp-edit" data-sec="dates">Edit</button>` })}
      </div>`;
    } else if (tab === "interests") {
      body = `<div class="prs-ints">${INTEREST_FIELDS.map(([f, l]) => `<section class="prs-int"><h3>${esc(l)}</h3><ul class="prs-chipl">${(p[f] || []).map((v, i) => `<li>${esc(v)}<button type="button" class="x xs" data-act="pp-int-drop" data-f="${f}" data-i="${i}" aria-label="Remove ${esc(v)}">×</button></li>`).join("")}</ul><form class="prs-add" data-form="pp-int" data-f="${f}"><span class="kx-sv"><input name="v" maxlength="120" placeholder="Add ${esc(l.toLowerCase())}" aria-label="Add ${esc(l.toLowerCase())}"></span></form></section>`).join("")}
        <section class="prs-int gifts"><h3>${icon("gift")}Gift ideas</h3><ul class="prs-chipl">${(p.gifts || []).map((v, i) => `<li>${esc(v)}<button type="button" class="x xs" data-act="pp-int-drop" data-f="gifts" data-i="${i}" aria-label="Remove ${esc(v)}">×</button></li>`).join("")}</ul><form class="prs-add" data-form="pp-int" data-f="gifts"><span class="kx-sv"><input name="v" maxlength="200" placeholder="Add a gift idea" aria-label="Add a gift idea"></span></form></section>
        <section class="prs-int"><h3>Food they've told you about</h3><form class="prs-add" data-form="pp-diet"><span class="kx-sv wide"><input name="diet" maxlength="300" value="${esc(p.diet || "")}" placeholder="Allergies, preferences they mentioned" aria-label="Food preferences"></span><button class="btn sm">Save</button></form></section></div>`;
    } else if (tab === "talk") {
      body = `<div class="prs-talk">
        ${listBlock(p, "questions", { title: "Ask next time", placeholder: "Something you want to ask", ico: "question" })}
        ${listBlock(p, "updates", { title: "What they've shared", placeholder: "News they told you", tick: false, ico: "quote" })}
        ${listBlock(p, "promises", { title: "You said you'd", placeholder: "Something you promised", date: "due", ico: "handshake" })}
        ${listBlock(p, "plans", { title: "Plans you talked about", placeholder: "A plan together", date: "date", ico: "calendar" })}
        ${listBlock(p, "remember", { title: "Remember", placeholder: "Something worth remembering", tick: false, ico: "bulb" })}
        <section class="prs-lb"><header><h3>${icon("sliders")}How you keep in touch</h3><button type="button" class="linkbtn" data-act="pp-edit" data-sec="talk">Edit</button></header>
          <dl class="prs-kv"><div><dt>Best way</dt><dd>${esc(p.prefMethod || "—")}${p.prefTimes ? ` · ${esc(p.prefTimes)}` : ""}</dd></div><div><dt>Your rhythm</dt><dd>${p.contactEvery ? `about every ${esc(p.contactEvery < 14 ? `${p.contactEvery} days` : `${Math.round(p.contactEvery / 7)} weeks`)}` : "none set (no reminders)"}</dd></div><div><dt>Follow up</dt><dd>${p.followUp ? esc(dateText(p.followUp, k)) : "—"}</dd></div><div><dt>Topics</dt><dd>${esc((p.topics || []).join(", ") || "—")}</dd></div></dl></section>
      </div>`;
    } else if (tab === "connections") {
      const ties = (p.ties || []).map((t) => ({ t, q: byId(st, "person", t.person) })).filter((x) => x.q);
      const backs = all.filter((q) => q.id !== p.id && (q.ties || []).some((t) => t.person === p.id) && !ties.some((x) => x.q.id === q.id));
      const shared = circlesOf(all, k).filter((g) => g.people.includes(p)).map((g) => ({ g, others: g.people.filter((q) => q.id !== p.id) }));
      body = `<div class="prs-2">
        ${section("Who they are to you", `<ul class="prs-relist">${(p.relations || []).map((r) => `<li class="${r.until && r.until < k ? "past" : ""}"><b>${esc(REL_LABEL[r.type] || r.type)}</b><small>${esc([r.since ? `from ${shortDate(r.since)}` : "", r.until ? `until ${shortDate(r.until)}` : r.since ? "now" : ""].filter(Boolean).join(" "))}${r.note ? ` · ${esc(r.note)}` : ""}</small></li>`).join("") || `<li class="hint small">Not set. Several can be true at once (say, "ex" and "best friend"), each with its own dates.</li>`}</ul>`, { ico: "heart", action: `<button type="button" class="linkbtn" data-act="pp-edit" data-sec="relations">Edit</button>` })}
        ${section("People they're connected to", ties.length || backs.length ? `<ul class="prs-list">${ties.map(({ t, q }) => `<li><a href="${personHref(q)}">${face(q, "xs")}<span><b>${esc(q.preferred || q.name)}</b><small>${esc(t.rel || "knows")}</small></span></a></li>`).join("")}${backs.map((q) => `<li><a href="${personHref(q)}">${face(q, "xs")}<span><b>${esc(q.preferred || q.name)}</b><small>${esc((q.ties || []).find((t) => t.person === p.id)?.rel || "knows them")}</small></span></a></li>`).join("")}</ul>` : `<p class="hint small">Family, partners, mutual friends: add how they know others you know.</p>`, { ico: "network", action: `<button type="button" class="linkbtn" data-act="pp-edit" data-sec="relations">Edit</button>` })}
        ${shared.length ? section("Circles", shared.map(({ g, others }) => `<p class="prs-circ"><b>${esc(g.label)}</b> ${others.length ? `with ${others.slice(0, 6).map((q) => `<a href="${personHref(q)}">${esc(q.preferred || q.name)}</a>`).join(", ")}${others.length > 6 ? ` and ${others.length - 6} more` : ""}` : ""}</p>`).join(""), { ico: "layers" }) : ""}
      </div>`;
    } else if (tab === "private") {
      body = section("Boundaries and things they've asked of you", `<p class="hint small">${icon("lock")} Only for you, in their words. Never searched, shared with another app, sent to Ask Ash, or included in off-site copies unless you allow relationships there.</p>
        <form data-form="pp-private" data-id="${esc(p.id)}"><label class="kxf wide"><span class="kx-sv wide"><textarea name="boundaries" rows="7" maxlength="4000" placeholder="What they've told you matters to them">${esc(p.boundaries || "")}</textarea></span></label><button class="btn sm">Save</button></form>`, { ico: "lock" });
    }
    return `${header(ctx, { title: "", eyebrow: "Person" })}${hero}${tabs}<div class="prs-body" data-tab="${tab}">${body}</div>`;
  },
};

/* ── editing a person, one part at a time ── */
const SECTIONS = {
  identity: { title: "Identity", fields: [["name", "Full name", "text", { required: true }], ["preferred", "Goes by"], ["pronunciation", "Pronunciation", "text", { placeholder: "e.g. ah-LEKS" }], ["pronouns", "Pronouns"], ["birthday", "Birthday", "text", { placeholder: "YYYY-MM-DD, or MM-DD if you don't know the year" }], ["location", "Lives in"], ["tz", "Time zone", "text", { placeholder: "e.g. Europe/Lisbon" }], ["languages", "Languages", "list"], ["email", "Email", "email"], ["phone", "Phone", "tel"], ["handles", "Elsewhere (handles)", "list"], ["howMet", "How you met", "textarea"], ["metOn", "When you met", "date"]] },
  background: { title: "Background", fields: [["work", "Work"], ["education", "Education", "textarea"], ["career", "Career interests", "textarea"], ["achievements", "Achievements", "textarea"], ["goals", "Goals they've shared", "textarea"], ["circumstances", "Life circumstances", "textarea"]] },
  talk: { title: "Keeping in touch", fields: [["prefMethod", "Best way to reach them", "choice", { options: [["", "Not sure"], ["text", "Text"], ["call", "Call"], ["video", "Video"], ["email", "Email"], ["in person", "In person"], ["social", "Social"]] }], ["prefTimes", "Good times"], ["topics", "Topics you enjoy", "list"], ["contactEvery", "Catch up about every (days)", "number", { hint: "Optional. Only people with a rhythm get a gentle catch-up nudge." }], ["followUp", "Follow up on", "date"]] },
  dates: { title: "Dates to remember", fields: [["anniversary", "Anniversary", "text", { placeholder: "YYYY-MM-DD or MM-DD" }]] },
  relations: { title: "Relationships and connections", fields: [["circles", "Circles", "list", { hint: "Your own groups: College, Climbing, Work…" }]] },
};
function fieldHtml(p, [f, label, type = "text", o = {}]) {
  const v = p[f];
  if (type === "textarea") return `<label class="kxf wide"><span class="kxf-l">${esc(label)}</span><span class="kx-sv wide"><textarea name="${f}" rows="3" maxlength="4000">${esc(v || "")}</textarea></span></label>`;
  if (type === "list") return `<label class="kxf wide"><span class="kxf-l">${esc(label)}</span><span class="kx-sv wide"><input name="${f}" value="${esc((v || []).join(", "))}" placeholder="Separate with commas"></span>${o.hint ? `<small class="kxf-h">${esc(o.hint)}</small>` : ""}</label>`;
  if (type === "choice") return `<label class="kxf"><span class="kxf-l">${esc(label)}</span><span class="kx-sv"><select name="${f}">${o.options.map(([x, l]) => `<option value="${esc(x)}"${(v || "") === x ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></span></label>`;
  return `<label class="kxf${["howMet"].includes(f) ? " wide" : ""}"><span class="kxf-l">${esc(label)}</span><span class="kx-sv"><input name="${f}" type="${type === "number" ? "number" : type}" ${type === "number" ? 'min="3" max="730" inputmode="numeric"' : ""} value="${esc(v ?? "")}"${o.required ? " required" : ""}${o.placeholder ? ` placeholder="${esc(o.placeholder)}"` : ""}></span>${o.hint ? `<small class="kxf-h">${esc(o.hint)}</small>` : ""}</label>`;
}
R.panels["pp-edit"] = (ctx, d) => {
  const p = d.id ? byId(ctx.state, "person", d.id) : { name: "" };
  if (!p) return "";
  const s = SECTIONS[d.sec] || SECTIONS.identity;
  const people = list(ctx.state, "person").filter((q) => q.id !== p.id).sort((a, b) => a.name.localeCompare(b.name));
  const relRows = d.sec === "relations" ? `<div class="kxf wide"><span class="kxf-l">Who they are to you</span><p class="kxf-h">Add each that's true. Give an end date to one that's over; it stays in their history.</p><ul class="prs-relrows" data-rows="relations">${[...(p.relations || []), { type: "", _blank: true }].map((r) => `<li><span class="kx-sv"><select name="rel.type"><option value="">—</option>${Object.entries(REL_LABEL).map(([v, l]) => `<option value="${v}"${r.type === v ? " selected" : ""}>${l}</option>`).join("")}</select></span><span class="kx-sv sm"><input type="date" name="rel.since" value="${esc(r.since || "")}" aria-label="Since"></span><span class="kx-sv sm"><input type="date" name="rel.until" value="${esc(r.until || "")}" aria-label="Until"></span></li>`).join("")}</ul><button type="button" class="btn xs" data-act="pp-relrow">${icon("plus")}<span>Another</span></button></div>
    <div class="kxf wide"><span class="kxf-l">Connected to</span><ul class="prs-relrows" data-rows="ties">${[...(p.ties || []), { person: "", _blank: true }].map((t) => `<li><span class="kx-sv"><select name="tie.person"><option value="">—</option>${people.map((q) => `<option value="${esc(q.id)}"${t.person === q.id ? " selected" : ""}>${esc(q.name)}</option>`).join("")}</select></span><span class="kx-sv"><input name="tie.rel" value="${esc(t.rel || "")}" placeholder="sister, partner, roommate…" aria-label="How"></span></li>`).join("")}</ul><button type="button" class="btn xs" data-act="pp-tierow">${icon("plus")}<span>Another</span></button></div>` : "";
  const datesRows = d.sec === "dates" ? `<div class="kxf wide"><span class="kxf-l">Other dates</span><ul class="prs-relrows" data-rows="dates">${[...(p.dates || []), { label: "", date: "", _blank: true }].map((x) => `<li><span class="kx-sv"><input name="date.label" value="${esc(x.label || "")}" placeholder="What" aria-label="What"></span><span class="kx-sv sm"><input name="date.date" value="${esc(x.date || "")}" placeholder="MM-DD or YYYY-MM-DD" aria-label="When"></span></li>`).join("")}</ul><button type="button" class="btn xs" data-act="pp-daterow">${icon("plus")}<span>Another</span></button></div>` : "";
  const milestones = d.sec === "background" ? `<div class="kxf wide"><span class="kxf-l">Milestones</span><ul class="prs-relrows" data-rows="milestones">${[...(p.milestones || []), { title: "", _blank: true }].map((m) => `<li><span class="kx-sv sm"><input type="date" name="ms.date" value="${esc(m.date || "")}" aria-label="When"></span><span class="kx-sv"><input name="ms.title" value="${esc(m.title || "")}" placeholder="Graduated, moved, new job…" aria-label="What"></span></li>`).join("")}</ul><button type="button" class="btn xs" data-act="pp-msrow">${icon("plus")}<span>Another</span></button></div>` : "";
  return `<form class="rse prs-editf" data-form="pp-edit" data-id="${esc(p.id || "")}" data-sec="${esc(d.sec || "identity")}">
    <header class="rse-h"><div><div class="eyebrow">${esc(p.name || "New person")}</div><h2>${d.id ? esc(s.title) : "Add a person"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="kx-grid">${s.fields.map((f) => fieldHtml(p, f)).join("")}</div>${relRows}${datesRows}${milestones}
    ${!d.id ? `<p class="hint small">Start with a name. Everything else can come later, a little at a time.</p>` : ""}
    <footer class="rse-f"><button class="btn primary">${d.id ? "Save" : "Add"}</button>${d.id ? `<button type="button" class="btn ghost danger" data-act="pp-remove" data-id="${esc(p.id)}">Remove person</button>` : ""}</footer>
  </form>`;
};
const rowsOf = (f, a, b) => [...f.querySelectorAll(`[name="${a}"]`)].map((x, i) => [x.value.trim(), f.querySelectorAll(`[name="${b}"]`)[i]?.value.trim() || ""]);
R.forms["pp-edit"] = (f) => {
  const st = H.state(), prev = f.dataset.id ? byId(st, "person", f.dataset.id) : null;
  const s = SECTIONS[f.dataset.sec] || SECTIONS.identity, patch = {};
  for (const [name, , type] of s.fields) {
    const el = f.elements[name]; if (!el) continue;
    const v = el.value.trim();
    patch[name] = type === "list" ? v.split(",").map((x) => x.trim()).filter(Boolean) : type === "number" ? (v ? Number(v) : undefined) : v || undefined;
  }
  if (f.dataset.sec === "relations") {
    const rel = [...f.querySelectorAll('[name="rel.type"]')].map((x, i) => ({ type: x.value, since: f.querySelectorAll('[name="rel.since"]')[i].value || undefined, until: f.querySelectorAll('[name="rel.until"]')[i].value || undefined })).filter((r) => r.type);
    patch.relations = rel;
    patch.ties = rowsOf(f, "tie.person", "tie.rel").filter(([id]) => id).map(([person, rel2]) => ({ person, rel: rel2 || undefined }));
  }
  if (f.dataset.sec === "dates") patch.dates = rowsOf(f, "date.label", "date.date").filter(([l, d]) => l && d).map(([label, date]) => ({ label, date }));
  if (f.dataset.sec === "background") patch.milestones = rowsOf(f, "ms.title", "ms.date").filter(([t]) => t).map(([title, date]) => ({ title, date: date || undefined }));
  const rec = saveRecord("person", { ...(prev || {}), ...patch });
  if (!rec) return false;
  H.closePanel();
  if (!prev) location.hash = personHref(rec); else H.toast("Saved");
  return false;
};
const addRow = (el, sel) => { const ul = el.previousElementSibling; const li = ul?.lastElementChild?.cloneNode(true); if (!li) return false; li.querySelectorAll("input,select").forEach((x) => { x.value = ""; }); ul.append(li); return false; };
R.acts["pp-relrow"] = (el) => addRow(el); R.acts["pp-tierow"] = (el) => addRow(el); R.acts["pp-daterow"] = (el) => addRow(el); R.acts["pp-msrow"] = (el) => addRow(el);
R.acts["pp-new"] = () => { H.openPanel({ kind: "pp-edit", sec: "identity" }); return false; };
R.acts["pp-edit"] = (el) => { H.openPanel({ kind: "pp-edit", id: H.ctx().params?.id, sec: el.dataset.sec }); return false; };
R.acts["pp-tab"] = (el) => { H.setRouteParams({ id: H.ctx().params?.id, tab: el.dataset.t }); return false; };
R.acts["pp-remove"] = (el) => { H.closePanel(); H.runAct("hq-del", { kind: "person", id: el.dataset.id }); return false; };
const mutate = (id, fn, msg = "") => { const p = byId(H.state(), "person", id); if (!p) return; const next = fn(structuredClone(p)); if (next && saveRecord("person", next, { silent: true })) { if (msg) H.toast(msg); H.render(); } };
const curId = () => H.ctx().params?.id;
R.acts["pp-fav"] = (el) => { mutate(el.dataset.id, (p) => ({ ...p, favorite: !p.favorite })); return false; };
R.acts["pp-tick"] = (el) => { mutate(curId(), (p) => ({ ...p, [el.dataset.f]: (p[el.dataset.f] || []).map((x) => (x.id === el.dataset.i ? { ...x, done: !x.done } : x)) })); return false; };
R.acts["pp-drop"] = (el) => { mutate(curId(), (p) => ({ ...p, [el.dataset.f]: (p[el.dataset.f] || []).filter((x) => x.id !== el.dataset.i) })); return false; };
R.forms["pp-add"] = (f) => {
  const text = f.elements.text.value.trim(); if (!text) return false;
  const k = H.ctx().today, field = f.dataset.f, dk = f.dataset.date;
  mutate(curId(), (p) => ({ ...p, [field]: [...(p[field] || []), { text, ...(dk ? { [dk]: f.elements.date?.value || undefined } : { on: k }) }] }), "Added");
  return false;
};
R.forms["pp-quick"] = (f) => {
  const text = f.elements.text.value.trim(); if (!text) return false;
  const field = f.elements.f.value, k = H.ctx().today;
  mutate(f.dataset.id, (p) => ({ ...p, [field]: [...(p[field] || []), { text, ...(field === "promises" ? {} : { on: k }) }] }), { questions: "Saved for next time", updates: "Noted", remember: "Noted", promises: "Added to what you said you'd do" }[field]);
  return false;
};
R.forms["pp-int"] = (f) => { const v = f.elements.v.value.trim(); if (!v) return false; mutate(curId(), (p) => ({ ...p, [f.dataset.f]: [...new Set([...(p[f.dataset.f] || []), v])] })); return false; };
R.acts["pp-int-drop"] = (el) => { mutate(curId(), (p) => ({ ...p, [el.dataset.f]: (p[el.dataset.f] || []).filter((_, i) => i !== Number(el.dataset.i)) })); return false; };
R.forms["pp-diet"] = (f) => { mutate(curId(), (p) => ({ ...p, diet: f.elements.diet.value.trim() || undefined }), "Saved"); return false; };
R.forms["pp-private"] = (f) => { mutate(f.dataset.id, (p) => ({ ...p, boundaries: f.elements.boundaries.value.trim() || undefined }), "Saved privately"); return false; };
// a photo: chosen on this device, shrunk here to about 160 px (a small JPEG kept in the record), never uploaded elsewhere
R.acts["pp-photo"] = (el) => {
  const id = el.dataset.id, inp = document.createElement("input");
  inp.type = "file"; inp.accept = "image/*";
  inp.onchange = () => {
    const file = inp.files?.[0]; if (!file) return;
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const S = 160, c = document.createElement("canvas"), s = Math.min(img.width, img.height);
      c.width = S; c.height = S;
      c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, S, S);
      URL.revokeObjectURL(url);
      const data = c.toDataURL("image/jpeg", 0.82);
      if (data.length > 39000) { H.toast("That photo is too detailed; try another"); return; }
      mutate(id, (p) => ({ ...p, photo: data }), "Photo saved");
    };
    img.onerror = () => { URL.revokeObjectURL(url); H.toast("That file couldn't be read as a picture"); };
    img.src = url;
  };
  inp.click();
  return false;
};

/* ── logging a moment ── */
R.acts["pp-log"] = (el) => {
  const ex = el.dataset.id ? byId(H.state(), "interaction", el.dataset.id) : null;
  H.openPanel({ kind: "pp-ix", rec: ex ? structuredClone(ex) : { date: H.ctx().today, type: "meeting", people: el.dataset.p ? [el.dataset.p] : H.ctx().page === "person" && H.ctx().params?.id ? [H.ctx().params.id] : [] } });
  return false;
};
R.panels["pp-ix"] = (ctx, d) => {
  const r = d.rec, st = ctx.state;
  const people = list(st, "person").sort((a, b) => (a.preferred || a.name).localeCompare(b.preferred || b.name)).map((p) => ({ id: p.id, name: p.preferred || p.name }));
  const evs = list(st, "event").filter((e) => e.start === r.date && !e.archived).slice(0, 8);
  return `<form class="rse prs-ixf" data-form="pp-ix" data-id="${esc(r.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">People</div><h2>${r.id ? "A moment together" : "Log a moment"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${tiles({ name: "type", value: r.type, compact: true, options: Object.entries(TYPE_LABEL).map(([v, label]) => ({ v, label, ico: TYPE_ICO[v] })), label: "What" })}
    ${pickPeople({ name: "people", value: r.people || [], list: people, withMe: false, label: "Who", empty: "Add people first, on the People page." })}
    <div class="kx-grid">
      <label class="kxf"><span class="kxf-l">When</span><span class="kx-sv"><input type="date" name="date" value="${esc(r.date)}" required></span></label>
      <label class="kxf"><span class="kxf-l">Time</span><span class="kx-sv"><input type="time" name="time" value="${esc(r.time || "")}"></span></label>
      <label class="kxf wide"><span class="kxf-l">Title</span><span class="kx-sv wide"><input name="title" maxlength="200" value="${esc(r.title || "")}" placeholder="Dinner, a long call, her birthday…"></span></label>
      <label class="kxf wide"><span class="kxf-l">Where</span><span class="kx-sv wide"><input name="place" maxlength="200" value="${esc(r.place || "")}"></span></label>
    </div>
    <label class="kxf wide"><span class="kxf-l">What you want to remember</span><span class="kx-sv wide"><textarea name="notes" rows="4" maxlength="8000">${esc(r.notes || "")}</textarea></span></label>
    ${more("Gift, calendar link and more", `<div class="kx-grid"><label class="kxf"><span class="kxf-l">Gift</span><span class="kx-sv"><select name="giftDir"><option value="">No gift</option><option value="given"${r.gift?.dir === "given" ? " selected" : ""}>I gave</option><option value="received"${r.gift?.dir === "received" ? " selected" : ""}>I received</option></select></span></label><label class="kxf"><span class="kxf-l">What</span><span class="kx-sv"><input name="giftItem" maxlength="200" value="${esc(r.gift?.item || "")}"></span></label>
      ${evs.length ? `<label class="kxf wide"><span class="kxf-l">Part of a calendar event</span><span class="kx-sv wide"><select name="eventId"><option value="">—</option>${evs.map((e) => `<option value="${esc(e.id)}"${r.eventId === e.id ? " selected" : ""}>${esc(e.title)}</option>`).join("")}</select></span></label>` : ""}</div>
      ${toggle({ name: "highlight", checked: !!r.highlight, label: "A highlight", hint: "Shows in memories and the Life Archive" })}`, { open: !!(r.gift || r.eventId || r.highlight) })}
    <footer class="rse-f"><button class="btn primary">${r.id ? "Save" : "Log it"}</button>${r.id ? `<button type="button" class="btn ghost danger" data-act="pp-ix-del" data-id="${esc(r.id)}">Delete</button>` : ""}</footer>
  </form>`;
};
R.forms["pp-ix"] = (f) => {
  const prev = f.dataset.id ? byId(H.state(), "interaction", f.dataset.id) : {};
  const e = f.elements, giftDir = e.giftDir?.value;
  const rec = saveRecord("interaction", { ...prev, type: f.querySelector('[name="type"]:checked')?.value || "other", people: [...f.querySelectorAll('[name="people"]:checked')].map((x) => x.value), date: e.date.value, time: e.time.value || undefined, title: e.title.value.trim() || undefined, place: e.place.value.trim() || undefined, notes: e.notes.value || undefined, gift: giftDir ? { dir: giftDir, item: e.giftItem.value.trim() || undefined } : undefined, eventId: e.eventId?.value || undefined, highlight: e.highlight?.checked || undefined });
  if (!rec) return false;
  H.closePanel(); H.toast(f.dataset.id ? "Saved" : "Logged");
  return false;
};
R.acts["pp-ix-del"] = (el) => { H.closePanel(); H.runAct("hq-del", { kind: "interaction", id: el.dataset.id }); return false; };

/* ══ #/circles ══════════════════════════════════════════════════════════ */
R.pages.circles = {
  title: "Circles & map",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, all = list(st, "person"), c = ctx.params?.c || null;
    if (!all.length) return `${header(ctx, { title: "Circles & map" })}${section("", empty({ ico: "network", title: "Nobody to map yet", text: "Add people and the circles they belong to. The map groups them by circle, never by how close anyone is.", action: `<button type="button" class="btn primary" data-act="pp-new">Add person</button>` }))}`;
    const m = mapLayout(all, k, { circle: c });
    const byId2 = new Map(m.nodes.map((n) => [n.id, n]));
    const groups = circlesOf(all, k);
    const sel = c ? groups.find((g) => g.id === c) : null;
    const shared = sel ? sharedAmong(sel.people).slice(0, 8) : [];
    const arc = (s) => { const r = m.R + 14, large = s.a1 - s.a0 > Math.PI ? 1 : 0; const p = (a) => `${(m.cx + Math.cos(a) * r).toFixed(1)} ${(m.cy + Math.sin(a) * r).toFixed(1)}`; return s.a1 - s.a0 >= Math.PI * 2 - 0.001 ? "" : `<path class="pmap-arc" d="M ${p(s.a0 + 0.04)} A ${r} ${r} 0 ${large} 1 ${p(s.a1 - 0.04)}"/>`; };
    return `${header(ctx, { title: "Circles & map", sub: "Everyone you've added, grouped by circle. Position on the map means nothing about closeness; lines are connections you recorded." })}
      <div class="prs-chips" role="group" aria-label="Highlight a circle">${[["", "All"], ...groups.map((g) => [g.id, `${g.label} · ${g.people.length}`])].map(([id, l]) => `<button type="button" class="srcchip${(c || "") === id ? " on" : ""}" aria-pressed="${(c || "") === id}" data-act="pm-c" data-c="${esc(id)}">${esc(l)}</button>`).join("")}</div>
      <div class="pmap-wrap">
        <svg class="pmap" viewBox="0 0 720 520" role="img" aria-label="Map of people by circle">
          ${m.sectors.map(arc).join("")}
          ${m.edges.map((e) => { const a = byId2.get(e.a), b = byId2.get(e.b); return a && b ? `<line class="pmap-edge${a.dim || b.dim ? " dim" : ""}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"><title>${esc(e.rel)}</title></line>` : ""; }).join("")}
          <circle class="pmap-me" cx="${m.cx}" cy="${m.cy}" r="22"/><text class="pmap-mel" x="${m.cx}" y="${m.cy + 4}" text-anchor="middle">You</text>
          ${m.sectors.map((s) => `<text class="pmap-sl" x="${s.lx}" y="${s.ly}" text-anchor="middle">${esc(s.label)}</text>`).join("")}
          ${m.nodes.map((n) => `<a href="#/person?id=${encodeURIComponent(n.id)}" class="pmap-n${n.dim ? " dim" : ""}" aria-label="${esc(n.name)}"><circle cx="${n.x}" cy="${n.y}" r="17" style="--h:${hue(n.id)}"/><text x="${n.x}" y="${n.y + 4}" text-anchor="middle">${esc(initials(n.name))}</text><text class="pmap-nl" x="${n.x}" y="${n.y + 32}" text-anchor="middle">${esc(n.name.split(" ")[0])}</text></a>`).join("")}
        </svg>
      </div>
      <div class="prs-2">
        ${sel ? section(`${sel.label}`, `<ul class="prs-list">${sel.people.map((p) => `<li><a href="${personHref(p)}">${face(p, "xs")}<span><b>${esc(p.preferred || p.name)}</b><small>${esc(relationLine(p, k))}</small></span></a></li>`).join("")}</ul>`, { ico: "layers" }) : section("Circles", `<ul class="pmap-groups">${groups.map((g) => `<li><button type="button" class="pmap-g" data-act="pm-c" data-c="${esc(g.id)}"><b>${esc(g.label)}</b><span class="pmap-faces">${g.people.slice(0, 5).map((p) => face(p, "xs")).join("")}${g.people.length > 5 ? `<em>+${g.people.length - 5}</em>` : ""}</span></button></li>`).join("")}</ul>`, { ico: "layers" })}
        ${sel ? section("What they have in common", shared.length ? `<ul class="prs-list">${shared.map((s) => `<li><span class="pmap-sh"><b>${esc(s.value)}</b><small>${esc(s.people.map((p) => p.preferred || p.name).join(", "))}</small></span></li>`).join("")}</ul><p class="hint small">From interests you recorded: ideas for a group plan.</p>` : `<p class="hint small">No interests recorded in common yet.</p>`, { ico: "sparkles" }) : ""}
      </div>`;
  },
};
R.acts["pm-c"] = (el) => { H.setRouteParams(el.dataset.c ? { c: el.dataset.c } : {}); return false; };

/* ══ #/social ═══════════════════════════════════════════════════════════ */
R.pages.social = {
  title: "Plans & follow-ups",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, all = list(st, "person"), ix = list(st, "interaction");
    const open = openItems(all, k), cu = catchUps(all, ix, k), gifts = giftPlan(all, k, 120);
    const bdays = all.flatMap((p) => upcomingFor(p, k, 60).filter((x) => ["birthday", "anniversary", "date"].includes(x.kind)).map((x) => ({ ...x, p }))).sort((a, b) => a.date.localeCompare(b.date));
    const plansTogether = list(st, "experience").filter((x) => x.status === "planned").sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    return `${header(ctx, { title: "Plans & follow-ups", sub: "What you said you'd do, plans you talked about, dates coming up and gift ideas. Nothing here is a score." })}
      <div class="prs-2">
        ${section("Follow-ups", open.length ? `<ul class="prs-list">${open.map((x) => `<li class="${x.overdue ? "late" : ""}">${x.id ? `<button type="button" class="rcheck" data-act="pp-soc-tick" data-p="${esc(x.p.id)}" data-f="${x.kind === "promise" ? "promises" : "plans"}" data-i="${esc(x.id)}" aria-label="Done"></button>` : ""}<a href="${personHref(x.p, "talk")}">${face(x.p, "xs")}<span><b>${esc(x.text)}</b><small>${esc(x.p.preferred || x.p.name)}${x.date ? ` · ${esc(x.date === k ? "today" : relDays(x.date, k))}` : ""}</small></span></a></li>`).join("")}</ul>` : `<p class="hint small">Promises, plans and follow-up dates you add to people show here.</p>`, { ico: "handshake" })}
        ${section("Dates coming up", bdays.length ? `<ul class="prs-list">${bdays.map((x) => `<li><a href="${personHref(x.p)}">${face(x.p, "xs")}<span><b>${esc(x.p.preferred || x.p.name)}: ${esc(x.label)}${x.years ? ` (${x.years})` : ""}</b><small>${esc(x.date === k ? "Today" : relDays(x.date, k))}${(x.p.gifts || []).length ? ` · ${plural(x.p.gifts.length, "gift idea")}` : ""}</small></span></a></li>`).join("")}</ul>` : `<p class="hint small">Nothing in the next 60 days.</p>`, { ico: "gift" })}
        ${cu.length ? section("Time to catch up?", `<ul class="prs-list">${cu.map((x) => `<li><a href="${personHref(x.p)}">${face(x.p, "xs")}<span><b>${esc(x.p.preferred || x.p.name)}</b><small>${esc(x.text)}</small></span></a></li>`).join("")}</ul>`, { ico: "repeat" }) : ""}
        ${section("Gift planning", gifts.length ? `<ul class="prs-gifts">${gifts.map((g) => `<li><a href="${personHref(g.p, "interests")}">${face(g.p, "xs")}<b>${esc(g.p.preferred || g.p.name)}</b></a>${g.next ? `<small>${esc(g.next.label)} ${esc(relDays(g.next.date, k))}</small>` : ""}<ul class="prs-chipl">${g.ideas.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></li>`).join("")}</ul>` : `<p class="hint small">Gift ideas you add to people collect here, next to their next occasion.</p>`, { ico: "gift" })}
        ${plansTogether.length ? section("Planned together", `<ul class="prs-list">${plansTogether.map((x) => `<li><button type="button" class="prs-ixr" data-act="hq-edit" data-kind="experience" data-id="${esc(x.id)}">${icon("calendar")}<span><b>${esc(x.title)}</b><small>${esc([x.date ? relDays(x.date, k) : "no date", x.with].filter(Boolean).join(" · "))}</small></span></button></li>`).join("")}</ul>`, { ico: "calendar" }) : ""}
      </div>`;
  },
};
R.acts["pp-soc-tick"] = (el) => { const p = byId(H.state(), "person", el.dataset.p); if (p) { saveRecord("person", { ...p, [el.dataset.f]: (p[el.dataset.f] || []).map((x) => (x.id === el.dataset.i ? { ...x, done: true } : x)) }, { silent: true }); H.toast("Done"); H.render(); } return false; };
R.counts.socialnav = (ctx) => { const n = openItems(list(ctx.state, "person"), ctx.today).filter((x) => x.overdue).length; return n ? String(n) : ""; };

/* quick actions */
R.quick.push(
  { id: "log-moment", label: "Log a moment with someone", icon: "people", dept: "people", act: "pp-log", words: "people call dinner met friend interaction timeline" },
  { id: "add-person", label: "Add a person", icon: "user", dept: "people", act: "pp-new", words: "people contact friend family" },
);
