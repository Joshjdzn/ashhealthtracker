/* Runs your automation rules (js/hq/rules.js describes them).

   WHEN  a new email thread, transaction, calendar event or task arrives
   IF    the rule's conditions hold
   THEN  its actions run, once per rule and item

   Safeguards:
   - Only items that arrive after the rule was turned on ("since"). Older
     ones only through an explicit backfill after a dry run.
   - Each (rule, item) runs once; the record of it is the run log entry.
   - Writes made here go straight to the store, past the trigger, so a rule
     can never set off another rule (or itself).
   - More than MAX_PER_HOUR runs of one rule in an hour pauses it, with the
     reason shown and a notification.
   - External actions (Gmail) need the rule's own "allow" tick AND the
     account's permission. Without both they're skipped and logged as such.
     Nothing here sends mail, deletes anything or moves money.
   The run log lives in the ext store ("rulelog"): it isn't a backup item. */

import { randomBytes } from "node:crypto";
import { cleanRule, viewOf, ruleMatches, fill, ACTIONS, TRIGGERS, scheduleDue } from "../js/hq/rules.js";
import { cleanRecord } from "../js/hq/records.js";
import { addDays } from "../js/hq/recur.js";
import { ownerDay } from "./notify.mjs";

export const MAX_PER_HOUR = 60;
const GMAIL = { "mail.read": { remove: ["UNREAD"] }, "mail.star": { add: ["STARRED"] }, "mail.archive": { remove: ["INBOX"] } };
const nid = (p) => `${p}_${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;

export function createRules({ store, putItem, mail, gmail, conns, notifier, now = () => Date.now(), log = console, hq = async () => ({}) }) {
  const recent = new Map(); // rule id → [timestamps] (this hour)
  const gmailTouched = new Set(); // accounts a rule changed in Gmail: synced once the batch is done
  let busy = Promise.resolve();
  const serial = (fn) => (busy = busy.catch(() => {}).then(fn));

  const live = async () => (await store.listItems("autorule")).filter((r) => r.on && !r.archived && !r.paused);
  const ctxFor = async () => ({ accounts: Object.fromEntries((await store.listItems("account")).map((a) => [a.id, a.name])) });
  const doneKey = (rule, kind, id) => `${rule.id}:${kind}:${id}`;

  /** One rule on one item. dry: plan only. → { matched, why, actions: [{ type, ok, note, external }] } */
  async function apply(rule, kind, item, { dry = false, backfill = false, ctx, approved = false } = {}) {
    const r = { ...cleanRule(rule), id: rule.id, name: rule.name, external: rule.external === true };
    if (r.trigger !== kind) return { matched: false };
    const view = viewOf(kind, item, ctx || await ctxFor());
    const m = ruleMatches(r, view);
    // Sprint 11 §22: the "otherwise" branch runs when the conditions don't hold (it never changes another service)
    const branch = m.ok ? "then" : r.elseActs.length ? "otherwise" : null;
    if (!branch) return { matched: false, why: m.why };
    const acts = branch === "then" ? r.acts : r.elseActs;
    // review first: nothing is done; the plan waits for your OK (approve runs it, skip drops it)
    if (r.review && !dry && !approved) {
      const plan = acts.map((a) => ({ type: a.type, value: a.value || undefined, external: !!ACTIONS[a.type]?.external, ok: false, note: "Waiting for your OK" }));
      await store.extPut("rulelog", [{ id: doneKey(r, kind, item.id), sort: new Date(now()).toISOString(), tags: [`rule:${r.id}`, `kind:${kind}`, "review:pending"], search: `${r.name} ${view._label}`.toLowerCase().slice(0, 400), data: { at: new Date(now()).toISOString(), rule: r.id, name: r.name, kind, item: item.id, label: String(view._label).slice(0, 200), backfill, why: m.why, branch, review: "pending", actions: plan } }]);
      await notifier?.emit({ type: "automation.review", category: "automation", priority: "info", key: `rulereview:${r.id}:${item.id}`, fp: "1", title: `Your rule “${r.name}” is waiting for your OK`, body: "Open Rules to approve or skip it. Nothing has been done yet.", link: "#/rules" });
      return { matched: true, why: m.why, branch, review: true, actions: plan, label: view._label };
    }
    const out = [];
    for (const a of acts) {
      const d = ACTIONS[a.type];
      const step = { type: a.type, value: a.value || undefined, external: !!d.external, ok: false, note: "" };
      out.push(step);
      try {
        if (d.external) {
          if (!r.external) { step.note = "Skipped: this rule isn't allowed to change Gmail"; continue; }
          const c = await conns.get(String(item.acct || ""));
          if (!c?.perms?.includes(d.external)) { step.note = "Skipped: this account doesn't allow organising its email"; continue; }
          if (dry) { step.ok = true; step.note = "Would change it in Gmail"; continue; }
          const gid = String(item.id).split(":")[1];
          await gmail.modifyThread(conns.apiFor(c), [gid], GMAIL[a.type]);
          gmailTouched.add(c.id); // the next mail sync brings the change back here
          step.ok = true; step.note = "Changed in Gmail";
          continue;
        }
        if (dry) { step.ok = true; step.note = "Would " + (a.type === "notify" ? "notify you" : a.type === "task.create" ? `create “${fill(a.value, view)}”` : "do this"); continue; }
        if (a.type === "mail.cat") await mail.setState(item.id, { add: [a.value] });
        else if (a.type === "mail.handled") await mail.setState(item.id, { done: true });
        else if (a.type.startsWith("txn.")) {
          const cur = await store.getItem("txn", item.id);
          if (!cur) { step.note = "It isn't there any more"; continue; }
          if (a.type === "txn.category" && cur.catBy === "you") { step.note = "Kept your own category"; continue; }
          const next = a.type === "txn.category" ? { ...cur, category: a.value, catBy: "rule" } : a.type === "txn.kind" ? { ...cur, kind: a.value } : { ...cur, exceptional: true };
          await putItem("txn", cur.id, cleanRecord("txn", { ...next, createdAt: cur.createdAt }));
        } else if (a.type === "event.category") {
          const cur = await store.getItem("event", item.id);
          if (!cur) { step.note = "It isn't there any more"; continue; }
          if (cur.category) { step.note = "Kept its existing category"; continue; }
          await putItem("event", cur.id, cleanRecord("event", { ...cur, category: a.value }));
        } else if (a.type === "task.create") {
          const due = addDays((await ownerDay(store, now())).key, a.days || 0); // counted from your day, not the UTC date
          const t = cleanRecord("task", { id: nid("t"), title: fill(a.value, view) || "From a rule", status: "open", due, notes: `Made by your rule “${r.name}” from ${TRIGGERS[kind].item} “${view._label}”.`, fromMail: kind === "mail" ? item.id : undefined, private: item.private || undefined });
          await putItem("task", t.id, t);
          step.note = `Task “${t.title}”`;
        } else if (a.type === "notify") {
          // finance and private items are named discreetly, as everywhere else
          const settings = await hq();
          const discreet = settings?.privacy?.discreet !== false && (kind === "txn" || item.private);
          await notifier?.emit({ type: "hq.rule", category: "hq", priority: "info", key: `rule:${r.id}:${item.id}`, fp: "1", title: discreet ? `Your rule “${r.name}” matched` : fill(a.value, view) || r.name, body: discreet ? "Open Ash HQ to see it." : `From your rule “${r.name}”.`, link: kind === "mail" ? "#/inbox" : kind === "txn" ? "#/transactions" : kind === "event" ? "#/calendar" : "#/tasks" });
        }
        step.ok = true;
      } catch (e) { step.note = String(e.message || e).slice(0, 200); }
    }
    if (!dry) {
      if (approved) await store.extDelete("rulelog", [doneKey(r, kind, item.id)]); // the pending row is replaced by what happened
      await store.extPut("rulelog", [{ id: `${doneKey(r, kind, item.id)}`, sort: new Date(now()).toISOString(), tags: [`rule:${r.id}`, `kind:${kind}`], search: `${r.name} ${view._label}`.toLowerCase().slice(0, 400), data: { at: new Date(now()).toISOString(), rule: r.id, name: r.name, kind, item: item.id, label: String(view._label).slice(0, 200), backfill, why: m.why, branch, ...(approved ? { review: "approved" } : {}), actions: out } }]);
    }
    return { matched: true, why: m.why, branch, actions: out, label: view._label };
  }

  /** A new item arrived. Every live rule that hasn't seen it, and was on before it arrived, gets one look. */
  function onItem(kind, item) {
    if (!TRIGGERS[kind]) return Promise.resolve();
    return serial(async () => {
      const rules = (await live()).filter((r) => r.trigger === kind);
      if (!rules.length) return;
      const ctx = await ctxFor();
      const born = Date.parse(item.createdAt || item.date || 0) || now();
      for (const rule of rules) {
        if (!rule.since || born < Date.parse(rule.since)) continue; // older than the rule: only by backfill
        // arriving now isn't enough for history a connection brings in: a transaction must be dated within a
        // week of the rule starting (late postings), an event must be on or after that day
        const day = rule.since.slice(0, 10);
        if (kind === "txn" && String(item.date || "") < new Date(Date.parse(rule.since) - 7 * 86400000).toISOString().slice(0, 10)) continue;
        if (kind === "event" && String(item.start || "") < day) continue;
        if (await store.extGet("rulelog", doneKey(rule, kind, item.id))) continue;
        const res = await apply(rule, kind, item, { ctx });
        if (!res.matched) continue;
        // a rule firing far more than expected pauses itself
        const hour = (recent.get(rule.id) || []).filter((t) => now() - t < 3600_000);
        hour.push(now());
        recent.set(rule.id, hour);
        if (hour.length > MAX_PER_HOUR) {
          const cur = await store.getItem("autorule", rule.id);
          if (cur) await putItem("autorule", cur.id, cleanRecord("autorule", { ...cur, paused: `Paused itself: it ran ${hour.length} times in an hour. Check its conditions, then turn it back on.` }));
          await notifier?.emit({ type: "hq.rule", category: "system", priority: "important", key: `rulepause:${rule.id}`, fp: String(Date.now()), title: `Rule “${rule.name}” paused itself`, body: "It ran unusually often. Nothing else happens until you look at it.", link: "#/rules" });
          log.warn?.(`[rules] ${rule.id} paused after ${hour.length} runs in an hour`);
        }
      }
    });
  }

  /** New mail threads after a sync: each is offered once to the mail rules. */
  async function onMail() {
    const rules = (await live()).filter((r) => r.trigger === "mail");
    if (!rules.length) return;
    const since = Math.min(...rules.map((r) => Date.parse(r.since || 0) || now()));
    const rows = (await store.extList("mthr", { limit: 200 })).rows.map((x) => x.data).filter((t) => Date.parse(t.date || 0) >= since);
    for (const t of rows) await onItem("mail", { ...t, createdAt: t.date });
    await flushGmail();
  }
  async function flushGmail() {
    for (const id of [...gmailTouched]) { gmailTouched.delete(id); conns.runService(id, "mail", { manual: true }).catch(() => {}); }
  }

  /** What a rule would do to existing items from the last `days` days (nothing changes). */
  async function candidates(kind, days) {
    const from = now() - Math.max(1, Math.min(365, days)) * 86400000;
    if (kind === "mail") return (await store.extList("mthr", { limit: 500 })).rows.map((x) => x.data).filter((t) => Date.parse(t.date || 0) >= from);
    const list = await store.listItems(kind);
    const day = new Date(from).toISOString().slice(0, 10);
    return list.filter((x) => !x.archived && (kind === "txn" ? x.date >= day : kind === "event" ? (x.start || "") >= day || Date.parse(x.createdAt || 0) >= from : Date.parse(x.createdAt || 0) >= from));
  }
  async function dryRun(rule, { days = 30 } = {}) {
    const r = cleanRule(rule);
    const ctx = await ctxFor();
    const items = await candidates(r.trigger, days);
    const hits = [];
    for (const it of items) {
      const res = await apply({ ...rule, ...r }, r.trigger, it, { dry: true, ctx });
      if (res.matched) hits.push({ id: it.id, label: String(res.label).slice(0, 200), why: res.why, actions: res.actions });
    }
    return { scanned: items.length, matched: hits.length, examples: hits.slice(0, 25) };
  }
  /** You chose to apply a saved rule to the last `days` days: each item still only once. */
  async function backfill(ruleId, { days = 30 } = {}) {
    return serial(async () => {
      const rule = await store.getItem("autorule", ruleId);
      if (!rule) return { error: "No such rule" };
      const ctx = await ctxFor();
      const items = await candidates(rule.trigger, days);
      let done = 0, skipped = 0;
      for (const it of items) {
        if (await store.extGet("rulelog", doneKey(rule, rule.trigger, it.id))) { skipped += 1; continue; }
        const res = await apply(rule, rule.trigger, it, { backfill: true, ctx });
        if (res.matched) done += 1;
      }
      await flushGmail();
      return { scanned: items.length, applied: done, skipped };
    });
  }
  /** Sprint 11 §22: scheduled rules due on your day run once that day (the run log keeps it to once). */
  function onSchedule(day) {
    return serial(async () => {
      const rules = (await live()).filter((r) => r.trigger === "schedule" && scheduleDue(cleanRule(r), day));
      let ran = 0;
      for (const rule of rules) {
        if (await store.extGet("rulelog", doneKey(rule, "schedule", day))) continue;
        const res = await apply(rule, "schedule", { id: day, createdAt: new Date(now()).toISOString() });
        if (res.matched) ran += 1;
      }
      return { ran };
    });
  }
  /** Approve a run that was waiting for your OK: it runs now (once); skip drops it. Both are kept in the log. */
  async function decide(logId, verdict) {
    return serial(async () => {
      const row = await store.extGet("rulelog", logId);
      const d = row?.data || row;
      if (!d || d.review !== "pending") return { error: "That isn't waiting any more" };
      if (verdict === "skip") { await store.extDelete("rulelog", [logId]); await store.extPut("rulelog", [{ id: logId, sort: new Date(now()).toISOString(), tags: [`rule:${d.rule}`, `kind:${d.kind}`, "review:skipped"], search: `${d.name} ${d.label}`.toLowerCase().slice(0, 400), data: { ...d, review: "skipped", decidedAt: new Date(now()).toISOString(), actions: d.actions.map((a) => ({ ...a, note: "Skipped by you" })) } }]); return { ok: true, skipped: true }; }
      const rule = await store.getItem("autorule", d.rule);
      if (!rule) return { error: "The rule has been deleted" };
      const item = d.kind === "schedule" ? { id: d.item } : d.kind === "mail" ? (await store.extGet("mthr", d.item))?.data : await store.getItem(d.kind, d.item);
      if (!item) return { error: "The item isn't there any more" };
      const res = await apply(rule, d.kind, d.kind === "mail" ? { ...item, createdAt: item.date } : item, { approved: true });
      await flushGmail();
      return { ok: true, actions: res.actions || [] };
    });
  }
  async function history({ rule, cursor, limit = 40 } = {}) {
    const r = await store.extList("rulelog", { tags: rule ? [`rule:${rule}`] : [], cursor, limit: Math.min(100, limit) });
    return { rows: r.rows.map((x) => x.data), next: r.next || null };
  }
  return { onItem, onMail, onSchedule, decide, dryRun, backfill, history, apply };
}
