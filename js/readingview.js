/* ──────────────────────────────────────────────────────────────────────────
   Reading on the page: a card on Today (progress, the timer, quick logs) and
   the Reading page — today's sessions, week / month / year with formats,
   your library, and the goal. Minutes are all that count.
   ────────────────────────────────────────────────────────────────────────── */
import {
  FORMATS, STATUSES, TARGETS, readingOf, readingDay, readingStats, readingStreak, bookMinutes, minText, timerMs, timerText,
} from "./reading.js";
import { esc, tip } from "./charts.js";
import { weekStartOf } from "./week.js";
import { addDays } from "./metrics.js";
import { clock12, toMin } from "./checkpoints.js";

export const READ_COLOR = "#F2A79C";
export const READ_BACK = 60;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const parse = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const short = (k) => { const d = parse(k); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const dayName = (k) => { const d = parse(k); return `${WD[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const FMT = Object.fromEntries(FORMATS.map((f) => [f.id, f.label]));
const FMT_COLOR = { book: "#F2A79C", ebook: "#5CC8F0", manga: "#F27DB5", comic: "#F3E96C", audio: "#9D8CF5" };
const booksOf = (ctx) => ctx.state.library?.books || [];
const photoUrl = (id) => `/api/photos/${encodeURIComponent(id)}`;

export const readDayOf = (ctx) => { const k = ctx.ui.readDay; return k && k < ctx.today && k >= addDays(ctx.today, -READ_BACK) ? k : ctx.today; };

/** The timer, as kept in this browser: { startedAt, acc, running, format, book } or null. */
export function loadTimer() {
  try { return JSON.parse(localStorage.getItem("ash-reading-timer") || "null"); } catch { return null; }
}

function timerBlock(ctx, compact) {
  const t = ctx.ui.readTimer;
  const ms = timerMs(t);
  const book = t?.book ? booksOf(ctx).find((b) => b.id === t.book) : null;
  if (!t) {
    return `<div class="rtimer idle"><button type="button" class="btn primary" data-act="read-start">Start reading timer</button>${compact ? "" : `<span class="hint small">Pause and resume as often as you like; stopping logs the minutes.</span>`}</div>`;
  }
  return `<div class="rtimer${t.running ? " running" : " paused"}">
    <b class="rclock" data-reading-clock>${timerText(ms)}</b>
    <span class="rwhat">${esc(book ? book.title : FMT[t.format] || "Reading")}${t.running ? "" : " · paused"}</span>
    ${t.running ? `<button type="button" class="btn" data-act="read-pause">Pause</button>` : `<button type="button" class="btn" data-act="read-resume">Resume</button>`}
    <button type="button" class="btn primary" data-act="read-stop">Stop &amp; log</button>
    <button type="button" class="linkbtn quiet" data-act="read-discard">Discard</button>
  </div>`;
}

function progressHead(d, title, sub, extra = "") {
  const pct = Math.min(1, d.pct);
  return `<div class="cp-head"><h2>${esc(title)}${sub ? ` <span class="sub">${sub}</span>` : ""}</h2><div class="cp-hr">${d.met ? `<span class="cp-pill done">Goal reached</span>` : ""}${extra}</div></div>
    <div class="cp-num"><b>${esc(minText(d.min))}</b><span>of ${esc(minText(d.target))}${d.met ? "" : ` · ${esc(minText(d.left))} to go`}</span></div>
    <div class="cp-bar"><span class="cp-fill" style="width:${(pct * 100).toFixed(1)}%"></span></div>`;
}

/** The card on Today. */
export function readingTodayCard(ctx) {
  const d = readingDay(ctx.days[ctx.today], ctx.g, ctx.today);
  const st = readingStreak(ctx.days, ctx.g, ctx.today);
  const quick = [10, 15, 30].map((m) => `<button type="button" class="hqb" data-act="read-quick" data-v="${m}">+ ${m} min</button>`).join("");
  return `<section class="card cpanel compact rcard" id="reading-today" style="--c:${READ_COLOR}">
    ${progressHead(d, "Reading", st.current ? `${st.current}-day streak` : "any format counts")}
    ${timerBlock(ctx, true)}
    <div class="hq">${quick}</div>
    <div class="cp-foot"><span>${d.met ? "Done for today — anything more is just for you." : ""}</span><a class="linkbtn" href="#/reading">Sessions, library &amp; history</a></div>
  </section>`;
}

/* ── the Reading page ──────────────────────────────────────────────────── */

export function readingDayCard(ctx) {
  const k = readDayOf(ctx);
  const isToday = k === ctx.today;
  const d = readingDay(ctx.days[k], ctx.g, k);
  const books = booksOf(ctx).filter((b) => b.status === "reading" || b.status === "planned" || b.status === "paused");
  const lastFormat = (() => { for (let i = 0; i < 30; i++) { const s = Object.values(ctx.days[addDays(ctx.today, -i)]?.reading || {}).at(-1); if (s) return s.format; } return "book"; })();
  const nav = `<div class="pager">
      <button type="button" class="nav" data-act="read-day" data-v="-1" aria-label="Previous day"${k <= addDays(ctx.today, -READ_BACK) ? " disabled" : ""}>‹</button>
      <button type="button" class="nav" data-act="read-day" data-v="0"${isToday ? " disabled" : ""}>Today</button>
      <button type="button" class="nav" data-act="read-day" data-v="1" aria-label="Next day"${isToday ? " disabled" : ""}>›</button>
    </div>`;
  const list = d.sessions.map((s) => {
    const b = s.book ? booksOf(ctx).find((x) => x.id === s.book) : null;
    return `<li><button type="button" class="hrow rrow" data-act="read-edit" data-v="${esc(s.id)}" data-key="${k}"><span class="ht">${s.t ? esc(clock12(toMin(s.t))) : "—"}</span><b>${esc(minText(s.min))}</b><em><i style="--c:${FMT_COLOR[s.format]}"></i>${esc(b ? b.title : FMT[s.format])}${s.note ? ` · ${esc(s.note)}` : ""}</em></button></li>`;
  }).join("");
  const form = `<form class="rlog" data-form="readlog" data-key="${k}">
      <label class="field"><span>Minutes</span><span class="inp"><input type="number" name="min" min="1" max="1440" step="1" inputmode="numeric" required placeholder="20"></span></label>
      <label class="field"><span>Format</span><span class="inp"><select name="format">${FORMATS.map((f) => `<option value="${f.id}"${f.id === lastFormat ? " selected" : ""}>${esc(f.label)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Title (optional)</span><span class="inp"><select name="book"><option value="">—</option>${books.map((b) => `<option value="${esc(b.id)}">${esc(b.title)}</option>`).join("")}</select></span></label>
      <button type="submit" class="btn">Log</button>
    </form>`;
  return `<section class="card cpanel rday" id="reading-day" style="--c:${READ_COLOR}">
    ${progressHead(d, isToday ? "Today" : dayName(k), "", nav)}
    ${isToday ? timerBlock(ctx, false) : ""}
    ${form}
    ${list ? `<ul class="hlist">${list}</ul>` : `<div class="nodata">No reading logged ${isToday ? "yet today" : "that day"}.</div>`}
  </section>`;
}

export function readingStatsCard(ctx) {
  const { g, today } = ctx;
  const range = ["month", "year"].includes(ctx.ui.readRange) ? ctx.ui.readRange : "week";
  const st = readingStreak(ctx.days, g, today);
  let s, bars, title;
  if (range === "year") {
    const y = today.slice(0, 4);
    s = readingStats(ctx.days, g, `${y}-01-01`, `${y}-12-31`, today);
    const months = Array.from({ length: 12 }, (_, m) => {
      const a = `${y}-${String(m + 1).padStart(2, "0")}-01`;
      const end = `${y}-${String(m + 1).padStart(2, "0")}-${String(new Date(Number(y), m + 1, 0).getDate()).padStart(2, "0")}`;
      return { m, a, s: a > today ? null : readingStats(ctx.days, g, a, end, today) };
    });
    const top = Math.max(1, ...months.map((x) => x.s?.total || 0));
    bars = months.map(({ m, s: ms }) => `<div class="hb${ms?.total ? "" : " future"}" ${ms ? tip(`${MONTHS[m]} ${y}`, `${minText(ms.total)} read`, `${ms.readDays} day${ms.readDays === 1 ? "" : "s"} with reading`) : ""}><span style="height:${ms?.total ? ((ms.total / top) * 100).toFixed(0) : 0}%"></span><em>${MONTHS[m][0]}</em></div>`).join("");
    title = y;
  } else {
    const a = range === "week" ? weekStartOf(today) : `${today.slice(0, 8)}01`;
    const end = range === "week" ? addDays(a, 6) : `${today.slice(0, 8)}${String(new Date(parse(a).getFullYear(), parse(a).getMonth() + 1, 0).getDate()).padStart(2, "0")}`;
    s = readingStats(ctx.days, g, a, end, today);
    const byKey = Object.fromEntries(s.rows.map((r) => [r.key, r]));
    const keys = [];
    for (let k = a; k <= end; k = addDays(k, 1)) keys.push(k);
    bars = keys.map((k) => { const r = byKey[k]; const p = r ? Math.min(1, r.min / r.target) : 0; return `<div class="hb${r?.met ? " met" : ""}${k > today ? " future" : ""}" ${r ? tip(dayName(k), r.min ? `${minText(r.min)} of ${minText(r.target)}` : "No reading") : ""}><span style="height:${(p * 100).toFixed(0)}%"></span><em>${range === "week" ? WD[parse(k).getDay()][0] : parse(k).getDate()}</em></div>`; }).join("");
    title = range === "week" ? `week of ${short(a)}` : `${MONTHS[parse(a).getMonth()]} ${a.slice(0, 4)}`;
  }
  const total = Object.values(s.byFormat).reduce((x, y) => x + y, 0);
  const formats = total ? FORMATS.filter((f) => s.byFormat[f.id]).map((f) => `<div class="rf" ${tip(f.label, minText(s.byFormat[f.id]), `${Math.round((s.byFormat[f.id] / total) * 100)}%`)} style="flex:${s.byFormat[f.id]};--c:${FMT_COLOR[f.id]}"></div>`).join("") : "";
  const legend = total ? FORMATS.filter((f) => s.byFormat[f.id]).map((f) => `<span><i style="--c:${FMT_COLOR[f.id]}"></i>${esc(f.label)} ${esc(minText(s.byFormat[f.id]))}</span>`).join("") : "";
  const cell = (label, v, note) => `<div><span>${label}</span><b>${v}</b>${note ? `<em>${note}</em>` : ""}</div>`;
  return `<section class="card hstats rstats" style="--c:${READ_COLOR}">
    <div class="cardhead"><h2>Reading <span class="sub">${esc(title)}</span></h2>
      <div class="tabs">${[["week", "Week"], ["month", "Month"], ["year", "Year"]].map(([v, l]) => `<button type="button" class="tab${v === range ? " on" : ""}" data-act="read-range" data-v="${v}">${l}</button>`).join("")}</div></div>
    <div class="hstat-cells">
      ${cell("Time read", total ? minText(s.total) : "—", `${s.readDays} day${s.readDays === 1 ? "" : "s"} with reading`)}
      ${cell("On reading days", s.avg == null ? "—" : minText(Math.round(s.avg)), "average")}
      ${cell("Goal reached", s.counted ? `${s.met} of ${s.counted}` : "—", s.rate == null ? "" : `${Math.round(s.rate * 100)}% of days`)}
      ${cell("Streak", `${st.current} day${st.current === 1 ? "" : "s"}`, `best ${st.best}`)}
    </div>
    <div class="hbars${range === "month" ? " month" : ""}">${bars}</div>
    ${formats ? `<div class="sec-l">By format</div><div class="rformats">${formats}</div><div class="legend rlegend">${legend}</div>` : ""}
    <p class="foot-note">Every format counts the same toward the goal. The streak is days at your goal; a day or two without reading pauses it, a third ends it.</p>
  </section>`;
}

export function libraryCard(ctx) {
  const books = booksOf(ctx);
  const groups = STATUSES.map((st) => {
    const list = books.filter((b) => b.status === st.id).sort((a, b) => (b.started || b.createdAt || "").localeCompare(a.started || a.createdAt || ""));
    if (!list.length) return "";
    const cards = list.map((b) => {
      const mins = bookMinutes(ctx.days, b.id);
      const stars = b.rating ? `<span class="rstars" aria-label="${b.rating} of 5">${"★".repeat(Math.floor(b.rating))}${b.rating % 1 ? "½" : ""}</span>` : "";
      return `<button type="button" class="rbook" data-act="book-open" data-v="${esc(b.id)}">
        ${b.cover ? `<img class="rcover" src="${photoUrl(b.cover)}" alt="" loading="lazy">` : `<span class="rcover none" style="--c:${FMT_COLOR[b.format]}">${esc(b.title.slice(0, 1))}</span>`}
        <span class="rb-t"><b>${esc(b.title)}</b>${b.author ? `<span>${esc(b.author)}</span>` : ""}
          <em>${esc([FMT[b.format], b.position, mins ? minText(mins) : ""].filter(Boolean).join(" · "))}</em>${stars}</span>
      </button>`;
    }).join("");
    return `<div class="rgroup"><div class="sec-l">${esc(st.label)} · ${list.length}</div><div class="rbooks">${cards}</div></div>`;
  }).join("");
  return `<section class="card rlib" id="library">
    <div class="cardhead"><h2>Library <span class="sub">${books.length} title${books.length === 1 ? "" : "s"} · linking a session to one is always optional</span></h2>
      <button type="button" class="btn primary" data-act="book-open">Add a title</button></div>
    ${groups || `<div class="nodata">Nothing here yet. Add what you're reading — or don't: quick logging never needs a title.</div>`}
  </section>`;
}

export function readingSettingsCard(ctx) {
  const r = readingOf(ctx.g);
  const custom = !TARGETS.includes(r.target);
  return `<section class="card rsettings" id="read-settings">
    <h2>Daily goal</h2>
    <form data-form="readset">
      <div class="ssel"><span>Minutes a day</span>
        <div class="tabs">${TARGETS.map((m) => `<label class="tab${m === r.target ? " on" : ""}"><input type="radio" name="target" value="${m}" class="sr-only"${m === r.target ? " checked" : ""}>${m}</label>`).join("")}<label class="tab${custom ? " on" : ""}"><input type="radio" name="target" value="custom" class="sr-only"${custom ? " checked" : ""}>Other</label></div>
        <label class="field"><span class="sr-only">Other</span><span class="inp"><input type="number" name="custom" min="1" max="600" step="1" value="${custom ? r.target : ""}" placeholder="min"><em>min</em></span></label>
      </div>
      <label class="chk"><input type="checkbox" name="remind"${r.reminder.on ? " checked" : ""}><i style="--c:${READ_COLOR}"></i>Remind me in the evening if I haven't read yet</label>
      <label class="field rtime"><span>At</span><span class="inp"><input type="time" name="time" value="${esc(r.reminder.time)}"></span></label>
      <div class="actions"><button type="submit" class="btn primary">Save</button><span class="saved" data-saved hidden>Saved</span></div>
    </form>
    <p class="hint small">No pages, no pace — fifteen minutes of a manga counts exactly like fifteen of a novel or an audiobook.</p>
  </section>`;
}

/* ── forms in the panel ────────────────────────────────────────────────── */

export function sessionForm(ctx, draft) {
  const s = draft.id ? ctx.days[draft.key]?.reading?.[draft.id] : null;
  const v = s || draft.prefill || { min: 15, format: "book" };
  const books = booksOf(ctx).filter((b) => b.status !== "dropped" || b.id === v.book);
  return `<form data-form="readsession" data-key="${draft.key}" data-id="${esc(draft.id || "")}">
    <header><div><div class="eyebrow">${esc(dayName(draft.key))}</div><h2>${s ? "Change this session" : "Log this session"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="fields">
      <label class="field"><span>Minutes</span><span class="inp"><input type="number" name="min" min="1" max="1440" step="1" value="${v.min}" required data-focus></span></label>
      <label class="field"><span>Format</span><span class="inp"><select name="format">${FORMATS.map((f) => `<option value="${f.id}"${f.id === v.format ? " selected" : ""}>${esc(f.label)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Title (optional)</span><span class="inp"><select name="book"><option value="">—</option>${books.map((b) => `<option value="${esc(b.id)}"${b.id === v.book ? " selected" : ""}>${esc(b.title)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Time</span><span class="inp"><input type="time" name="t" value="${esc(v.t || "")}"></span></label>
    </div>
    <label class="field wide2"><span>Note (optional)</span><span class="inp"><input name="note" maxlength="300" value="${esc(v.note || "")}" placeholder="Where you got to, a thought…"></span></label>
    <footer>${s ? `<button type="button" class="btn danger ghost" data-act="read-del" data-v="${esc(draft.id)}" data-key="${draft.key}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></footer>
  </form>`;
}

export function bookForm(ctx, draft) {
  const b = draft.id ? booksOf(ctx).find((x) => x.id === draft.id) : null;
  const v = b || { title: "", author: "", format: "book", status: "reading" };
  const mins = b ? bookMinutes(ctx.days, b.id) : 0;
  const ratings = [["", "—"], ...[1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((x) => [x, `${x} ★`])];
  return `<form data-form="book" data-id="${esc(b?.id || "")}">
    <header><div><div class="eyebrow">${b ? `${esc(minText(mins))} read` : "New title"}</div><h2>${esc(b?.title || "Add a title")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="fields">
      <label class="field"><span>Title</span><span class="inp"><input name="title" value="${esc(v.title)}" maxlength="160" required data-focus></span></label>
      <label class="field"><span>Author</span><span class="inp"><input name="author" value="${esc(v.author || "")}" maxlength="120"></span></label>
      <label class="field"><span>Format</span><span class="inp"><select name="format">${FORMATS.map((f) => `<option value="${f.id}"${f.id === v.format ? " selected" : ""}>${esc(f.label)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Status</span><span class="inp"><select name="status">${STATUSES.map((s) => `<option value="${s.id}"${s.id === v.status ? " selected" : ""}>${esc(s.label)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Where you are</span><span class="inp"><input name="position" value="${esc(v.position || "")}" maxlength="80" placeholder="page 212 · chapter 9 · 4:12:30"></span></label>
      <label class="field"><span>Rating</span><span class="inp"><select name="rating">${ratings.map(([x, l]) => `<option value="${x}"${String(x) === String(v.rating ?? "") ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      <label class="field"><span>Started</span><span class="inp"><input type="date" name="started" value="${esc(v.started || "")}" max="${ctx.today}"></span></label>
      <label class="field"><span>Finished</span><span class="inp"><input type="date" name="finished" value="${esc(v.finished || "")}" max="${ctx.today}"></span></label>
    </div>
    <label class="field wide2"><span>Notes and thoughts</span><span class="inp"><textarea name="notes" rows="3" maxlength="4000">${esc(v.notes || "")}</textarea></span></label>
    <label class="field wide2"><span>Favourite quotes <small>one per line</small></span><span class="inp"><textarea name="quotes" rows="3">${esc((v.quotes || []).join("\n"))}</textarea></span></label>
    <div class="rcoverrow">${b?.cover ? `<img class="rcover" src="${photoUrl(b.cover)}" alt="Cover">` : ""}
      <label class="pfile"><input type="file" name="cover" accept="image/*"><span>${b?.cover ? "Replace cover" : "Add a cover (optional)"}</span></label>
      ${b?.cover ? `<label class="chk"><input type="checkbox" name="nocover"><i style="--c:#94949E"></i>Remove cover</label>` : ""}</div>
    <p class="formerr" data-book-err hidden></p>
    <footer>${b ? `<button type="button" class="btn danger ghost" data-act="book-del" data-v="${esc(b.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary" data-book-save>Save</button></footer>
  </form>`;
}

export function readingPage(ctx) {
  return `<div class="grid wide-right">${readingDayCard(ctx)}<div class="sidecol">${readingSettingsCard(ctx)}</div></div>
    ${readingStatsCard(ctx)}
    ${libraryCard(ctx)}`;
}

export function readingPct(ctx) {
  const d = readingDay(ctx.days[ctx.today], ctx.g, ctx.today);
  return d.min ? Math.round(Math.min(1, d.pct) * 100) : null;
}
