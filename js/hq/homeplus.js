/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: home and vehicles (pure, tested in test/s10home.test.js).
   Rooms are your Lifestyle areas (Settings): each gathers the things, tasks
   and supplies already recorded there, so nothing is entered twice.
   Vehicles are assets of category "vehicle": distance per month from the
   readings you logged (an estimate), what's due by date or by distance,
   fuel spend and economy from your fill-ups, registration and insurance.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, daysBetween } from "./recur.js";
import { choresToday, maintenanceDue, shoppingList } from "./lifestyle.js";
import { toMinor, fromMinor } from "./money.js";

/** Room by room: { name, assets, chores (due today or overdue), maintenance (due within 30 days), supplies (to buy), warranties (ending within 60 days) }. Unassigned things gather under "Elsewhere". */
export function roomsView(areas = [], { assets = [], chores = [], supplies = [], today } = {}) {
  const names = [...areas];
  const all = [...assets, ...chores, ...supplies];
  if (all.some((x) => !x.archived && (!x.area || !names.includes(x.area)))) names.push("");
  const due = new Set(choresToday(chores, today).filter((x) => x.s.state === "overdue" || x.s.state === "due").map((x) => x.c.id));
  const maint = maintenanceDue(assets, today).filter((m) => daysBetween(today, m.next) <= 30);
  const buy = shoppingList(supplies, today);
  const inRoom = (x, n) => (n ? x.area === n : !x.area || !areas.includes(x.area));
  return names.map((n) => ({
    name: n || "Elsewhere",
    key: n,
    assets: assets.filter((a) => !a.archived && a.category !== "vehicle" && inRoom(a, n)),
    chores: chores.filter((c) => !c.archived && inRoom(c, n) && due.has(c.id)),
    maintenance: maint.filter((m) => inRoom(m.a, n) && m.a.category !== "vehicle"),
    supplies: buy.filter((b) => inRoom(b.s || b, n)),
    warranties: assets.filter((a) => !a.archived && inRoom(a, n) && a.warrantyUntil && a.warrantyUntil >= today && daysBetween(today, a.warrantyUntil) <= 60),
  })).filter((r) => r.key || r.assets.length || r.chores.length || r.supplies.length);
}

/** The latest reading you logged (odometer entries, service and fill-ups that carry one). */
export function lastReading(v) {
  const pts = [...(v.odometer || []).map((o) => ({ date: o.date, reading: o.reading })), ...(v.service || []).filter((s) => s.odometer).map((s) => ({ date: s.date, reading: s.odometer })), ...(v.fuel || []).filter((f) => f.odometer).map((f) => ({ date: f.date, reading: f.odometer }))]
    .sort((a, b) => a.date.localeCompare(b.date) || a.reading - b.reading);
  return { latest: pts.at(-1) || null, points: pts };
}
/** Average distance a day from the first and last readings at least 30 days apart; null if there isn't enough. */
export function distPerDay(v) {
  const { points } = lastReading(v);
  if (points.length < 2) return null;
  const a = points[0], b = points.at(-1), days = daysBetween(a.date, b.date);
  if (days < 30 || b.reading <= a.reading) return null;
  return (b.reading - a.reading) / days;
}
/**
 * What's coming up for a vehicle: maintenance by date (everyDays) or by distance (everyDist from lastOdo, with the
 * date estimated from your average when there is one), registration and insurance dates. Soonest first.
 */
export function vehicleDue(v, today) {
  const out = [], rate = distPerDay(v), { latest } = lastReading(v), unit = v.distUnit || "mi";
  for (const t of v.tasks || []) {
    if (t.everyDays) { const next = t.last ? addDays(t.last, t.everyDays) : today; out.push({ what: t.title, date: next, basis: "date", late: next < today }); }
    if (t.everyDist && t.lastOdo != null) {
      const at = t.lastOdo + t.everyDist, left = latest ? at - latest.reading : null;
      const date = rate && left != null ? addDays(latest.date, Math.max(0, Math.round(left / rate))) : null;
      out.push({ what: t.title, at, left, unit, date, basis: "distance", estimate: !!date, late: left != null && left <= 0 });
    }
  }
  if (v.regDue) out.push({ what: "Registration", date: v.regDue, basis: "date", late: v.regDue < today });
  if (v.insDue) out.push({ what: `Insurance${v.insurer ? ` (${v.insurer})` : ""}`, date: v.insDue, basis: "date", late: v.insDue < today });
  return out.sort((a, b) => Number(b.late) - Number(a.late) || String(a.date || "9999").localeCompare(String(b.date || "9999")));
}
/** Fuel from your fill-ups: spend in a period (minor units inside), and economy between fill-ups that carry readings. */
export function fuelStats(v, from, to, cur = "USD") {
  const fills = (v.fuel || []).filter((f) => f.date >= from && f.date <= to);
  const spend = fills.reduce((a, f) => a + (toMinor(f.cost || 0, cur) || 0), 0);
  const withOdo = (v.fuel || []).filter((f) => f.odometer && f.volume).sort((a, b) => a.odometer - b.odometer);
  let dist = 0, vol = 0;
  for (let i = 1; i < withOdo.length; i++) { dist += withOdo[i].odometer - withOdo[i - 1].odometer; vol += withOdo[i].volume; }
  return { fills: fills.length, spend: fromMinor(spend, cur), economy: vol > 0 && dist > 0 ? Math.round((dist / vol) * 10) / 10 : null, unit: `${v.distUnit || "mi"}/${v.volUnit || "gal"}` };
}
