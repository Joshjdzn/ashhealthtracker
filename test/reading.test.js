// Reading: minutes are all that count, every format the same; sessions add up;
// a gentle streak; stats by format; the library; an optional evening reminder.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_GOALS } from "../js/metrics.js";
import { readingOf, cleanReading, cleanReadingDay, cleanBook, readingDay, readingStats, readingStreak, bookMinutes, minText, timerMs, timerMinutes, timerText } from "../js/reading.js";
import { resolveDay, cleanManual } from "../js/sources.js";
import { RULES } from "../server/notify-rules.mjs";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const g = { ...DEFAULT_GOALS };
const s = (...list) => ({ reading: Object.fromEntries(list.map(([min, format, book], i) => [`r${i}`, { min, format, ...(book ? { book } : {}) }])) });

test("15 minutes a day by default; every format counts the same; sessions add up", () => {
  assert.equal(readingOf(g).target, 15);
  const d = readingDay(s([5, "audio"], [7, "manga"], [4, "book"]), g, "2026-12-27");
  assert.deepEqual([d.min, d.met, d.left], [16, true, 0]);
  assert.equal(readingDay(s([10, "comic"]), { ...g, reading: { target: 30, reminder: { on: false, time: "21:00" } } }, "2026-12-27").left, 20);
});

test("stats: totals, days at target, minutes by format", () => {
  const days = { "2026-12-21": s([20, "book"]), "2026-12-22": s([10, "audio"]), "2026-12-24": s([30, "ebook"], [15, "manga"]), "2026-12-27": s([5, "book"]) };
  const r = readingStats(days, g, "2026-12-21", "2026-12-27", "2026-12-27");
  assert.equal(r.total, 80);
  assert.equal(r.readDays, 4);
  assert.deepEqual([r.met, r.counted], [2, 6]); // the 21st…26th (today isn't met yet)
  assert.deepEqual(r.byFormat, { book: 25, ebook: 30, manga: 15, comic: 0, audio: 10 });
});

test("the streak: days at target; a day or two off pauses it, a third ends it; today never breaks it", () => {
  const days = { "2026-12-20": s([15, "book"]), "2026-12-21": s([20, "book"]), "2026-12-23": s([16, "audio"]), "2026-12-24": s([5, "book"]), "2026-12-25": s([15, "book"]) };
  assert.deepEqual(readingStreak(days, g, "2026-12-26"), { current: 4, best: 4 }); // 22nd off, 24th short: paused, not broken
  const later = readingStreak(days, g, "2026-12-29"); // 26th, 27th, 28th off
  assert.equal(later.current, 0);
  assert.equal(later.best, 4);
});

test("cleaning: settings, sessions, books; sessions reach the page", () => {
  assert.deepEqual(cleanReading({ target: "45", reminder: { on: true, time: "21:30" } }), { target: 45, reminder: { on: true, time: "21:30" } });
  assert.deepEqual(cleanReading({ target: 0 }), { target: 15, reminder: { on: false, time: "21:00" } });
  assert.deepEqual(cleanReadingDay({ a: { min: "12.4", format: "manga", book: "bk_1", t: "21:05" }, b: { min: 0 }, c: { min: 5, format: "scroll" } }), { a: { min: 12, format: "manga", book: "bk_1", t: "21:05" }, c: { min: 5, format: "book" } });
  const b = cleanBook({ title: " Dune ", author: "Frank Herbert", format: "ebook", status: "reading", position: "p. 212", rating: 4.3, quotes: ["Fear is the mind-killer.", ""], cover: "ph_abcdefgh" });
  assert.deepEqual([b.title, b.rating, b.quotes, b.cover], ["Dune", 4.5, ["Fear is the mind-killer."], "ph_abcdefgh"]);
  assert.equal(cleanBook({ title: "" }), null);
  assert.equal(cleanBook({ title: "X", cover: "https://evil.example/x.jpg" }).cover, undefined);
  const day = resolveDay({ manual: cleanManual(s([20, "audio", "bk_1"])), apple: {} }, "2026-12-27");
  assert.equal(bookMinutes({ k: day }, "bk_1"), 20);
  assert.equal(minText(85), "1h 25m");
});

test("the timer: pause and resume add up; stopping logs whole minutes", () => {
  const t = { startedAt: 1000, acc: 120000, running: true };
  assert.equal(timerMs(t, 61000), 180000);
  assert.equal(timerMs({ ...t, running: false }, 999999), 120000);
  assert.equal(timerMinutes(150000), 3);
  assert.equal(timerMinutes(10000), 1);
  assert.equal(timerText(3725000), "1:02:05");
});

test("the evening reminder: only when on, only if today's reading isn't done", () => {
  const rule = RULES.find((r) => r.id === "reminder.reading");
  const run = (gg, day, min) => { const out = { emit: [], cancel: [] }; rule.run({ days: { "2026-12-27": day }, today: "2026-12-27", min, g: gg }, { emit: (x) => out.emit.push(x), cancel: (k) => out.cancel.push(k) }); return out; };
  const on = { ...g, reading: { target: 15, reminder: { on: true, time: "21:00" } } };
  assert.equal(run(g, {}, 21 * 60 + 5).emit.length, 0);
  assert.equal(run(on, {}, 20 * 60).emit.length, 0);
  const r = run(on, s([5, "book"]), 21 * 60 + 5);
  assert.match(r.emit[0].body, /5m read so far — 10m to your 15m/);
  assert.equal(run(on, s([15, "audio"]), 21 * 60 + 5).emit.length, 0);
});

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, store, server, base;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-read-"));
  store = await openStore({ file: join(dir, "db.json") });
  server = await createApp({ store, root, password: "", secret: "s".repeat(32), ingestToken: "", requireAuth: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await store.close(); await rm(dir, { recursive: true, force: true }); });
const call = async (m, p, b) => (await fetch(`${base}${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) })).json();

test("sessions merge, survive the day dialog; books save; covers use the private photo store", async () => {
  const K = "2026-12-27";
  await Promise.all([call("PATCH", `/api/days/${K}`, { reading: { a: { min: 10, format: "book" } } }), call("PATCH", `/api/days/${K}`, { reading: { b: { min: 8, format: "audio" } } })]);
  await call("PUT", `/api/days/${K}`, { weight: 170 });
  assert.deepEqual(Object.keys((await call("GET", "/api/state")).days[K].manual.reading).sort(), ["a", "b"]);
  const put = await call("PUT", "/api/items/book/bk_dune", { title: "Dune", author: "Frank Herbert", status: "reading", format: "ebook" });
  assert.equal(put.item?.title ?? put.title ?? "Dune", "Dune");
  assert.ok((await call("GET", "/api/state")).library.books.some((b) => b.id === "bk_dune"));
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x03, 0x00, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]).toString("base64");
  const ph = await call("POST", "/api/photos", { date: K, pose: "cover", data: jpeg });
  assert.equal(ph.photo.pose, "cover");
  const goals = (await call("PUT", "/api/goals", { ...DEFAULT_GOALS, reading: { target: 30, reminder: { on: true, time: "21:30" } } })).goals;
  assert.equal(goals.reading.target, 30);
  const { reading, ...older } = DEFAULT_GOALS;
  assert.equal((await call("PUT", "/api/goals", older)).goals.reading.target, 30);
});
