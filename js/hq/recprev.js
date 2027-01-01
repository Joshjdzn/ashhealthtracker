/* ──────────────────────────────────────────────────────────────────────────
   Sprint 08: live previews for the generic record form. Each shows what the
   record will look like and what it means as you fill it in (where a task
   will appear, how a habit is counted, what a savings goal needs a month).

   Rules: a preview only restates what you typed or calculates from it, and
   says "calculated" when it does. Nothing is guessed: an empty amount shows
   as missing, never as zero. A half-typed form never throws (ix.js catches).
   ────────────────────────────────────────────────────────────────────────── */
import { previews } from "./ix.js";
import { icon } from "./icons.js";
import { esc, money, dateText, relDays, shortDate, timeText, plural } from "./kit.js";
import { H, byId, list } from "./registry.js";
import { hqOf } from "./records.js";
import { addDays, daysBetween } from "./recur.js";

/** A field's value as typed: a checked radio, a switch, or a box. */
function val(form, f) {
  const name = `f.${f}`;
  const radio = form.querySelector(`input[type=radio][name="${CSS.escape(name)}"]:checked`);
  if (radio) return radio.value;
  const el = form.elements[name];
  if (!el) return "";
  if (el.type === "checkbox") return el.checked;
  return el.value?.trim?.() ?? "";
}
const num = (form, f) => { const v = val(form, f); return v === "" || v == null ? null : Number(v); };
const today = () => H.ctx()?.today || "";
const cur = () => hqOf(H.state()).wealth.currency;
const title = (t, ph) => (t ? `<b>${esc(t)}</b>` : `<b class="ph">${esc(ph)}</b>`);
const card = (ico, head, sub, body = "", tc = "") => `<div class="rp"${tc ? ` style="--tc:${tc}"` : ""}><div class="rp-h">${icon(ico)}<div class="rp-t">${head}${sub ? `<small>${sub}</small>` : ""}</div></div>${body}</div>`;
const chips = (list) => (list.filter(Boolean).length ? `<div class="rp-chips">${list.filter(Boolean).join("")}</div>` : "");
const chip = (text, cls = "") => `<span${cls ? ` class="${cls}"` : ""}>${esc(text)}</span>`;
const mins = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);

previews["rec-task"] = (form) => {
  const t = today(), due = val(form, "due"), pr = val(form, "priority"), est = num(form, "estimateMin"), cat = val(form, "category"), time = val(form, "dueTime");
  const where = !due ? "Inbox: no date yet" : due < t ? "Today, as overdue" : due === t ? "Today" : "Upcoming";
  return card("tasks", title(val(form, "title"), "What needs doing?"), due ? `${dateText(due, t)}${time ? ` · ${timeText(time)}` : ""}` : "No due date",
    `${chips([pr && pr !== "none" ? chip(pr[0].toUpperCase() + pr.slice(1), pr === "high" ? "warn" : "hi") : "", est ? chip(mins(est)) : "", cat ? chip(cat) : ""])}<p class="rp-line"><em>Shows in</em> ${esc(where)}</p>`);
};

previews["rec-habit"] = (form) => {
  const kind = val(form, "kind") || "check", freq = val(form, "freq") || "daily", times = num(form, "times"), target = num(form, "target"), unit = val(form, "unit"), link = val(form, "link");
  const days = [...form.querySelectorAll('input[name="f.days"]:checked')].map((x) => Number(x.value));
  const how = kind === "check" ? "Done or not" : kind === "duration" ? (target ? `${target} minutes` : "Minutes (set a target)") : target ? `${target} ${unit || ""}`.trim() : "An amount (set a target)";
  const often = freq === "daily" ? "every day" : freq === "weekdays" ? (days.length ? `on ${days.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ")}` : "on the days you choose") : freq === "perWeek" ? (times ? `${plural(times, "time")} a week` : "some times a week") : times ? `${plural(times, "time")} a month` : "some times a month";
  const linkText = form.elements["f.link"]?.selectedOptions?.[0]?.textContent || "";
  const dots = Array.from({ length: 7 }, (_, i) => `<i class="${freq === "weekdays" && days.length && !days.includes((i + 1) % 7) ? "off" : ""}"></i>`).join("");
  return card("repeat", title(val(form, "title"), "Name the habit"), `${how}, ${often}`,
    `<div class="rp-dots" aria-hidden="true">${dots}</div><p class="rp-line">${link ? `<em>Counted from</em> ${esc(linkText)}, so there's nothing to tick.` : "You tick it yourself."}${val(form, "optional") ? " Optional: a missed day never counts against you." : ""}</p>`);
};

previews["rec-goal"] = (form) => {
  const t = today(), target = val(form, "target"), measure = val(form, "measure") || "milestones";
  const ms = (form.elements["f.milestones"]?.value || "").split("\n").map((x) => x.trim()).filter(Boolean);
  const mText = measure === "milestones" ? (ms.length ? `${plural(ms.length, "milestone")}` : "Add milestones to track progress") : measure === "number" ? `From ${val(form, "startValue") || "?"} to ${val(form, "targetValue") || "?"} ${val(form, "unit") || ""}`.trim() : measure === "linked" ? "Kept up to date by another department" : "Done or not";
  return card("goals", title(val(form, "title"), "Name the goal"), target ? `By ${shortDate(target)} · ${relDays(target, t)}` : (form.elements["f.horizon"]?.selectedOptions?.[0]?.textContent || "Open-ended"),
    `<div class="rp-bar" aria-hidden="true"><i style="--p:0%"></i></div><p class="rp-line"><em>Measured by</em> ${esc(mText)}</p>`);
};

previews["rec-fgoal"] = (form) => {
  const t = today(), c = cur(), target = num(form, "target"), by = val(form, "deadline"), monthly = num(form, "monthly");
  const rec = byId(H.state(), "fgoal", form.dataset.id);
  const saved = rec && !rec.accountId ? (rec.contributions || []).reduce((n, x) => n + (Number(x.amount) || 0), 0) : null;
  const left = target != null ? Math.max(0, target - (saved || 0)) : null;
  const months = by && by > t ? Math.max(1, Math.round(daysBetween(t, by) / 30.44)) : null;
  const lines = [];
  if (target == null) lines.push("Set a target to see what it takes.");
  else {
    if (months) lines.push(`<em>About</em> ${money(left / months, c)} a month to reach it by ${shortDate(by)} (calculated).`);
    if (monthly) { const n = Math.ceil(left / monthly); lines.push(`<em>At</em> ${money(monthly, c)} a month you'd get there in about ${plural(n, "month")}${n > 0 ? `, around ${shortDate(addDays(t, Math.round(n * 30.44)))}` : ""} (calculated).`); }
    if (!months && !monthly) lines.push("Add a date or a monthly amount to see a plan.");
  }
  const p = target && saved != null ? Math.min(100, (saved / target) * 100) : 0;
  return card("piggy", title(val(form, "name"), "Name the goal"), target != null ? `${money(target, c)} target${saved != null ? ` · ${money(saved, c)} saved` : ""}` : "No target yet",
    `<div class="rp-bar" aria-hidden="true"><i style="--p:${p.toFixed(1)}%"></i></div>${lines.map((l) => `<p class="rp-line">${l}</p>`).join("")}`);
};

const KIND_WORD = { expense: "Spending", income: "Income", transfer: "A transfer (left out of spending)", refund: "A refund (reduces spending)", reimbursement: "Money back for something you paid", payment: "A card or loan payment (left out of spending)" };
previews["rec-txn"] = (form) => {
  const st = H.state(), c = cur(), t = today(), amt = num(form, "amount"), kind = val(form, "kind") || "expense";
  const acct = byId(st, "account", val(form, "accountId"));
  const signed = amt == null ? null : kind === "expense" || kind === "payment" ? -Math.abs(amt) : kind === "transfer" ? amt : Math.abs(amt);
  const date = val(form, "date");
  return card("receipt", title(val(form, "merchant"), "Who it was with"), [date ? dateText(date, t) : "No date", acct?.name].filter(Boolean).join(" · "),
    `<div class="rp-big ${signed > 0 ? "pos" : "neg"}">${signed == null ? "—" : money(signed, acct?.currency || c, { sign: signed > 0 })}</div>${chips([val(form, "category") ? chip(val(form, "category"), "hi") : chip("No category yet"), val(form, "exceptional") ? chip("One-off") : ""])}<p class="rp-line">${esc(KIND_WORD[kind] || "")}</p>`);
};

const ACCT_ICO = { checking: "wallet", savings: "piggy", cash: "coins", investment: "trend", retirement: "hourglass", credit: "card", loan: "bank", asset: "home", liability: "scale" };
previews["rec-account"] = (form) => {
  const type = val(form, "type") || "checking", last4 = val(form, "last4"), scope = val(form, "scope");
  const typeText = form.querySelector('input[name="f.type"]:checked')?.closest("label")?.textContent?.trim() || type;
  return card(ACCT_ICO[type] || "wallet", title(val(form, "name"), "Name the account"), [val(form, "institution"), last4 ? `•••• ${esc(last4.slice(-4))}` : ""].filter(Boolean).join(" · ") || typeText,
    `${chips([chip(typeText, "hi"), scope === "business" ? chip("Business") : "", val(form, "exclude") ? chip("Not in net worth") : "", val(form, "liquid") ? chip("Liquid") : ""])}<p class="rp-line">Balances come from what you record or import; nothing is fetched from the bank.</p>`);
};

previews["rec-person"] = (form) => {
  const t = today(), bd = val(form, "birthday");
  let next = "";
  const m = /^(?:\d{4}-)?(\d{2})-(\d{2})$/.exec(bd);
  if (m && t) { let k = `${t.slice(0, 4)}-${m[1]}-${m[2]}`; if (k < t) k = `${Number(t.slice(0, 4)) + 1}-${m[1]}-${m[2]}`; next = `Birthday ${shortDate(k)} · ${relDays(k, t)}`; }
  return card("people", title(val(form, "name"), "Their name"), val(form, "relation") || "", next ? `<p class="rp-line">${esc(next)}</p>` : bd ? `<p class="rp-line"><em>Birthday</em> as MM-DD or YYYY-MM-DD</p>` : "");
};

const PUR = { ordered: "Ordered", shipped: "On its way", delivered: "Delivered", returned: "Returned", cancelled: "Cancelled", unknown: "Status not known" };
previews["rec-purchase"] = (form) => {
  const t = today(), c = cur(), amt = num(form, "amount"), rb = val(form, "returnBy"), st = val(form, "status") || "unknown";
  const left = rb && t ? daysBetween(t, rb) : null;
  return card("bag", title(val(form, "item"), "What you bought"), [val(form, "merchant"), val(form, "date") ? shortDate(val(form, "date")) : ""].filter(Boolean).join(" · "),
    `${chips([chip(PUR[st] || st, st === "delivered" ? "hi" : ""), amt != null ? chip(money(Math.abs(amt), c)) : ""])}${rb ? `<p class="rp-line">${left < 0 ? "The return window has closed." : `<em>Return window</em> ${plural(left, "day")} left (until ${esc(shortDate(rb))}).`}</p>` : ""}`);
};

previews["rec-renewal"] = (form) => {
  const t = today(), due = val(form, "due"), rd = num(form, "remindDays");
  return card("history", title(val(form, "title"), "What renews or expires"), due ? `${dateText(due, t)} · ${relDays(due, t)}` : "No date yet",
    due && rd != null ? `<p class="rp-line"><em>Reminder</em> on ${esc(shortDate(addDays(due, -rd)))} (${plural(rd, "day")} before).</p>` : "");
};

previews["rec-holding"] = (form) => {
  const c = cur(), q = num(form, "qty"), p = num(form, "price"), v = num(form, "value");
  const calc = q != null && p != null ? q * p : null;
  return card("trend", title(val(form, "symbol") || val(form, "name"), "Symbol or name"), val(form, "name") && val(form, "symbol") ? esc(val(form, "name")) : "",
    `<div class="rp-big">${v != null ? money(v, c) : calc != null ? money(calc, c) : "—"}</div><p class="rp-line">${v != null ? "The value you entered." : calc != null ? "Units × price (calculated). No live prices are fetched." : "Enter units and a price, or the value."}</p>`);
};

previews["rec-chore"] = (form) => {
  const m = num(form, "minutes"), freq = form.elements["r.freq"]?.selectedOptions?.[0]?.textContent || "";
  return card("home", title(val(form, "title"), "What needs doing"), [val(form, "area"), m ? mins(m) : ""].filter(Boolean).join(" · "),
    `${chips([freq && freq !== "Doesn't repeat" ? chip(freq, "hi") : chip("One-time"), val(form, "optional") ? chip("Optional") : ""])}`);
};
