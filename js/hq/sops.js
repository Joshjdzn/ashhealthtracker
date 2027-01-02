/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §7: personal procedures, SOPs (pure, tested in test/s11sops.test.js).
   A procedure (kind `sop`) is stages and steps, each step with a deadline
   relative to an anchor date (a departure, an appointment, a move), an
   estimate, prerequisites (other steps), documents to have ready, and
   whether it's optional or only applies in a condition ("international",
   "driving", "pets"). Starting one (kind `soprun`) makes a workspace: real
   dates worked out from the anchor, steps that don't apply marked so,
   blocked steps shown until their prerequisites are done, progress, pause
   and resume. Seventeen templates to start from, yours to copy and change.
   Suggestions come from your records (an international trip, an
   appointment, a renewal, the end of the month). Nothing external is ever
   done by a procedure: steps are things you do.
   ────────────────────────────────────────────────────────────────────────── */

const addDays = (k, n) => { const d = new Date(`${k}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** A step: [title, offsetDays, minutes, options?] where options: { stage, optional, when, needs: [step indexes], docs: [text] } */
const S = (title, offset, minutes, o = {}) => ({ title, offset, minutes, ...o });
const tpl = (id, title, category, anchor, stages, steps, extra = {}) => ({ id, title, category, anchor, stages, steps: steps.map((x, i) => ({ id: `s${i + 1}`, stage: x.stage ?? 0, optional: !!x.optional, when: x.when || "", needs: (x.needs || []).map((n) => `s${n + 1}`), docs: x.docs || [], title: x.title, offset: x.offset, minutes: x.minutes })), ...extra });

/** The built-in templates (copied into your own `sop` records when you use or change one). */
export const SOP_TEMPLATES = [
  tpl("intl-travel", "International travel preparation", "travel", "Departure", ["Weeks before", "The week before", "Travel day"], [
    S("Check passport validity (six months after return)", -60, 10, { docs: ["Passport"] }), S("Check visa or entry rules for each country", -45, 30, { needs: [0] }),
    S("Travel insurance", -30, 20, { docs: ["Insurance policy"] }), S("Tell your bank and card issuers", -14, 10), S("International phone plan or eSIM", -10, 15),
    S("Vaccinations or medicines", -30, 30, { optional: true }), S("Order some local currency", -7, 15, { stage: 1, optional: true }), S("Download offline maps and tickets", -3, 20, { stage: 1 }),
    S("Pack adapters and chargers", -2, 10, { stage: 1 }), S("Arrange pet care", -14, 20, { when: "pets" }), S("Check in online", -1, 10, { stage: 1 }),
    S("Passport, cards and tickets in your bag", 0, 5, { stage: 2, needs: [0], docs: ["Passport", "Boarding pass"] }),
  ]),
  tpl("domestic-travel", "Domestic travel preparation", "travel", "Departure", ["Before", "Travel day"], [
    S("Confirm bookings", -7, 10), S("Plan the route to the station or airport", -3, 10), S("Arrange pet or plant care", -5, 15, { when: "pets" }), S("Pack", -1, 45), S("ID, keys and chargers", 0, 5, { stage: 1 }),
  ]),
  tpl("finance-weekly", "Weekly financial review", "finance", "Review day", ["Review"], [
    S("Categorize new transactions", 0, 10), S("Check upcoming bills this week", 0, 5), S("Look at spending against budgets", 0, 10), S("Note anything unusual to follow up", 0, 5, { optional: true }),
  ]),
  tpl("finance-monthly", "Monthly financial review", "finance", "End of month", ["Reconcile", "Review"], [
    S("Import or refresh account balances", 0, 15), S("Reconcile transfers and refunds", 0, 20, { needs: [0] }), S("Review subscriptions and renewals", 0, 15, { stage: 1 }),
    S("Check savings goals", 0, 10, { stage: 1 }), S("Review loans and money owed", 0, 10, { stage: 1 }), S("Set next month's budget changes", 0, 15, { stage: 1, optional: true }),
  ]),
  tpl("finance-annual", "Annual financial review", "finance", "Year end", ["Gather", "Review", "Plan"], [
    S("Download year-end statements", 7, 30, { docs: ["Statements"] }), S("Collect tax documents", 30, 45, { docs: ["Tax forms"] }), S("Review the year's spending report", 10, 30, { stage: 1 }),
    S("Review net worth and investments", 10, 30, { stage: 1 }), S("Check insurance coverage", 14, 30, { stage: 1 }), S("Set goals and budgets for the year", 14, 45, { stage: 2 }),
  ]),
  tpl("medical-appt", "Medical appointment preparation", "health", "Appointment", ["Before", "On the day", "After"], [
    S("Write down questions and symptoms", -3, 15), S("List current medicines and doses", -2, 10), S("Check insurance and referral", -3, 10, { docs: ["Insurance card"] }),
    S("Plan travel and arrival time", -1, 5), S("Bring ID, insurance card and list", 0, 5, { stage: 1, docs: ["ID", "Insurance card"] }), S("Record what was decided and the follow-up", 0, 10, { stage: 2 }),
  ]),
  tpl("big-purchase", "Important purchase", "finance", "Decide by", ["Research", "Decide", "After"], [
    S("Write down what you need it to do", -21, 15), S("Compare three options", -14, 60, { needs: [0] }), S("Check reviews and warranty", -10, 30), S("Check the budget and commitments", -7, 10),
    S("Decide or wait", 0, 10, { stage: 1, needs: [1, 3] }), S("Keep the receipt and warranty", 1, 5, { stage: 2, docs: ["Receipt", "Warranty"] }), S("Note the return window", 1, 5, { stage: 2 }),
  ]),
  tpl("weekly-reset", "Weekly reset", "home", "Reset day", ["Home", "Plan"], [
    S("Laundry and tidy", 0, 45), S("Groceries and meal plan", 0, 30), S("Inbox to zero", 0, 20, { stage: 1 }), S("Review the calendar for next week", 0, 15, { stage: 1 }), S("Pick three priorities", 0, 10, { stage: 1 }),
  ]),
  tpl("moving", "Moving to a new home", "home", "Move day", ["Six weeks out", "Two weeks out", "Move week", "After"], [
    S("Book movers or a van", -42, 30), S("Start decluttering", -42, 120), S("Give notice on the current lease", -35, 15, { docs: ["Lease"] }), S("Update address: bank, employer, subscriptions", -14, 45, { stage: 1 }),
    S("Set up utilities and internet at the new place", -14, 30, { stage: 1 }), S("Pack room by room", -7, 240, { stage: 2 }), S("Forward mail", -7, 10, { stage: 2 }),
    S("Take meter readings and photos", 0, 15, { stage: 2 }), S("Update address on ID and car registration", 14, 30, { stage: 3, when: "driving", docs: ["Driver's licence"] }), S("Get the deposit back", 30, 15, { stage: 3 }),
  ]),
  tpl("vehicle", "Vehicle maintenance", "home", "Service date", ["Before", "After"], [
    S("Book the service", -14, 10), S("Note warning lights and noises", -2, 5), S("Check tyre pressure and fluids", -2, 15, { optional: true }), S("Keep the invoice and mileage", 0, 5, { stage: 1, docs: ["Invoice"] }), S("Set the next service reminder", 0, 5, { stage: 1 }),
  ], { when: ["driving"] }),
  tpl("doc-renewal", "Annual document renewal", "admin", "Expiry date", ["Before"], [
    S("Check what's expiring this year", -90, 15), S("Gather photos and forms", -60, 30, { needs: [0] }), S("Submit renewals", -45, 30, { needs: [1] }), S("Keep the new documents in Documents", 0, 10),
  ]),
  tpl("insurance", "Insurance renewal", "admin", "Renewal date", ["Compare", "Decide"], [
    S("Review what the policy covers", -30, 20, { docs: ["Policy"] }), S("Get two other quotes", -21, 45), S("Decide: renew or switch", -10, 15, { stage: 1, needs: [0, 1] }), S("Cancel the old policy if switching", -3, 10, { stage: 1, optional: true }), S("Save the new policy", 0, 5, { stage: 1, docs: ["New policy"] }),
  ]),
  tpl("admin", "Personal admin hour", "admin", "Admin day", ["Admin"], [
    S("Pay or schedule bills", 0, 15), S("File documents and receipts", 0, 15), S("Follow up on open cases", 0, 20), S("Reply to waiting emails", 0, 20),
  ]),
  tpl("social-event", "Social event planning", "people", "Event date", ["Plan", "Invite", "On the day"], [
    S("Pick a date and place", -28, 20), S("Set a budget", -28, 10), S("Send invitations yourself", -21, 20, { stage: 1 }), S("Confirm numbers and food", -7, 20, { stage: 1 }), S("Buy what's needed", -2, 45, { stage: 2 }), S("Thank-you messages", 1, 15, { stage: 2, optional: true }),
  ]),
  tpl("gift", "Gift planning", "people", "Occasion", ["Plan", "Buy", "Give"], [
    S("Look at their gift ideas and interests", -21, 10), S("Set a budget", -21, 5), S("Choose and order", -14, 30, { stage: 1, needs: [0, 1] }), S("Card and wrapping", -2, 15, { stage: 1 }), S("Record what you gave", 0, 5, { stage: 2 }),
  ]),
  tpl("project-start", "Personal project kickoff", "goals", "Start date", ["Define", "Plan"], [
    S("Write what done looks like", 0, 20), S("List milestones", 1, 30, { needs: [0] }), S("Set a budget", 1, 15, { optional: true }), S("Block time on the calendar", 2, 10, { stage: 1 }), S("Pick a review day", 2, 5, { stage: 1 }),
  ]),
  tpl("emergency-prep", "Emergency preparedness", "admin", "Check date", ["Check"], [
    S("Review emergency contacts", 0, 10), S("Check the go-bag and supplies", 0, 20), S("Update medicines and allergies", 0, 10), S("Share the emergency card with someone you trust", 0, 10, { optional: true }),
  ]),
];
export const CATEGORY = { travel: "Travel", finance: "Money", health: "Health", home: "Home", admin: "Admin", people: "People", goals: "Goals" };

/**
 * Start a procedure: dated steps from the anchor; steps whose condition isn't among `conditions` are marked
 * not applicable. → a `soprun` record (without id): { sopId, tpl, title, anchor, status: "active", started, conditions, steps }
 */
export function startRun(sop, anchor, { conditions = [], today, link = null } = {}) {
  const cond = new Set(conditions);
  return {
    sopId: sop.recordId || null, tpl: sop.id && !sop.recordId ? sop.id : (sop.tpl || null), title: sop.title, anchor, anchorLabel: sop.anchor || "Date", status: "active", started: today, conditions: [...cond],
    links: link ? [link] : [],
    steps: sop.steps.map((x) => ({ stepId: x.id, title: x.title, stage: sop.stages?.[x.stage] || "", due: addDays(anchor, x.offset || 0), minutes: x.minutes || null, optional: !!x.optional, needs: x.needs || [], docs: x.docs || [], done: false, doneOn: null, skipped: !!(x.when && !cond.has(x.when)), skipWhy: x.when && !cond.has(x.when) ? `Only when: ${x.when}` : "" })),
  };
}

/**
 * Where a run stands: progress (done of the steps that apply, optional ones apart), next steps you can do now,
 * blocked ones with what they wait for, overdue ones, and the minutes left by your estimates.
 */
export function runState(run, today) {
  const steps = run.steps || [];
  const live = steps.filter((x) => !x.skipped);
  const required = live.filter((x) => !x.optional);
  const doneIds = new Set(live.filter((x) => x.done).map((x) => x.stepId));
  const blocked = live.filter((x) => !x.done && (x.needs || []).some((n) => !doneIds.has(n) && live.some((y) => y.stepId === n)));
  const ready = live.filter((x) => !x.done && !blocked.includes(x)).sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const overdue = ready.filter((x) => x.due && x.due < today && !x.optional);
  const doneReq = required.filter((x) => x.done).length;
  return {
    total: required.length, done: doneReq, pct: required.length ? Math.round((doneReq / required.length) * 100) : 100,
    optional: live.filter((x) => x.optional).length, skipped: steps.length - live.length,
    ready, blocked: blocked.map((x) => ({ ...x, waits: (x.needs || []).filter((n) => !doneIds.has(n)).map((n) => steps.find((y) => y.stepId === n)?.title).filter(Boolean) })),
    overdue, minutesLeft: live.filter((x) => !x.done).reduce((a, x) => a + (x.minutes || 0), 0),
    complete: required.length > 0 && doneReq === required.length, daysToAnchor: run.anchor ? daysBetween(today, run.anchor) : null,
  };
}

/** Tick a step (refused while its prerequisites aren't done). → the updated run, or { error } */
export function tickStep(run, stepId, today, done = true) {
  const st = runState(run, today);
  if (done && st.blocked.some((x) => x.stepId === stepId)) return { error: `Waits for: ${st.blocked.find((x) => x.stepId === stepId).waits.join(", ")}` };
  const steps = run.steps.map((x) => (x.stepId === stepId ? { ...x, done, doneOn: done ? today : null } : x));
  const next = { ...run, steps };
  const s2 = runState(next, today);
  return { ...next, status: s2.complete && run.status === "active" ? "done" : run.status === "done" && !s2.complete ? "active" : run.status, completed: s2.complete ? (run.completed || today) : null };
}

/**
 * Procedures your records suggest, each with a reason and an anchor date; skipped when a run for it is already
 * active or finished for the same thing. in: { today, trips, appointments, renewals, assets, people, runs, weekday }
 */
export function suggestSops({ today, trips = [], appointments = [], renewals = [], people = [], runs = [], weekday = 1 } = {}) {
  const out = [];
  const has = (tplId, linkId) => runs.some((r) => !r.archived && (r.tpl === tplId || r.sopTpl === tplId) && r.status !== "cancelled" && (!linkId || (r.links || []).some((l) => l.id === linkId)));
  for (const t of trips.filter((x) => !x.archived && x.status !== "cancelled" && x.start && x.start > today && x.start <= addDays(today, 75))) {
    const intl = t.international || (t.destinations || []).some((d) => d.country && !/^(us|usa|united states)$/i.test(d.country));
    const id = intl ? "intl-travel" : "domestic-travel";
    if (!has(id, t.id)) out.push({ tpl: id, anchor: t.start, why: `${t.name} starts ${t.start}${intl ? " and crosses a border" : ""}`, link: { k: "trip", id: t.id }, conditions: [] });
  }
  for (const a of appointments.filter((x) => !x.archived && x.date && x.date >= today && x.date <= addDays(today, 14) && x.status !== "cancelled")) if (!has("medical-appt", a.id)) out.push({ tpl: "medical-appt", anchor: a.date, why: `${a.title || "An appointment"} on ${a.date}`, link: { k: "appointment", id: a.id }, conditions: [] });
  for (const r of renewals.filter((x) => !x.archived && x.status === "active" && x.due && x.due >= today && x.due <= addDays(today, 45))) {
    const id = r.type === "insurance" ? "insurance" : r.type === "document" ? "doc-renewal" : null;
    if (id && !has(id, r.id)) out.push({ tpl: id, anchor: r.due, why: `${r.title} renews ${r.due}`, link: { k: "renewal", id: r.id }, conditions: [] });
  }
  for (const p of people.filter((x) => !x.archived && /^\d{2}-\d{2}$/.test(String(x.birthday || "").slice(-5)))) {
    const md = String(p.birthday).slice(-5);
    let next = `${today.slice(0, 4)}-${md}`; if (next < today) next = `${Number(today.slice(0, 4)) + 1}-${md}`;
    if (next <= addDays(today, 21) && (p.gifts || []).length && !has("gift", p.id)) out.push({ tpl: "gift", anchor: next, why: `${p.preferred || p.name}'s birthday is ${next}`, link: { k: "person", id: p.id }, conditions: [] });
  }
  const end = (() => { const [y, m] = today.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); })();
  if (daysBetween(today, end) <= 2 && !runs.some((r) => r.tpl === "finance-monthly" && r.anchor === end)) out.push({ tpl: "finance-monthly", anchor: end, why: "It's the end of the month", link: null, conditions: [] });
  if (weekday === 0 && !runs.some((r) => r.tpl === "weekly-reset" && r.anchor === today)) out.push({ tpl: "weekly-reset", anchor: today, why: "It's your reset day", link: null, conditions: [] });
  return out;
}
