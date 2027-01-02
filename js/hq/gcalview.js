/* ──────────────────────────────────────────────────────────────────────────
   Connected Google calendars in the page: choosing one for a new event,
   guests and a video link, a preview before anything is sent, answering
   invitations, and "Find a time".

   A Google event is changed at Google first. Ash HQ shows the change only
   once Google has accepted it, and never says "saved" before then. Nothing
   emails anyone unless the preview said it would and you pressed the button.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, timeText, shortDate, dur, plural, WD_LONG, MO_LONG, WD, MO } from "./kit.js";
import { R, H, list, byId, stamps } from "./registry.js";
import { LAYOUTS } from "./forms.js";
import { hqOf } from "./records.js";
import { addDays, parseKey, fromMin, toMin, weekdayOf, dayMinutes } from "./recur.js";
import { eventsBetween, eventsOn, detachOccurrence } from "./time.js";
import { gcalRef } from "./gcalmap.js";
import { parseAddressList } from "./mail.js";
import { dayAvailability, findSlots, busyByDay, isMeeting } from "./schedule.js";
import { travelDays } from "./lifestyle.js";
import { calFeeds } from "./calendar.js";

/* ── which Google calendars there are, and which can be changed ── */

let gc = null, gcLoading = null;
export const gcalAccounts = () => gc;
export function loadGcals(force = false) {
  if (gc && !force) return Promise.resolve(gc);
  if (!gcLoading) gcLoading = H.api.gcals().then((r) => { gc = r.accounts || []; return gc; }).catch(() => { gc = gc || []; return gc; }).finally(() => { gcLoading = null; });
  return gcLoading;
}
/** Calendars an event can be created in: [{ key: "conn|cal", conn, cal, name, account }]. None while you explore
    sample data: a sample event stays in the tab, and nothing reaches Google or invites anyone (js/store.js agrees). */
export const writableCals = () => H.state()?.explore ? [] : (gc || []).flatMap((a) => (a.writable ? a.calendars.filter((c) => c.writable && c.on).map((c) => ({ key: `${a.id}|${c.id}`, conn: a.id, cal: c.id, name: c.name, account: a.account, synthetic: a.synthetic, primary: c.primary })) : []));
const calOf = (rec) => { const r = gcalRef(rec); if (!r || !gc) return null; const a = gc.find((x) => x.id === r.conn); const c = a?.calendars.find((x) => x.id === r.cal); return a && c ? { acct: a, cal: c, writable: !!c.writable } : null; };
const guests = (rec) => (rec?.attendees || []).filter((a) => !a.self);
/** The colour of the Google calendar an event lives in, for "colour by calendar" (shown here only; nothing is written to Google). */
R.calColor = (ev) => (ev?.gcal ? calOf(ev)?.cal?.color || null : null);
const lastCal = () => { try { return localStorage.getItem("ash-gcal-target") || ""; } catch { return ""; } };
const rememberCal = (k) => { try { localStorage.setItem("ash-gcal-target", k); } catch { /* private mode */ } };

/* ── the event form: which calendar, guests, a video link ── */

const baseLayout = LAYOUTS.event;
LAYOUTS.event = (ctx) => {
  const rows = baseLayout(ctx);
  const editing = ctx._editing ? byId(ctx.state, "event", ctx._editing) : null;
  const cals = writableCals();
  if (gc == null) loadGcals().then(() => { if (H.panel()?.kind === "record" && H.panel()?.rk === "event") H.refreshPanel(); });
  const extra = [];
  if (!editing && cals.length) {
    const def = cals.some((c) => c.key === lastCal()) ? lastCal() : "";
    extra.push({ f: "_cal", label: "Calendar", type: "choice", def, opts: [["", "Ash HQ only (not shared)"], ...cals.map((c) => [c.key, `Google · ${c.name}${c.name === c.account ? "" : ` (${c.account})`}${c.synthetic ? " · stand-in" : ""}`])], wide: true });
    extra.push({ f: "_att", label: "Guests (emails, comma separated)", ph: "name@example.com, …", wide: true, hint: "Only for a Google calendar. You'll see who gets an invitation before anything is sent." });
    extra.push({ f: "_meet", label: "Add a Google Meet video link", type: "bool" });
  } else if (editing?.gcal && calOf(editing)?.writable) {
    extra.push({ f: "_att", label: "Guests (emails, comma separated)", ph: "name@example.com, …", wide: true, def: guests(editing).map((a) => a.email).join(", "), hint: "Changes to guests are previewed before Google emails anyone." });
  }
  if (!extra.length) return rows;
  const at = rows.findIndex((r) => r.f === "title") + 1;
  return [...rows.slice(0, at), ...extra, ...rows.slice(at)]; // guests and video hide while “Ash HQ only” is picked (CSS)
};

/* ── saving: Google first, and a preview whenever someone would be emailed ── */

const strip = (raw) => { const { _cal, _att, _meet, _new, _detach, _gocc, ...rest } = raw; return rest; };
// one key per form or preview: pressing Create twice, or "Try again" after a dropped connection, can't add two
const reqKey = (p) => (p ? (p.reqKey ||= `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`) : "");
const addrs = (txt) => parseAddressList(String(txt || "")).map((a) => ({ email: a.email.toLowerCase(), name: a.name || undefined })).filter((a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email));
const formEl = () => document.querySelector('#paneldlg form[data-form="record"]');
function setBusy(form, on, label = "Saving to Google…") {
  const b = form?.querySelector('button[type="submit"]');
  if (!b) return;
  if (on) { b.dataset.label = b.textContent; b.textContent = label; b.disabled = true; } else { b.textContent = b.dataset.label || b.textContent; b.disabled = false; }
}
/** Put what Google returned into this page's state: the only way a Google change shows here. */
function applyItem(item, gone = null) {
  const s = H.state();
  const cur = s.library?.events || [];
  if (gone) s.library = { ...s.library, events: cur.filter((e) => e.id !== gone) };
  else if (item) {
    s.library = { ...s.library, events: cur.some((e) => e.id === item.id) ? cur.map((e) => (e.id === item.id ? item : e)) : [...cur, item] };
    if (item.updatedAt) stamps.set(`event:${item.id}`, item.updatedAt);
  }
  H.render();
}
const offline = () => navigator.onLine === false;
const failText = (e) => (e.status === 403 || e.data?.kind === "permission" ? e.message : `Google Calendar didn't take it: ${e.message}`);

async function googleSave(rec, { notify = false, form = null, quiet = false } = {}) {
  if (offline()) { H.toast("Changes to a Google calendar need a connection. Nothing was changed."); return false; }
  setBusy(form, true);
  try {
    const r = await H.api.putGoogleEvent({ ...rec, _base: stamps.get(`event:${rec.id}`) }, notify);
    applyItem(r.item);
    if (!quiet) H.toast(notify ? "Saved in Google Calendar, and guests were sent the update" : "Saved in Google Calendar");
    return true;
  } catch (e) {
    if (e.status === 409 && e.data?.conflict) { applyItem(e.data.current); H.toast("This event changed in Google Calendar after you opened it, so your change wasn't applied. The latest version is shown."); }
    else H.toast(failText(e));
    return false;
  } finally { setBusy(form, false); }
}
async function googleCreate({ rec, conn, cal, notify, meet, key }, form = null) {
  if (offline()) { H.toast("Adding to a Google calendar needs a connection. Nothing was sent."); return false; }
  setBusy(form, true, "Adding to Google…");
  try {
    const { id, ...event } = rec;
    const r = await H.api.gcalCreate({ conn, cal, event, sendUpdates: notify ? "all" : "none", meet, key });
    applyItem(r.item);
    H.closePanel();
    H.toast(notify && guests(rec).length ? `Added to Google Calendar. ${plural(guests(rec).length, "invitation")} sent.` : "Added to Google Calendar");
    return true;
  } catch (e) {
    H.toast(e.data?.duplicate ? (/being added/.test(e.message) ? "It's already being added." : "That email is already on your calendar, so it wasn't added twice.") : failText(e));
    return false;
  } finally { setBusy(form, false); }
}
async function googleDelete(rec, notify) {
  if (offline()) { H.toast("Deleting from a Google calendar needs a connection. Nothing was changed."); return false; }
  try {
    await H.api.deleteGoogleEvent(rec.id, notify);
    applyItem(null, rec.id);
    H.toast(notify ? "Deleted from Google Calendar, and guests were told" : "Deleted from Google Calendar");
    return true;
  } catch (e) { H.toast(failText(e)); return false; }
}

// every other way an event is saved (dragging it, skipping a date) comes here for a Google event
R.external.event = {
  owns: (rec, prev) => !!(prev?.gcal || rec.gcal),
  save: (rec) => { googleSave(rec, { quiet: false }); },
  remove: (rec) => { googleDelete(rec, false); },
};

/** Change one date of a repeating Google event; the rest of the series stays as it is. */
async function googleOccurrence({ seriesId, date, rec, notify }, form = null) {
  if (offline()) { H.toast("Changes to a Google calendar need a connection. Nothing was changed."); return false; }
  setBusy(form, true);
  try {
    const { id, of, ofDate, gcal, etag, recur, ...event } = rec;
    const r = await H.api.gcalOccurrence({ id: seriesId, date, action: "edit", event, sendUpdates: notify ? "all" : "none" });
    applyItem(r.item);
    if (r.series) applyItem(r.series);
    H.toast(`Changed for ${shortDate(date)} only in Google Calendar${notify ? ", and guests were told" : ""}`);
    return true;
  } catch (e) { H.toast(e.data?.conflict ? e.message : failText(e)); return false; }
  finally { setBusy(form, false); }
}
const prevHook = R.hooks.event;
R.hooks.event = (raw, base, ctx) => {
  if (raw._gocc) { // one date of a Google series (see gc-occ-edit)
    const { id: seriesId, date } = raw._gocc;
    const series = byId(H.state(), "event", seriesId);
    const rec = { ...strip(raw), recur: undefined };
    if (raw._att != null && series) {
      const keep = new Map((series.attendees || []).map((a) => [a.email, a]));
      rec.attendees = [...(series.attendees || []).filter((a) => a.self), ...addrs(raw._att).map((a) => keep.get(a.email) || a)];
    }
    if (guests(rec).length) { H.openPanel({ kind: "gcpreview", mode: "occ", rec, prev: series, seriesId, date, added: [], removed: [], notify: true, back: raw }); return false; }
    googleOccurrence({ seriesId, date, rec, notify: false }, formEl()).then((ok) => { if (ok) H.closePanel(); });
    return false;
  }
  const target = raw._cal || "";
  const editingGoogle = !!base?.gcal;
  if (!target && !editingGoogle) return strip(prevHook ? prevHook(raw, base, ctx) || raw : raw);
  const form = formEl();
  if (target) {
    const [conn, ...rest] = target.split("|");
    const cal = rest.join("|");
    rememberCal(target);
    const rec = { ...strip(raw), attendees: addrs(raw._att) };
    if (!rec.attendees.length) delete rec.attendees;
    const meet = raw._meet === true;
    const key = reqKey(H.panel());
    if (rec.attendees?.length || meet) { H.openPanel({ kind: "gcpreview", mode: "create", rec, conn, cal, meet, notify: true, back: raw, reqKey: key }); return false; }
    googleCreate({ rec, conn, cal, notify: false, meet, key }, form);
    return false;
  }
  // an existing Google event
  const before = guests(base).map((a) => a.email);
  const next = { ...strip(raw) };
  if (raw._att != null) {
    const keep = new Map((base.attendees || []).map((a) => [a.email, a]));
    const self = (base.attendees || []).filter((a) => a.self);
    next.attendees = [...self, ...addrs(raw._att).map((a) => keep.get(a.email) || a)];
  }
  const after = guests(next).map((a) => a.email);
  const timeOrPlace = ["start", "end", "startTime", "endTime", "allDay", "location", "title", "status"].some((k) => (base[k] ?? "") !== (next[k] ?? ""));
  const added = after.filter((e) => !before.includes(e)), removed = before.filter((e) => !after.includes(e));
  if (after.length && (timeOrPlace || added.length || removed.length) || removed.length) {
    H.openPanel({ kind: "gcpreview", mode: "update", rec: next, prev: base, added, removed, notify: true, back: raw });
    return false;
  }
  googleSave(next, { form }).then((ok) => { if (ok) H.closePanel(); });
  return false;
};

const whenText = (r) => {
  const d = parseKey(r.start);
  const day = `${WD_LONG[d.getDay()]}, ${MO_LONG[d.getMonth()]} ${d.getDate()}`;
  if (r.allDay) return `${day}${r.end && r.end > r.start ? ` to ${shortDate(r.end)}` : ""}, all day`;
  return `${day}, ${timeText(r.startTime || "09:00")}${r.endTime ? `–${timeText(r.endTime)}` : ""}${r.tz ? ` (${r.tz.replace(/_/g, " ")})` : ""}`;
};
R.panels.gcpreview = (ctx, p) => {
  const r = p.rec;
  const cal = p.mode === "create" ? writableCals().find((c) => c.key === `${p.conn}|${p.cal}`) : calOf(p.prev);
  const calName = p.mode === "create" ? cal ? `${cal.name} · ${cal.account}` : "Google Calendar" : cal ? `${cal.cal.name} · ${cal.acct.account}` : r.feed || "Google Calendar";
  const g = guests(r);
  const who = (list) => list.map((e) => `<li>${icon("mail")}<span>${esc(e)}</span></li>`).join("");
  const sendLabel = p.mode === "create" ? `Email an invitation to ${g.length === 1 ? g[0].email : plural(g.length, "guest")}` : `Email ${g.length + (p.removed?.length || 0) === 1 ? "the guest" : "the guests"} about this change`;
  const anyone = g.length || p.removed?.length;
  return `<div class="qk gcp">
    <header><div><div class="eyebrow">${p.mode === "create" ? "Check before it's sent" : p.mode === "occ" ? `Only ${esc(shortDate(p.date))} changes` : "Check before saving"}</div><h2>${esc(r.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <dl class="ev-dl">
      <dt>Calendar</dt><dd>${icon("calendar")} Google · ${esc(calName)}${cal?.synthetic || cal?.acct?.synthetic ? ` <em class="ix-synth">stand-in account: nothing leaves Ash HQ</em>` : ""}</dd>
      <dt>When</dt><dd>${esc(whenText(r))}</dd>
      ${r.location ? `<dt>Where</dt><dd>${esc(r.location)}</dd>` : ""}
      ${p.meet ? `<dt>Video</dt><dd>Google adds a Meet link when it creates the event</dd>` : ""}
      ${g.length ? `<dt>Guests</dt><dd><ul class="gcp-who">${who(g.map((a) => a.email))}</ul></dd>` : ""}
      ${p.added?.length && p.mode === "update" ? `<dt>New guests</dt><dd>${esc(p.added.join(", "))}</dd>` : ""}
      ${p.removed?.length ? `<dt>Removed</dt><dd>${esc(p.removed.join(", "))}</dd>` : ""}
    </dl>
    ${anyone ? `<label class="hq-check gcp-send"><input type="checkbox" data-gcp-notify${p.notify ? " checked" : ""}> <span><b>${esc(sendLabel)}</b><em>Google sends it from your account. Untick to ${p.mode === "create" ? "add them without an email" : "save quietly"}: they'll still see it in their calendar if they use Google.</em></span></label>` : ""}
    <div class="formfoot"><button type="button" class="btn ghost" data-act="gcp-back">Back to edit</button><button type="button" class="btn primary" data-act="gcp-go">${p.mode === "create" ? (anyone && p.notify ? "Create and send" : "Create in Google") : anyone && p.notify ? "Save and email guests" : "Save in Google"}</button></div>
  </div>`;
};
document.addEventListener("change", (e) => {
  if (!e.target.matches?.("[data-gcp-notify]")) return;
  const p = H.panel(); if (!p) return;
  p.notify = e.target.checked;
  H.refreshPanel();
});
R.acts["gcp-back"] = () => {
  const p = H.panel(); if (!p) return false;
  const draft = p.mode === "create" ? { ...p.back, _new: true } : p.mode === "occ" ? { ...p.back } : { ...p.prev, ...p.back };
  H.openPanel({ kind: "record", rk: "event", draft, ...(p.reqKey ? { reqKey: p.reqKey } : {}) });
  return false;
};
R.acts["gcp-go"] = (el) => {
  const p = H.panel(); if (!p) return false;
  el.disabled = true; el.textContent = p.mode === "create" ? "Adding…" : "Saving…";
  const anyone = guests(p.rec).length || p.removed?.length;
  const notify = !!(anyone && p.notify);
  if (p.mode === "create") googleCreate({ rec: p.rec, conn: p.conn, cal: p.cal, notify, meet: !!p.meet, key: reqKey(p) }).then((ok) => { if (!ok) { el.disabled = false; el.textContent = "Try again"; } });
  else if (p.mode === "occ") googleOccurrence({ seriesId: p.seriesId, date: p.date, rec: p.rec, notify }).then((ok) => { if (ok) H.closePanel(); else { el.disabled = false; el.textContent = "Try again"; } });
  else googleSave(p.rec, { notify }).then((ok) => { if (ok) H.closePanel(); else { el.disabled = false; el.textContent = "Try again"; } });
  return false;
};

/* deleting: Google first, and guests are only told if you say so */
const baseDel = R.acts["hq-del"];
R.acts["hq-del"] = (el) => {
  const rec = el.dataset.kind === "event" && byId(H.state(), "event", el.dataset.id);
  if (!rec?.gcal) return baseDel(el);
  H.openPanel({ kind: "gcdel", id: rec.id, notify: true });
  return false;
};
R.panels.gcdel = (ctx, p) => {
  const ev = byId(ctx.state, "event", p.id);
  if (!ev) return "";
  const g = guests(ev);
  const mine = !ev.organizer || (ev.attendees || []).some((a) => a.self && a.email === ev.organizer) || !g.length;
  return `<div class="qk gcp">
    <header><div><div class="eyebrow">Google Calendar</div><h2>Delete “${esc(ev.title)}”?</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p>It's removed from ${esc(ev.feed || "Google Calendar")}${ev.recur ? ", every date in the series" : ""}. This can't be undone from Ash HQ.</p>
    ${g.length && mine ? `<label class="hq-check gcp-send"><input type="checkbox" data-gcp-notify${p.notify ? " checked" : ""}> <span><b>Email ${g.length === 1 ? esc(g[0].email) : plural(g.length, "guest")} that it's cancelled</b><em>Google sends it from your account.</em></span></label>` : ""}
    ${g.length && !mine ? `<p class="hint small">Someone else organised this, so deleting only takes it off your calendar. To tell them you can't come, decline instead.</p>` : ""}
    <div class="formfoot"><button type="button" class="btn ghost" data-close>Keep it</button><button type="button" class="btn danger" data-act="gcdel-go">Delete</button></div>
  </div>`;
};
R.acts["gcdel-go"] = (el) => {
  const p = H.panel(); const ev = p && byId(H.state(), "event", p.id);
  if (!ev) return false;
  el.disabled = true;
  const g = guests(ev);
  googleDelete(ev, !!(g.length && p.notify)).then((ok) => { if (ok) H.closePanel(); else el.disabled = false; });
  return false;
};

/* ── a Google event's details: guests, video, answering, preparation ── */

const baseOpen = R.acts["ev-open"];
R.acts["ev-open"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (ev?.gcal) { H.openPanel({ kind: "gcinfo", id: ev.id, date: el.dataset.date || ev.start }); if (gc == null) loadGcals().then(() => H.refreshPanel()); return false; }
  return baseOpen(el);
};
const RSVP = { accepted: ["Going", "check"], tentative: ["Maybe", "help"], declined: ["Not going", "x"], needsAction: ["Not answered", "clock"] };
R.panels.gcinfo = (ctx, p) => {
  const ev = byId(ctx.state, "event", p.id);
  if (!ev) return "";
  const date = p.date || ev.start;
  const occ = eventsBetween([ev], date, date).find((o) => o.date === date);
  const pd = parseKey(date);
  const when = occ && !occ.allDay ? `${timeText(fromMin(occ.start))}–${timeText(fromMin(Math.min(1439, occ.finish)))}` : "All day";
  const where = calOf(ev);
  const writable = where?.writable;
  const me = (ev.attendees || []).find((a) => a.self);
  const organizer = ev.organizer && !(me && me.email === ev.organizer) ? ev.organizer : null;
  const g = guests(ev);
  const prep = list(ctx.state, "event").find((x) => x.prepFor === ev.id);
  const canPrep = isMeeting(ev) && !prep && occ && !occ.allDay && date >= ctx.today;
  const series = ev.of ? byId(ctx.state, "event", ev.of) : null;
  const acts = gc == null ? `<p class="hint small">Checking whether this calendar can be changed here…</p>`
    : !writable ? `<p class="hint small">${icon("lock")} This connection can read “${esc(ev.feed || "this calendar")}” but not change it. Allow “Change your calendar events” in <a href="#/connections">Connections</a> to edit it here.</p>`
    : ev.recur ? `<div class="ev-choice"><button type="button" class="btn" data-act="gc-occ-edit" data-id="${esc(ev.id)}" data-date="${date}">${icon("edit")}<span>Change ${esc(shortDate(date))} only</span></button><button type="button" class="btn" data-act="gc-skip" data-id="${esc(ev.id)}" data-date="${date}">Skip ${esc(shortDate(date))}</button><button type="button" class="btn ghost" data-act="hq-edit" data-kind="event" data-id="${esc(ev.id)}">${icon("repeat")}<span>Edit the series</span></button><button type="button" class="btn ghost danger" data-act="hq-del" data-kind="event" data-id="${esc(ev.id)}">Delete the series</button></div>`
    : `<div class="formfoot"><button type="button" class="btn ghost danger" data-act="hq-del" data-kind="event" data-id="${esc(ev.id)}">Delete</button><button type="button" class="btn" data-act="hq-edit" data-kind="event" data-id="${esc(ev.id)}">${icon("edit")}<span>Edit</span></button></div>`;
  return `<div class="qk evinfo gci">
    <header><div><div class="eyebrow">${esc(WD_LONG[pd.getDay()])}, ${esc(MO_LONG[pd.getMonth()])} ${pd.getDate()}</div><h2>${esc(ev.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <dl class="ev-dl"><dt>When</dt><dd>${esc(when)}${ev.status === "tentative" ? " · tentative" : ""}</dd>
      ${ev.location ? `<dt>Where</dt><dd>${esc(ev.location)}</dd>` : ""}
      <dt>Calendar</dt><dd>Google · ${esc(ev.feed || "Calendar")}${where ? ` <span class="hint small">${esc(where.acct.account)}${where.acct.synthetic ? " · stand-in" : ""}</span>` : ""}</dd>
      ${series ? `<dt>Series</dt><dd>Changed on its own from “${esc(series.title)}”</dd>` : ""}
      ${organizer ? `<dt>Organiser</dt><dd>${esc(organizer)}</dd>` : ""}
      ${g.length ? `<dt>Guests</dt><dd><ul class="gci-who">${g.map((a) => `<li class="st-${esc(a.status || "needsAction")}">${icon(RSVP[a.status || "needsAction"][1])}<span>${esc(a.name || a.email)}</span><em>${esc(RSVP[a.status || "needsAction"][0])}${a.optional ? " · optional" : ""}</em></li>`).join("")}</ul></dd>` : ""}
      ${ev.video ? `<dt>Video</dt><dd><a href="${esc(ev.video)}" target="_blank" rel="noopener noreferrer">${icon("link")} Join the call</a></dd>` : ""}
      ${prep ? `<dt>Preparation</dt><dd>${esc(timeText(prep.startTime))}–${esc(timeText(prep.endTime))} on ${esc(shortDate(prep.start))}</dd>` : ""}
      ${ev.notes ? `<dt>Notes</dt><dd class="ev-notes">${esc(ev.notes)}</dd>` : ""}</dl>
    ${me && organizer && writable ? `<div class="gci-rsvp"><span class="hs-l">Your answer</span><div class="tabs hq-seg">${["accepted", "tentative", "declined"].map((r) => `<button type="button" class="tab${me.status === r ? " on" : ""}" data-act="gc-rsvp" data-id="${esc(ev.id)}" data-v="${r}">${RSVP[r][0]}</button>`).join("")}</div><em class="hint small">The organiser is told, as Google normally does.</em></div>` : ""}
    ${acts}
    <div class="gci-more">${canPrep ? `<button type="button" class="btn sm" data-act="gc-prep" data-id="${esc(ev.id)}" data-date="${date}">${icon("timer")}<span>Add preparation time</span></button>` : ""}${ev.link ? `<a class="btn sm ghost" href="${esc(ev.link)}" target="_blank" rel="noopener noreferrer">${icon("link")}<span>Open in Google Calendar</span></a>` : ""}</div>
  </div>`;
};
R.acts["gc-rsvp"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  if (offline()) { H.toast("Answering needs a connection."); return false; }
  el.closest(".tabs")?.querySelectorAll("button").forEach((b) => { b.disabled = true; });
  H.api.gcalRsvp(ev.id, el.dataset.v).then((r) => { applyItem(r.item); H.refreshPanel(); H.toast(`Answered: ${RSVP[el.dataset.v][0].toLowerCase()}`); }).catch((e) => { H.toast(failText(e)); H.refreshPanel(); });
  return false;
};
R.acts["gc-occ-edit"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev?.recur) return false;
  const k = el.dataset.date;
  const occ = eventsBetween([ev], k, k).find((o) => o.date === k);
  const { single } = detachOccurrence(ev, k, occ && !occ.allDay ? { startTime: fromMin(occ.start), endTime: fromMin(Math.min(1439, occ.finish)) } : {});
  // keeps the series' id so the form shows its guests; _gocc sends the save to that one date
  H.openPanel({ kind: "record", rk: "event", draft: { ...single, id: ev.id, recur: undefined, of: undefined, ofDate: undefined, _gocc: { id: ev.id, date: k } } });
  return false;
};
/** Skip one date: that occurrence is cancelled at Google (the series itself isn't rewritten). */
R.acts["gc-skip"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev?.recur) return false;
  if (offline()) { H.toast("Changes to a Google calendar need a connection. Nothing was changed."); return false; }
  el.disabled = true;
  H.api.gcalOccurrence({ id: ev.id, date: el.dataset.date, action: "skip" })
    .then((r) => { if (r.item) applyItem(r.item); H.closePanel(); H.toast(`“${ev.title}” skipped on ${shortDate(el.dataset.date)} in Google Calendar`); })
    .catch((e) => { el.disabled = false; H.toast(failText(e)); });
  return false;
};
/** Preparation before a meeting: the nearest free 30 (or 15) minutes in the three hours before it. Kept in Ash HQ only. */
R.acts["gc-prep"] = (el) => {
  const st = H.state();
  const ev = byId(st, "event", el.dataset.id);
  if (!ev) return false;
  const k = el.dataset.date;
  const occ = eventsBetween([ev], k, k).find((o) => o.date === k);
  if (!occ || occ.allDay) return false;
  const segs = dayAvailability(list(st, "event"), k, { s: Math.max(0, occ.start - 180), f: occ.start }, { hqTime: hqOf(st).time, heldKinds: ["protected"] });
  let pick = null;
  for (const len of [30, 15]) {
    for (const sg of [...segs].reverse()) if (sg.state === "free" && sg.f - sg.s >= len) { pick = { s: sg.f - len, f: sg.f }; break; }
    if (pick) break;
  }
  if (!pick) { H.toast("There's no free 15 minutes in the three hours before it. Nothing was added."); return false; }
  H.closePanel();
  H.runAct("hq-new", { kind: "event", preset: JSON.stringify({ title: `Prepare: ${ev.title}`.slice(0, 300), start: k, startTime: fromMin(pick.s), endTime: fromMin(pick.f), category: "Planning", prepFor: ev.id, _cal: "", notes: `Preparation for “${ev.title}” at ${timeText(fromMin(occ.start))}.` }) });
  return false;
};

/* ── Find a time ── */

const FT_DEF = { len: 60, span: 7, weekends: false, focus: false, buffer: 10, guests: "" };
R.acts["ft-open"] = () => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("ash-findtime") || "{}"); } catch { /* none */ }
  H.openPanel({ kind: "findtime", ...FT_DEF, ...saved, guests: "", people: [], from: H.ctx().today });
  if (gc == null) loadGcals().then(() => H.refreshPanel());
  return false;
};
R.forms.findtime = (f) => {
  const p = H.panel(); if (!p) return;
  const v = (n) => f.elements[n];
  Object.assign(p, { len: Number(v("len").value) || 60, span: Number(v("span").value) || 7, buffer: Number(v("buffer").value) || 0, weekends: v("weekends").checked, focus: v("focus").checked });
  try { localStorage.setItem("ash-findtime", JSON.stringify({ len: p.len, span: p.span, buffer: p.buffer, weekends: p.weekends, focus: p.focus })); } catch { /* private mode */ }
  const g = addrs(v("guests").value).map((a) => a.email);
  if (g.join(",") !== (p.guests || "")) {
    p.guests = g.join(",");
    p.people = g.map((email) => ({ email, known: false, why: "Checking…" }));
    H.refreshPanel();
    if (g.length) {
      const a = parseKey(p.from), b = parseKey(addDays(p.from, p.span + 1));
      H.api.gcalFreeBusy(g, a.toISOString(), b.toISOString()).then((r) => {
        if (H.panel() !== p) return;
        p.people = (r.people || []).map((x) => ({ ...x, busy: x.known ? busyByDay(x.busy) : {} }));
        H.refreshPanel();
      }).catch((e) => { p.people = g.map((email) => ({ email, known: false, why: `Couldn't check: ${e.message}` })); H.refreshPanel(); });
    } else p.people = [];
  }
  H.refreshPanel();
};
document.addEventListener("change", (e) => { const f = e.target.closest?.('form[data-form="findtime"]'); if (f && e.target.name !== "guests") f.requestSubmit(); });

R.panels.findtime = (ctx, p) => {
  const st = ctx.state, hq = hqOf(st);
  const events = list(st, "event");
  const away = travelDays(list(st, "trip"));
  const plans = Object.fromEntries(list(st, "plan").filter((x) => x.scope === "day").map((x) => [String(x.date).slice(0, 10), x]));
  const ws = toMin(hq.time.workStart), we = toMin(hq.time.workEnd);
  const days = Array.from({ length: p.span }, (_, i) => addDays(p.from, i));
  const nowMin = dayMinutes(); // with today = the day you're living, so after midnight its slots are past
  const win = (k) => (!p.weekends && !hq.time.workDays.includes(weekdayOf(k)) ? null : { s: ws, f: we });
  const avail = (k) => dayAvailability(events, k, { s: ws, f: we }, { hqTime: hq.time, plan: plans[k], away: away.has(k), buffer: p.buffer });
  const slots = findSlots({ days, duration: p.len, win, avail, people: p.people || [], allowFocus: p.focus, today: ctx.today, nowMin, perDay: 3, limit: 15 });
  const byDay = new Map();
  for (const s of slots) byDay.set(s.date, [...(byDay.get(s.date) || []), s]);
  const known = (p.people || []).filter((x) => x.known), unknown = (p.people || []).filter((x) => !x.known);
  // what the answer is based on
  const gAccts = (gc || []).filter((a) => a.status?.allowed !== false);
  const feeds = (calFeeds() || []).filter((f) => f.enabled);
  const src = [
    `<li><b>Events in Ash HQ</b> <em>known</em></li>`,
    ...gAccts.flatMap((a) => a.calendars.filter((c) => c.on).map((c) => `<li><b>Google · ${esc(c.name)}</b> <em>${a.status?.lastOk ? `known as of ${esc(ago(a.status.lastOk))}` : "not synced yet: unknown"}${a.synthetic ? " · stand-in" : ""}</em></li>`)),
    ...feeds.map((f) => `<li><b>${esc(f.name)}</b> <em>${f.lastOk ? `known as of ${esc(ago(f.lastOk))}` : "not read yet: unknown"}</em></li>`),
    `<li><b>Your week template</b> <em>inferred: protected${p.focus ? "" : " and focus"} blocks are held${p.buffer ? `, ${p.buffer} min kept clear around events` : ""}</em></li>`,
    ...known.map((x) => `<li><b>${esc(x.email)}</b> <em>known: their free/busy is shared with you</em></li>`),
    ...unknown.map((x) => `<li class="unk"><b>${esc(x.email)}</b> <em>unknown: ${esc(x.why || "not shared")}</em></li>`),
  ];
  const strip = (k) => {
    const w = win(k);
    if (!w) return `<div class="ft-strip off"><span>Not a working day</span></div>`;
    const segs = avail(k), span = w.f - w.s;
    const gb = known.flatMap((x) => (x.busy[k] || []).map((b) => ({ s: Math.max(w.s, b.s), f: Math.min(w.f, b.f) }))).filter((b) => b.f > b.s);
    return `<div class="ft-strip" role="img" aria-label="${esc(segs.filter((s) => s.state !== "free").map((s) => `${s.state} ${fromMin(s.s)}–${fromMin(s.f)}: ${s.why}`).join("; ") || "free all day")}">${segs.filter((s) => s.state !== "free").map((s) => `<i class="ft-${s.state}" style="left:${((s.s - w.s) / span) * 100}%;width:${((s.f - s.s) / span) * 100}%" title="${esc(`${timeText(fromMin(s.s))}–${timeText(fromMin(s.f))} · ${s.why}`)}"></i>`).join("")}${gb.map((b) => `<i class="ft-guest" style="left:${((b.s - w.s) / span) * 100}%;width:${((b.f - b.s) / span) * 100}%" title="A guest is busy"></i>`).join("")}</div>`;
  };
  const hoursLbl = `${timeText(hq.time.workStart)}–${timeText(hq.time.workEnd)}`;
  return `<div class="qk ftp">
    <header><div><div class="eyebrow">Your working hours, ${esc(hoursLbl)}</div><h2>Find a time</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <form class="ft-form" data-form="findtime">
      <label class="field"><span>How long</span><span class="inp"><select name="len">${[[15, "15 min"], [30, "30 min"], [45, "45 min"], [60, "1 hour"], [90, "1½ hours"], [120, "2 hours"]].map(([v, l]) => `<option value="${v}"${p.len === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      <label class="field"><span>Within</span><span class="inp"><select name="span">${[[3, "3 days"], [7, "a week"], [14, "two weeks"]].map(([v, l]) => `<option value="${v}"${p.span === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      <label class="field"><span>Keep clear around events</span><span class="inp"><select name="buffer">${[[0, "Nothing"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"]].map(([v, l]) => `<option value="${v}"${p.buffer === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      <label class="field wide"><span>Guests (optional)</span><span class="ft-g"><span class="inp"><input name="guests" inputmode="email" value="${esc((p.guests || "").split(",").filter(Boolean).join(", "))}" placeholder="name@example.com, …" autocomplete="off"></span><button type="submit" class="btn">Check</button></span></label>
      <div class="ft-chks"><label class="chk sm"><input type="checkbox" name="weekends"${p.weekends ? " checked" : ""}><i></i>Include days off</label>
      <label class="chk sm"><input type="checkbox" name="focus"${p.focus ? " checked" : ""}><i></i>Allow focus blocks</label></div>
    </form>
    <div class="ft-days">${days.filter((k) => win(k) || byDay.has(k)).map((k) => { const d = parseKey(k); const ss = byDay.get(k) || []; return `<section class="ft-day">
      <h3>${esc(WD[d.getDay()])} <b>${d.getDate()}</b> <em>${esc(MO[d.getMonth()])}</em></h3>
      ${strip(k)}
      <div class="ft-slots">${ss.length ? ss.map((s) => `<button type="button" class="ft-slot ${s.quality}${s.focus ? " focus" : ""}" data-act="ft-pick" data-date="${s.date}" data-s="${s.s}" data-f="${s.f}"${s.note ? ` title="${esc(s.note)}"` : ""}><b>${esc(timeText(fromMin(s.s)))}</b><span>–${esc(timeText(fromMin(s.f)))}</span>${s.quality === "unconfirmed" ? `<em>${icon("help")}</em>` : ""}</button>`).join("") : `<span class="hint small">${win(k) ? "No room" : ""}</span>`}</div>
    </section>`; }).join("") || `<p class="hint">No working days in that range. Tick “Include days off” to look at them too.</p>`}</div>
    ${unknown.length && slots.length ? `<p class="hint small">${icon("help")} Times marked with a question mark fit your calendar and the guests whose calendars you can see; ${unknown.length === 1 ? esc(unknown[0].email) + "'s" : "some guests'"} availability is unknown.</p>` : ""}
    <details class="ft-src"><summary>What this is based on</summary><ul>${src.join("")}</ul><p class="hint small">Known: on a calendar Ash HQ can see. Inferred: from your own settings. Unknown is never treated as free. Busy times shown for guests are only what their calendar shares with you, never details.</p></details>
    <div class="ft-key"><span><i class="ft-busy"></i>Busy</span><span><i class="ft-held"></i>Held (your template, buffers, travel)</span>${known.length ? `<span><i class="ft-guest"></i>Guest busy</span>` : ""}</div>
  </div>`;
};
const ago = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
R.acts["ft-pick"] = (el) => {
  const p = H.panel(); if (!p) return false;
  const g = (p.guests || "").split(",").filter(Boolean);
  const cals = writableCals();
  const preset = { start: el.dataset.date, startTime: fromMin(Number(el.dataset.s)), endTime: fromMin(Number(el.dataset.f)) };
  if (g.length) { preset._att = g.join(", "); if (cals.length) preset._cal = cals.some((c) => c.key === lastCal()) ? lastCal() : cals[0].key; }
  H.runAct("hq-new", { kind: "event", preset: JSON.stringify(preset) });
  return false;
};

/* ── from an email to the calendar, once ── */

/** The event already made from this email conversation, if any. */
export const eventFromMail = (st, tid) => list(st, "event").find((e) => e.fromMail === tid) || null;
export function mailToEvent(t) {
  const d = t.deadlines?.find((x) => x.date);
  const cals = writableCals();
  const title = String(t.subject || "").replace(/^(re|fwd?|fw):\s*/i, "").slice(0, 300) || "From an email";
  const preset = { title, start: d?.date || H.ctx().today, startTime: "09:00", endTime: "10:00", fromMail: t.id, notes: `From an email: “${t.subject}” (${t.from?.name || t.from?.email || "unknown sender"}).` };
  if (cals.length && cals.some((c) => c.key === lastCal())) preset._cal = lastCal();
  H.runAct("hq-new", { kind: "event", preset: JSON.stringify(preset) });
  if (gc == null) loadGcals().then(() => H.refreshPanel());
}
