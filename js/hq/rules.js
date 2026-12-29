/* ──────────────────────────────────────────────────────────────────────────
   Your automation rules: WHEN something arrives, IF it matches, THEN do a
   few small things. Pure functions shared by the server (which runs them)
   and the page (which edits, explains and tests them).

   The ground rules (also enforced by the server, server/rules.mjs):
   - A rule only sees items that arrive after it was turned on. Older items
     are processed only when you choose to "apply to the last N days" after
     a dry run shows exactly what would happen.
   - Each rule acts on each item once. Changes a rule makes never trigger
     rules (no loops), and a rule that fires too often pauses itself.
   - Actions inside Ash HQ (a category, a task, a notification) are allowed
     by turning the rule on. Actions in another service (Gmail) also need
     that service's permission AND a tick on the rule that allows it.
     Nothing ever sends, deletes or pays.
   - Templates are suggestions: they're added switched off.
   ────────────────────────────────────────────────────────────────────────── */

export const TRIGGERS = {
  mail: { label: "An email arrives", item: "email", fields: { from: "Sender's address", domain: "Sender's domain", name: "Sender's name", subject: "Subject", text: "Preview text", category: "Ash category", account: "Account", attach: "Has attachments" } },
  txn: { label: "A transaction is added", item: "transaction", fields: { merchant: "Description", amount: "Amount", category: "Category", account: "Account", kind: "Kind" } },
  event: { label: "An event is added to your calendar", item: "event", fields: { title: "Title", location: "Location", calendar: "Calendar", guests: "Guests' addresses" } },
  task: { label: "A task is added", item: "task", fields: { title: "Title", priority: "Priority", category: "Category" } },
};
export const OPS = {
  contains: "contains", not: "doesn't contain", is: "is", starts: "starts with", ends: "ends with", over: "is more than", under: "is less than", yes: "is yes", no: "is no",
};
const NUMERIC = new Set(["amount"]);
const BOOLEAN = new Set(["attach"]);
export const opsFor = (field) => (NUMERIC.has(field) ? ["over", "under", "is"] : BOOLEAN.has(field) ? ["yes", "no"] : ["contains", "not", "is", "starts", "ends"]);

/** What a rule can do. external: changes something outside Ash HQ (needs the permission and the rule's own tick). */
export const ACTIONS = {
  "mail.cat": { on: ["mail"], label: "Add an Ash category", param: "category" },
  "mail.handled": { on: ["mail"], label: "Mark “no reply needed”" },
  "mail.read": { on: ["mail"], label: "Mark read in Gmail", external: "mail.modify" },
  "mail.star": { on: ["mail"], label: "Star in Gmail", external: "mail.modify" },
  "mail.archive": { on: ["mail"], label: "Archive in Gmail (it stays in All Mail)", external: "mail.modify" },
  "txn.category": { on: ["txn"], label: "Set the category", param: "category" },
  "txn.kind": { on: ["txn"], label: "Treat as", param: "kind", options: ["expense", "income", "transfer", "refund", "reimbursement", "payment"] },
  "txn.exceptional": { on: ["txn"], label: "Mark as a one-off (left out of averages)" },
  "event.category": { on: ["event"], label: "Set the category", param: "category" },
  "task.create": { on: ["mail", "txn", "event", "task"], label: "Create a task", param: "title", days: true },
  "notify": { on: ["mail", "txn", "event", "task"], label: "Send me a notification", param: "title" },
};
export const MAX_CONDS = 8, MAX_ACTS = 5;

const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
/** A rule as saved: trigger, conditions and actions that make sense together; anything else is dropped. */
export function cleanRule(r = {}) {
  const trigger = TRIGGERS[r.trigger] ? r.trigger : "mail";
  const fields = TRIGGERS[trigger].fields;
  const conds = (Array.isArray(r.conds) ? r.conds : []).slice(0, MAX_CONDS).map((c) => ({ field: str(c?.field, 30), op: str(c?.op, 12), value: str(String(c?.value ?? ""), 200) }))
    .filter((c) => fields[c.field] && opsFor(c.field).includes(c.op) && (c.value || c.op === "yes" || c.op === "no"));
  const acts = (Array.isArray(r.acts) ? r.acts : []).slice(0, MAX_ACTS).map((a) => ({ type: str(a?.type, 30), value: str(String(a?.value ?? ""), 200), days: Math.max(0, Math.min(365, Math.round(Number(a?.days)) || 0)) }))
    .filter((a) => ACTIONS[a.type]?.on.includes(trigger) && (!ACTIONS[a.type].param || a.value) && (!ACTIONS[a.type].options || ACTIONS[a.type].options.includes(a.value)));
  return { trigger, match: r.match === "any" ? "any" : "all", conds, acts };
}
export const externalActs = (rule) => (rule.acts || []).filter((a) => ACTIONS[a.type]?.external);

/** The fields a condition can look at, for one item. ctx: { accounts: { id → name } } */
export function viewOf(trigger, x, ctx = {}) {
  if (trigger === "mail") {
    const from = String(x.from?.email || "").toLowerCase();
    return { from, domain: from.split("@")[1] || "", name: x.from?.name || "", subject: x.subject || "", text: x.snippet || "", category: (x.cats || []).join(" "), account: x.acct || "", attach: !!x.attach, _label: x.subject || "(no subject)" };
  }
  if (trigger === "txn") return { merchant: x.merchant || "", amount: Number(x.amount) || 0, category: x.category || "", account: ctx.accounts?.[x.accountId] || x.accountId || "", kind: x.kind || "", _label: x.merchant || "Transaction" };
  if (trigger === "event") return { title: x.title || "", location: x.location || "", calendar: x.feed || "Ash HQ", guests: (x.attendees || []).map((a) => a.email).join(" "), _label: x.title || "Event" };
  return { title: x.title || "", priority: x.priority || "", category: x.category || "", _label: x.title || "Task" };
}

/** Does one condition hold? Text is compared without case; no patterns, so nothing a sender writes can make it slow. */
export function condHolds(c, view) {
  const v = view[c.field];
  if (c.op === "yes") return v === true;
  if (c.op === "no") return v === false;
  if (NUMERIC.has(c.field)) {
    const n = Number(String(c.value).replace(/[^0-9.-]/g, ""));
    if (!Number.isFinite(n)) return false;
    // amounts: "more than 100" means 100 either way (a $150 purchase is −150), so compare sizes
    const a = Math.abs(Number(v) || 0), b = Math.abs(n);
    return c.op === "over" ? a > b : c.op === "under" ? a < b : Math.abs(a - b) < 0.005;
  }
  const hay = String(v ?? "").toLowerCase(), needle = String(c.value).toLowerCase();
  const alts = needle.split(",").map((s) => s.trim()).filter(Boolean); // "a, b" means a or b
  const one = (x) => (c.op === "contains" || c.op === "not" ? hay.includes(x) : c.op === "is" ? hay === x : c.op === "starts" ? hay.startsWith(x) : c.op === "ends" ? hay.endsWith(x) : false);
  const hit = alts.some(one);
  return c.op === "not" ? !hit : hit;
}
/** → { ok, why: [text] } */
export function ruleMatches(rule, view) {
  const r = rule.conds || [];
  if (!r.length) return { ok: true, why: ["No conditions: every one"] };
  const res = r.map((c) => ({ c, ok: condHolds(c, view) }));
  const ok = rule.match === "any" ? res.some((x) => x.ok) : res.every((x) => x.ok);
  return { ok, why: res.filter((x) => x.ok).map((x) => describeCond(rule.trigger, x.c)) };
}

/** Fill {subject}, {from}, {merchant}, {amount}, {title} in a task or notification title. */
export function fill(tpl, view) {
  return String(tpl || "").replace(/\{(\w+)\}/g, (m, k) => (k in view && !k.startsWith("_") ? String(typeof view[k] === "number" ? Math.abs(view[k]).toFixed(2) : view[k]).slice(0, 120) : m)).slice(0, 200);
}

const lower = (s) => (/^Ash /.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
export const describeCond = (trigger, c) => `${lower(TRIGGERS[trigger]?.fields[c.field] || c.field)} ${OPS[c.op] || c.op}${c.op === "yes" || c.op === "no" ? "" : ` “${c.value}”`}`;
export function describeAct(a) {
  const d = ACTIONS[a.type];
  if (!d) return a.type;
  if (a.type === "task.create") return `create a task “${a.value}”${a.days ? ` due in ${a.days} day${a.days === 1 ? "" : "s"}` : ""}`;
  if (a.type === "notify") return `notify me: “${a.value}”`;
  return `${d.label.charAt(0).toLowerCase()}${d.label.slice(1)}${d.param && a.value ? `: ${a.value}` : ""}`;
}
/** "When an email arrives and the sender's domain contains “shop”, add an Ash category: receipts." */
export function describe(rule) {
  const r = cleanRule(rule);
  const conds = r.conds.map((c) => describeCond(r.trigger, c));
  return `When ${TRIGGERS[r.trigger].label.charAt(0).toLowerCase()}${TRIGGERS[r.trigger].label.slice(1)}${conds.length ? ` and ${conds.join(r.match === "any" ? " or " : " and ")}` : ""}, ${r.acts.map(describeAct).join(", then ") || "do nothing yet"}.`;
}

/** Ready-made rules. Added switched off; nothing runs until you turn one on. */
/** Starting points, all added switched off. Ones that stay inside Ash HQ come first. */
export const TEMPLATES = [
  { id: "receipts", name: "File order emails as Receipts", trigger: "mail", conds: [{ field: "subject", op: "contains", value: "order, receipt, your purchase" }], acts: [{ type: "mail.cat", value: "receipts" }] },
  { id: "bills-task", name: "Bill emails become a task", trigger: "mail", conds: [{ field: "subject", op: "contains", value: "bill is ready, statement is ready, payment due" }], acts: [{ type: "task.create", value: "Pay: {subject}", days: 3 }] },
  { id: "big-spend", name: "Tell me about large purchases", trigger: "txn", conds: [{ field: "amount", op: "over", value: "500" }, { field: "kind", op: "is", value: "expense" }], acts: [{ type: "notify", value: "Large purchase: {merchant}" }] },
  { id: "coffee", name: "Coffee shops are Dining out", trigger: "txn", conds: [{ field: "merchant", op: "contains", value: "coffee, cafe, starbucks" }], acts: [{ type: "txn.category", value: "Dining out" }] },
  { id: "meeting-prep", name: "Meetings with guests get a prep task", trigger: "event", conds: [{ field: "guests", op: "contains", value: "@" }], acts: [{ type: "task.create", value: "Prepare for {title}", days: 0 }] },
  { id: "price-change", name: "Price changes become a task to review", trigger: "mail", conds: [{ field: "subject", op: "contains", value: "price is changing, price increase, new price" }], acts: [{ type: "task.create", value: "Review: {subject}", days: 7 }] },
  { id: "renewals", name: "Renewal notices become a task", trigger: "mail", conds: [{ field: "subject", op: "contains", value: "renewal, renews on, expiring soon, expires soon" }], acts: [{ type: "task.create", value: "Check renewal: {subject}", days: 7 }] },
  // the one template that changes Gmail: last, and it needs both the account's permission and a tick on the rule
  { id: "newsletters", name: "Newsletters: mark read and archive in Gmail", trigger: "mail", conds: [{ field: "category", op: "contains", value: "newsletters" }], acts: [{ type: "mail.read" }, { type: "mail.archive" }] },
];
