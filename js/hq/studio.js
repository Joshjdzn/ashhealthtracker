/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: personal projects, collections and digital life (pure, tested in
   test/s10studio.test.js).
   - Projects: progress from milestones and checklist (what's recorded),
     spend against budget from the costs you logged, blocked-by from
     dependencies, a board by status and a timeline.
   - Collections: counts, what you paid (per currency, never mixed) and the
     estimated value (labelled, with its source and date; stale when old).
   - Digital life: a security checklist from what you recorded (2FA, recovery,
     backups, renewals, domains), and `looksSecret`, which refuses text that
     looks like a password, recovery code or seed phrase.
   ────────────────────────────────────────────────────────────────────────── */
import { toMinor, fromMinor } from "./money.js";
import { addDays, daysBetween } from "./recur.js";

/* ── projects ── */
export const PROJECT_STATUS = ["idea", "planned", "active", "paused", "done", "dropped"];
/** → { frac, basis: "milestones"|"checklist"|"done"|null, done, total, spent, over, blockedBy: [titles] } */
export function projectView(p, all = [], cur = "USD") {
  const ms = p.milestones || [], ck = p.checklist || [];
  const items = ms.length ? ms : ck;
  const done = items.filter((x) => x.done).length;
  const c = p.currency || cur;
  const spent = fromMinor((p.costs || []).reduce((a, x) => a + (toMinor(x.amount, c) || 0), 0), c);
  const blockedBy = (p.dependsOn || []).map((id) => all.find((x) => x.id === id)).filter((x) => x && x.status !== "done" && x.status !== "dropped").map((x) => x.title);
  return {
    frac: p.status === "done" ? 1 : items.length ? done / items.length : null,
    basis: p.status === "done" ? "done" : ms.length ? "milestones" : ck.length ? "checklist" : null,
    done, total: items.length, spent, currency: c, over: p.budget != null && spent > p.budget ? fromMinor(toMinor(spent, c) - toMinor(p.budget, c), c) : 0, blockedBy,
  };
}
/** Columns for a board: { status: [projects] } in PROJECT_STATUS order. */
export function board(projects = []) {
  const out = Object.fromEntries(PROJECT_STATUS.map((s) => [s, []]));
  for (const p of projects) if (!p.archived) (out[p.status || "idea"] ||= []).push(p);
  for (const s of PROJECT_STATUS) out[s].sort((a, b) => String(a.target || "9999").localeCompare(String(b.target || "9999")) || a.title.localeCompare(b.title));
  return out;
}
/** A timeline window and bars: { from, to, bars: [{ p, a, b }] } for projects with dates; undated listed apart. */
export function projectTimeline(projects = [], today) {
  const dated = projects.filter((p) => !p.archived && (p.start || p.target) && p.status !== "dropped");
  const undated = projects.filter((p) => !p.archived && !p.start && !p.target && p.status !== "dropped");
  if (!dated.length) return { from: today, to: addDays(today, 90), bars: [], undated };
  const keys = dated.flatMap((p) => [p.start || p.target, p.target || p.start]).concat(today).sort();
  return { from: keys[0], to: keys.at(-1) === keys[0] ? addDays(keys[0], 30) : keys.at(-1), bars: dated.map((p) => ({ p, a: p.start || p.target, b: p.target || p.start })), undated };
}
/** Milestones due in a month "YYYY-MM": [{ p, m }]. */
export const milestonesIn = (projects = [], month) => projects.flatMap((p) => (p.milestones || []).filter((m) => m.due?.startsWith(month)).map((m) => ({ p, m }))).sort((a, b) => a.m.due.localeCompare(b.m.due));

/* ── collections ── */
/** → { items, owned, wishlist, paid: {CUR: n}, value: {CUR: n}, valued, stale: n, unvalued } (value = estimates you entered). */
export function collectionStats(items = [], today, staleDays = 365) {
  const mine = items.filter((i) => !i.archived);
  const owned = mine.filter((i) => (i.status || "owned") === "owned");
  const paid = {}, value = {};
  for (const i of owned) {
    const c = i.currency || "USD";
    if (i.price != null) paid[c] = (paid[c] || 0) + toMinor(i.price, c);
    if (i.value != null) value[c] = (value[c] || 0) + toMinor(i.value, c);
  }
  const f = (o) => Object.fromEntries(Object.entries(o).map(([c, m]) => [c, fromMinor(m, c)]));
  return { items: mine.length, owned: owned.length, wishlist: mine.filter((i) => i.status === "wishlist").length, paid: f(paid), value: f(value), valued: owned.filter((i) => i.value != null).length, unvalued: owned.filter((i) => i.value == null).length, stale: owned.filter((i) => i.value != null && (!i.valueDate || daysBetween(i.valueDate, today) > staleDays)).length };
}

/* ── digital life ── */
export { looksSecret } from "./secretscan.js";
/** A checklist from what you recorded: [{ id, level: "todo"|"check"|"info", text, rec }] — unknowns are "check", never "fail". */
export function digitalChecklist(items = [], today) {
  const out = [];
  for (const d of items) {
    if (d.archived) continue;
    if (d.kind === "account" || d.kind === "service") {
      if (d.twofa === "none") out.push({ id: `${d.id}:2fa`, level: "todo", text: `${d.name}: two-step sign-in is off`, rec: d });
      else if (!d.twofa || d.twofa === "unknown") out.push({ id: `${d.id}:2fa?`, level: "check", text: `${d.name}: is two-step sign-in on?`, rec: d });
      else if (d.twofa === "sms") out.push({ id: `${d.id}:sms`, level: "info", text: `${d.name}: uses text-message codes (an app or key is stronger, if offered)`, rec: d });
      if (d.recovery === "missing") out.push({ id: `${d.id}:rec`, level: "todo", text: `${d.name}: no recovery option set`, rec: d });
      if (!d.secretIn) out.push({ id: `${d.id}:pm`, level: "check", text: `${d.name}: note where its password lives (a reference, not the password)`, rec: d });
    }
    if (d.backupEvery) {
      const due = d.lastBackup ? addDays(d.lastBackup, d.backupEvery) : null;
      if (!due) out.push({ id: `${d.id}:bk?`, level: "check", text: `${d.name}: no backup recorded yet`, rec: d });
      else if (due < today) out.push({ id: `${d.id}:bk`, level: "todo", text: `${d.name}: backup was due ${due}`, rec: d });
    }
    if (d.renews && daysBetween(today, d.renews) <= 30 && d.renews >= today) out.push({ id: `${d.id}:rn`, level: d.kind === "domain" ? "todo" : "info", text: `${d.name}: renews ${d.renews}${d.kind === "domain" ? " (a lapsed domain can be taken)" : ""}`, rec: d });
    if (d.renews && d.renews < today && d.kind === "domain") out.push({ id: `${d.id}:rnx`, level: "todo", text: `${d.name}: renewal date ${d.renews} has passed`, rec: d });
  }
  const rank = { todo: 0, check: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
