/* ──────────────────────────────────────────────────────────────────────────
   Sample records for sample mode — the made-up life shown while there's no
   real log yet, alongside the sample health days (js/store.js).

   They're built in the browser, carry ids starting "demo_", are never sent
   to the server, and leave the moment you save anything real (leaveDemo).
   Nothing here describes the owner: names, amounts and plans are invented.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, weekdayOf } from "./recur.js";
import { SOP_TEMPLATES, startRun } from "./sops.js";

const iso = (k, hhmm = "12:00") => new Date(`${k}T${hhmm}:00`).toISOString();
let n = 0;
const id = (p) => `demo_${p}${(n += 1).toString(36)}`;
const PREP_SAMPLE = ["Two people who can be called, with working numbers", "Medicines and allergies written down", "Copies of ID kept somewhere other than the originals", "Insurance phone numbers saved", "Spare key with someone you trust", "Water and food for three days"];
const stamp = (k) => ({ createdAt: iso(k, "08:00"), updatedAt: iso(k, "08:00"), source: "manual" });

export function demoRecords(lib, today) {
  n = 0;
  const d = (off) => addDays(today, off);
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7));

  /* ── Time ── */
  const tasks = [
    { title: "Renew car registration", due: d(2), priority: "high", category: "Admin" },
    { title: "Draft Q1 hiring plan", due: d(0), dueTime: "15:00", priority: "urgent", category: "Business", estimateMin: 90, leverage: "" },
    { title: "Book dentist cleaning", due: d(-1), priority: "medium", category: "Health" },
    { title: "Reply to accountant", due: d(0), priority: "medium", category: "Business", estimateMin: 15 },
    { title: "Plan weekend hike", due: d(4), category: "Personal" },
    { title: "Weekly inbox zero", due: d(1), recur: { freq: "weekly", interval: 1, days: [5] }, category: "Admin", estimateMin: 30, leverage: "batch" },
    { title: "Reconcile expense receipts", due: d(3), category: "Business", estimateMin: 45, leverage: "delegate" },
    { title: "Try a standing-desk setup", type: "idea", category: "Personal" },
    { title: "Order new running shoes", status: "done", completedAt: iso(d(-1), "18:20"), category: "Health" },
    { title: "Send invoice batch", status: "done", completedAt: iso(d(0), "09:40"), category: "Business" },
    { title: "Capture: podcast idea about delegation", category: "" },
  ].map((t) => ({ id: id("t"), status: "open", type: "task", priority: "none", ...t, ...stamp(d(-3)), subtasks: t.title.startsWith("Draft") ? [{ id: id("s"), title: "Roles and timeline", done: true }, { id: id("s"), title: "Budget", done: false }, { id: id("s"), title: "Interview loop", done: false }] : undefined }));

  const events = [
    { title: "Team stand-up", start: monday, startTime: "09:30", endTime: "09:45", recur: { freq: "weekdays", days: [1, 2, 3, 4, 5] }, category: "Meetings" },
    { title: "Strength training", start: monday, startTime: "07:00", endTime: "08:00", recur: { freq: "weekly", days: [1, 3, 5] }, category: "Exercise" },
    { title: "Client review — Northwind", start: d(0), startTime: "13:00", endTime: "14:00", category: "Meetings", location: "Video call" },
    { title: "Deep work: product strategy", start: d(0), startTime: "10:00", endTime: "12:00", category: "Strategic work" },
    { title: "Dinner with Sam & Priya", start: d(1), startTime: "19:00", endTime: "21:30", category: "Relationships", location: "Osteria Nove" },
    { title: "Quarterly planning offsite", start: d(6), allDay: true, end: d(7), category: "Strategic work" },
    { title: "Haircut", start: d(3), startTime: "17:30", endTime: "18:00", category: "Personal" },
    { title: "Board update call", start: d(2), startTime: "16:00", endTime: "16:45", category: "Meetings", remind: 30 },
    { title: "Dentist check-up", start: d(27), startTime: "10:00", endTime: "10:45", category: "Health" }, // lands during the sample trip
  ].map((e) => ({ id: id("e"), status: "confirmed", ...e, ...stamp(d(-7)) }));

  const entries = [];
  const cats = ["strategic", "operational", "meetings", "admin", "learning"];
  for (let i = -13; i <= 0; i++) {
    const k = d(i);
    const wd = weekdayOf(k);
    if (wd === 0 || wd === 6) {
      entries.push({ start: iso(k, "10:00"), end: iso(k, "11:30"), category: "personal", note: "Errands" });
      continue;
    }
    entries.push({ start: iso(k, "08:30"), end: iso(k, "10:15"), category: "strategic", focus: true, note: "Deep work" });
    entries.push({ start: iso(k, "10:30"), end: iso(k, "11:30"), category: cats[(i + 20) % 5] });
    entries.push({ start: iso(k, "13:00"), end: iso(k, "14:00"), category: "meetings" });
    entries.push({ start: iso(k, "14:15"), end: iso(k, i === 0 ? "15:00" : "16:30"), category: i % 3 ? "operational" : "admin" });
    entries.push({ start: iso(k, "07:00"), end: iso(k, "08:00"), category: "exercise" });
  }
  const timeentrys = entries.map((e) => ({ id: id("te"), ...e, ...stamp(e.start.slice(0, 10)) }));

  const plans = [
    { id: `demo_d-${today}`, date: today, scope: "day", priorities: [{ id: id("p"), title: "Draft Q1 hiring plan" }, { id: id("p"), title: "Client review prep", done: true }, { id: id("p"), title: "30 minutes of reading" }] },
    { id: `demo_w-${monday}`, date: monday, scope: "week", priorities: [{ id: id("p"), title: "Hiring plan to the board" }, { id: id("p"), title: "Two long runs" }, { id: id("p"), title: "Close November books" }] },
  ].map((p) => ({ ...p, ...stamp(d(-1)) }));

  const leverages = [
    { name: "Expense receipt reconciliation", type: "delegate", perWeek: 1, minutes: 75, owner: "Me", delegate: "Bookkeeper", costMonthly: 150, status: "evaluating", importance: "low", strategic: "low", involvement: "none" },
    { name: "Weekly KPI report", type: "automate", perWeek: 1, minutes: 60, owner: "Me", delegate: "Scheduled dashboard", costOnce: 400, status: "in-progress", importance: "medium", strategic: "medium", involvement: "partial" },
    { name: "Approving routine purchase orders", type: "eliminate", perWeek: 5, minutes: 6, owner: "Me", status: "idea", importance: "low", strategic: "low", involvement: "none" },
    { name: "Calendar scheduling back-and-forth", type: "automate", perWeek: 6, minutes: 8, owner: "Me", delegate: "Booking link", status: "done", importance: "low", strategic: "low", involvement: "none" },
  ].map((l) => ({ id: id("lv"), ...l, ...stamp(d(-20)) }));

  /* ── Mind ── */
  const journals = [
    { date: d(0), mode: "morning", answers: [{ id: id("a"), prompt: "What matters most today?", answer: "Getting the hiring plan into a shape I can share." }, { id: id("a"), prompt: "What would make today a good day?", answer: "A focused morning block without Slack." }], tags: ["work"] },
    { date: d(-1), mode: "evening", answers: [{ id: id("a"), prompt: "What went well?", answer: "Long run felt easy; client call went better than expected." }, { id: id("a"), prompt: "What could I improve tomorrow?", answer: "Start the deep work block on time." }], mood: "steady" },
    { date: d(-3), mode: "free", title: "On delegation", body: "Noticing how much of my week goes to small approvals. Most of them don't need me. Worth writing down which ones could move.", tags: ["work", "leverage"] },
  ].map((j) => ({ id: id("j"), ...j, ...stamp(j.date) }));
  const mindfuls = [-6, -5, -3, -2, -1, 0].map((i) => ({ id: id("m"), date: d(i), at: "07:40", minutes: i === -3 ? 15 : 10, kind: "meditation", ...stamp(d(i)) }));
  const topicId = id("tp"), topic2 = id("tp");
  const topics = [
    { id: topicId, name: "Negotiation", kind: "skill", status: "active", progress: 40, description: "Better commercial conversations.", confidence: 50,
      steps: [{ title: "Read Never Split the Difference", done: true }, { title: "Write a BATNA template", done: true }, { title: "Role-play three pricing calls" }, { title: "Use a range on the next proposal" }] },
    { id: topic2, name: "Spanish (A2 → B1)", kind: "course", status: "active", progress: 25, revisitOn: d(-1),
      steps: [{ title: "Finish unit 4: past tenses", done: true }, { title: "Ten conversations with a tutor" }, { title: "Read a short novel" }] },
    { id: id("tp"), name: "Woodworking", kind: "project", status: "someday" },
  ].map((t) => ({ ...t, ...stamp(d(-40)) }));
  const notes = [
    { title: "Anchor with a range, not a number", kind: "takeaway", topicId, body: "Opening with a well-reasoned range gives room without looking soft.", review: true, due: d(0), interval: 3, ease: 2.5, reps: 2 },
    { title: "BATNA before every negotiation", kind: "takeaway", topicId, review: true, due: d(2), interval: 6, ease: 2.5, reps: 3 },
    { title: "Ser vs estar — when does it change meaning?", kind: "question", topicId: topic2, review: true, due: d(-1), interval: 1, ease: 2.3, reps: 1 },
    { title: "Never Split the Difference", kind: "book", topicId, author: "Chris Voss", cite: "Portfolio, 2016", collection: "Negotiation library", summary: "Tactical empathy: label emotions, ask calibrated questions, and treat 'no' as the start of the conversation.", body: "Key ideas I want to use:\n- [[Calibrated questions]] instead of demands\n- [[Anchor with a range, not a number]]\n- Always know my [[BATNA before every negotiation]]", tags: ["negotiation", "books"] },
    { title: "Calibrated questions", kind: "concept", topicId, body: "Open \"how\" and \"what\" questions that make the other side solve your problem.\nExample: \"How am I supposed to do that?\"", related: [], review: true, due: d(4), interval: 8, ease: 2.6, reps: 3, tags: ["negotiation"] },
    { title: "BATNA", kind: "card", topicId, body: "Best alternative to a negotiated agreement: what you'll do if there's no deal.", review: true, due: d(6), interval: 9, ease: 2.6, reps: 3 },
    { title: "Pretérito indefinido", kind: "card", topicId: topic2, body: "Finished actions at a specific time in the past (ayer comí).", review: true, due: d(1), interval: 3, ease: 2.4, reps: 2 },
    { title: "Pretérito imperfecto", kind: "card", topicId: topic2, body: "Ongoing or habitual past actions (cuando era niño, comía…).", review: true, due: d(3), interval: 4, ease: 2.4, reps: 2 },
    { title: "Leverage is mostly about time", kind: "insight", body: "Most of the approvals I do could be rules. See [[On delegation]] and [[Calibrated questions]] for handing work back.", collection: "Work ideas", tags: ["work", "leverage"] },
    { title: "Price on value, not hours", kind: "belief", stance: "Fixed-scope pricing works for production work; hourly only for open-ended consulting.", body: "Revised after the spring campaign: clients preferred a fixed price with a clear change policy.", collection: "Work ideas", confidence: 70, tags: ["work", "pricing"] },
    { title: "A studio that runs without me on Fridays", kind: "idea", body: "What would have to be true? Written [[Price on value, not hours]] rules, a shared calendar, and one ops lead.", collection: "Work ideas" },
  ].map((x) => ({ id: id("n"), ...x, ...stamp(d(-10)) }));
  // related notes by title, resolved to ids once they exist
  { const by = new Map(notes.map((n) => [n.title, n.id])); const cq = notes.find((n) => n.title === "Calibrated questions"); if (cq) cq.related = [by.get("Never Split the Difference"), by.get("BATNA")].filter(Boolean); }
  const studys = [
    { date: d(-20), minutes: 45, topicId: topic2, what: "Unit 4 exercises" }, { date: d(-13), minutes: 30, topicId: topic2, what: "Tutor call" },
    { date: d(-12), minutes: 60, topicId, what: "Read chapters 3–5" }, { date: d(-6), minutes: 40, topicId: topic2, what: "Past tenses drill" },
    { date: d(-5), minutes: 25, topicId, what: "Wrote the BATNA template" }, { date: d(-2), minutes: 35, topicId: topic2, what: "Podcast + shadowing" },
  ].map((x) => ({ id: id("sy"), ...x, ...stamp(x.date) }));
  const decisions = [
    { title: "Hire an operations lead before a second salesperson", date: d(-21), area: "professional", context: "Ops work is eating founder time; pipeline is healthy.", options: ["Ops lead first", "Salesperson first", "Contractors for both"], chosen: "Ops lead first",
      criteria: [{ name: "Time it frees up", weight: 5, kind: "objective" }, { name: "Cost this year", weight: 3, kind: "objective" }, { name: "Revenue upside", weight: 4, kind: "objective" }, { name: "How it feels", weight: 2, kind: "subjective" }],
      scores: [["Ops lead first", "Time it frees up", 5], ["Ops lead first", "Cost this year", 3], ["Ops lead first", "Revenue upside", 3], ["Ops lead first", "How it feels", 4], ["Salesperson first", "Time it frees up", 1], ["Salesperson first", "Cost this year", 3], ["Salesperson first", "Revenue upside", 5], ["Salesperson first", "How it feels", 3], ["Contractors for both", "Time it frees up", 3], ["Contractors for both", "Cost this year", 4], ["Contractors for both", "Revenue upside", 3]].map(([option, criterion, score]) => ({ option, criterion, score })),
      uncertainty: "Whether a good ops lead is available this quarter.", sources: ["Notes from the founder peer group, November"], expected: "Reclaim 8–10 hours a week within two months.", risks: "Slower revenue growth this quarter.", confidence: 70, reviewOn: d(40), status: "open" },
    { title: "Switch to a 4-day training split", date: d(-60), area: "health", chosen: "Mon/Wed/Fri/Sat", expected: "Better recovery, same progress.", confidence: 60, reviewOn: d(-5), status: "open" },
  ].map((x) => ({ id: id("dc"), ...x, ...stamp(x.date) }));
  // Sprint 10: values, boundaries, rules and lessons (Reflections)
  const principles = [
    { kind: "value", text: "Time with the people I love", why: "It's what I remember from every good year." },
    { kind: "value", text: "Making things with care" },
    { kind: "boundary", text: "No work email after 8 PM" },
    { kind: "rule", text: "Sleep on any purchase over $500" },
    { kind: "lesson", text: "Consistency beats intensity", from: "Training for the half marathon", date: d(-200) },
  ].map((x) => ({ id: id("pr"), ...x, ...stamp(d(-100)) }));

  /* ── Lifestyle ── */
  const chore = (title, area, recur, extra = {}) => ({ id: id("c"), title, area, recur, ...extra, ...stamp(d(-45)), startOn: d(-45) });
  const chores = [
    chore("Dishes & counters reset", "Kitchen", { freq: "daily", interval: 1 }, { done: [d(-2), d(-1)], minutes: 10 }),
    chore("Make the bed", "Bedroom", { freq: "daily", interval: 1 }, { done: [d(-1), d(0)], minutes: 2 }),
    chore("Clean bathroom", "Bathroom", { freq: "weekly", interval: 1, days: [6] }, { done: [d(-8)], minutes: 30 }),
    chore("Vacuum & mop floors", "Floors", { freq: "weekly", interval: 1, days: [0] }, { done: [d(-7)], minutes: 40 }),
    chore("Change sheets", "Bedroom", { freq: "every", interval: 10, after: true }, { done: [d(-12)], minutes: 15 }),
    chore("Wipe fridge, toss old food", "Kitchen", { freq: "weekly", interval: 1, days: [4] }, { done: [d(-6)] }),
    chore("Descale kettle", "Kitchen", { freq: "monthly", interval: 1, day: 1 }, { done: [d(-29)] }),
    chore("Deep clean oven", "Kitchen", { freq: "months", months: [3, 9], day: 15 }, { optional: true }),
    chore("Water plants", "Living room", { freq: "every", interval: 4, after: true }, { done: [d(-3)] }),
    chore("Declutter storage closet", "Storage", null, { due: d(5) }),
  ];
  const assets = [
    { name: "Dishwasher", category: "appliance", area: "Kitchen", brand: "Bosch", purchased: d(-700), warrantyUntil: d(30), tasks: [{ id: id("at"), title: "Clean filter", everyDays: 30, last: d(-34) }] },
    { name: "HVAC system", category: "system", area: "General", tasks: [{ id: id("at"), title: "Replace air filter", everyDays: 90, last: d(-80) }], service: [{ id: id("sv"), date: d(-200), what: "Annual service", cost: 140, by: "CoolAir" }] },
    { name: "Road bike", category: "equipment", area: "Storage", purchased: d(-900), tasks: [{ id: id("at"), title: "Chain clean & lube", everyDays: 21, last: d(-10) }] },
    // Sprint 10: a vehicle with readings, fill-ups and service (distance-based maintenance)
    { name: "Hatchback", category: "vehicle", brand: "Sample Motors", model: "Compact", plate: "SAMPLE1", distUnit: "mi", volUnit: "gal", purchased: d(-900), regDue: d(48), insDue: d(75), insurer: "Sample Insurance",
      odometer: [{ id: id("od"), date: d(-120), reading: 31200 }, { id: id("od"), date: d(-2), reading: 34650 }],
      fuel: [{ id: id("fu"), date: d(-60), cost: 82.4, volume: 24.1, odometer: 32900 }, { id: id("fu"), date: d(-31), cost: 79.9, volume: 23.6, odometer: 33760 }, { id: id("fu"), date: d(-5), cost: 84.1, volume: 24.0, odometer: 34590 }],
      tasks: [{ id: id("at"), title: "Oil change", everyDist: 5000, lastOdo: 30500 }, { id: id("at"), title: "Tyre rotation", everyDist: 7500, lastOdo: 28000 }, { id: id("at"), title: "Wiper blades", everyDays: 365, last: d(-300) }],
      service: [{ id: id("sv"), date: d(-130), what: "Oil change and inspection", cost: 89, by: "Sample Garage", odometer: 30500 }] },
    { name: "Sofa", category: "furniture", area: "Living room", purchased: d(-500), price: 1400 },
  ].map((a) => ({ id: id("as"), ...a, ...stamp(d(-100)) }));
  const supplys = [
    { name: "Dish soap", category: "Kitchen", area: "Kitchen", status: "low", everyDays: 45, purchased: d(-40) },
    { name: "Paper towels", category: "Kitchen", area: "Kitchen", status: "ok", everyDays: 30, purchased: d(-8) },
    { name: "Laundry detergent", category: "Laundry", status: "out", onList: true },
    { name: "Trash bags", category: "General", status: "ok", everyDays: 60, purchased: d(-20) },
    { name: "Coffee beans", category: "Kitchen", status: "low", onList: true, preferred: "Medium roast, whole bean" },
  ].map((x) => ({ id: id("su"), ...x, ...stamp(d(-50)) }));
  const renewals = [
    { title: "Car insurance", type: "insurance", due: d(18), remindDays: 21, recur: { freq: "yearly", interval: 1 }, provider: "Sample Mutual", cost: 1140 },
    { title: "Passport", type: "document", due: d(410), remindDays: 180, reference: "ends …42" },
    { title: "Gym membership", type: "membership", due: d(9), recur: { freq: "monthly", interval: 1 }, cost: 65 },
    { title: "Annual physical", type: "appointment", due: d(25), remindDays: 7 },
  ].map((x) => ({ id: id("rn"), status: "active", ...x, ...stamp(d(-90)) }));
  const checklists = [{ id: id("cl"), title: "Weekly reset", items: [{ id: id("ci"), text: "Review calendar", done: true }, { id: id("ci"), text: "Plan meals" }, { id: id("ci"), text: "Clear desk" }], ...stamp(d(-30)) }];
  const people = [
    { name: "Sam Rivera", relation: "Friend", birthday: d(12).slice(5), gifts: ["Coffee subscription", "Climbing day pass"], favorite: true,
      relations: [{ type: "best friend", since: "2016-09-01" }], circles: ["College", "Climbing"], pronouns: "he/him", location: "Oakland", tz: "America/Los_Angeles", work: "Product designer at a small studio",
      howMet: "Freshman-year roommates", metOn: "2014-09-01", hobbies: ["Climbing", "Film photography"], movies: ["Arrival", "Past Lives"], music: ["Khruangbin"], restaurants: ["Osteria Nove"], drinks: ["Flat white"],
      questions: [{ id: id("q"), text: "How did the gallery submission go?", on: d(-9) }], updates: [{ id: id("u"), text: "Applying to a photography residency in spring", on: d(-9) }],
      promises: [{ id: id("pr"), text: "Send him the Lisbon itinerary", due: d(2) }], plans: [{ id: id("pl"), text: "Bouldering at the new gym", date: d(6) }], contactEvery: 14, prefMethod: "text", topics: ["Photography", "Climbing trips"] },
    { name: "Priya Shah", relation: "Friend", birthday: "07-14", relations: [{ type: "friend", since: "2019-03-01" }, { type: "colleague", since: "2019-03-01", until: "2023-08-31", note: "Same team at the agency" }], circles: ["Work", "Book club"],
      pronouns: "she/her", preferred: "Priya", languages: ["English", "Gujarati"], books: ["Tomorrow, and Tomorrow, and Tomorrow"], foods: ["Dosa"], diet: "Vegetarian", hobbies: ["Climbing", "Pottery"],
      remember: [{ id: id("r"), text: "Her sister's wedding is in June", on: d(-30) }], contactEvery: 30, ties: [] },
    { name: "Mom", relation: "Family", birthday: d(40).slice(5), anniversary: "06-02", notes: "Loves gardening books.", relations: [{ type: "family" }], circles: ["Family"], prefMethod: "call", prefTimes: "Sunday mornings", contactEvery: 7,
      hobbies: ["Gardening"], books: ["Gardening books"], gifts: ["A new trowel set", "Seed subscription"], updates: [{ id: id("u"), text: "Planting the spring vegetable bed", on: d(-3) }] },
  ].map((x) => ({ id: id("pp"), ...x, ...stamp(d(-200)) }));
  const [sam, priya] = people.map((p) => p.id);
  people[1].ties = [{ id: id("ti"), person: sam, rel: "climbing partner" }];
  const interactions = [
    { date: d(-9), type: "meal", people: [sam], title: "Dinner at Osteria Nove", place: "Osteria Nove", notes: "He's applying to a residency; wants feedback on his portfolio.", highlight: true },
    { date: d(-3), type: "call", people: [people[2].id], title: "Sunday call", notes: "Garden plans; she asked about the Lisbon trip." },
    { date: d(-21), type: "outing", people: [sam, priya], title: "Bouldering and tacos", place: "Mission Cliffs" },
    { date: d(-60), type: "gift", people: [priya], title: "Her birthday", gift: { dir: "given", item: "Pottery class voucher" } },
  ].map((x) => ({ id: id("ix"), ...x, ...stamp(x.date) }));
  const trips = [
    { name: "Lisbon & Sintra", destination: "Lisbon, Portugal", destinations: [{ id: id("ds"), name: "Lisbon", city: "Lisbon", country: "Portugal", tz: "Europe/Lisbon" }, { id: id("ds"), name: "Sintra", city: "Sintra", country: "Portugal" }],
      start: d(24), end: d(29), status: "booked", purpose: "leisure", budget: 5200, budgetPersonal: 2400, currency: "USD", homeTz: "America/Los_Angeles", destTz: "Europe/Lisbon", with: [sam, priya], tags: ["food", "walking"], migratedAt: iso(d(-30), "09:00"),
      itinerary: [
        { id: id("it"), date: d(25), time: "10:00", end: "12:30", title: "Alfama walking tour", kind: "activity", status: "confirmed", cost: 45, currency: "EUR" },
        { id: id("it"), date: d(25), time: "13:00", end: "14:30", title: "Lunch at the market hall", kind: "meal", status: "planned" },
        { id: id("it"), date: d(26), time: "09:30", end: "17:00", title: "Day trip to Sintra", kind: "activity", status: "planned", priority: "high" },
        { id: id("it"), date: d(27), time: "16:00", end: "18:00", title: "Tile museum", kind: "activity", status: "tentative" },
        { id: id("it"), date: d(27), time: "17:00", end: "18:30", title: "Sunset viewpoint (backup)", kind: "free", alt: true },
        { id: id("it"), title: "Fado night", kind: "idea" }, { id: id("it"), title: "Cascais beach afternoon", kind: "idea" },
      ],
      packing: [
        { id: id("pk"), text: "Passport", group: "Essential documents", done: true, who: "me" }, { id: id("pk"), text: "Plug adapter", group: "Electronics", qty: 2 },
        { id: id("pk"), text: "Phone charger", group: "Electronics", done: true }, { id: id("pk"), text: "Walking shoes", group: "Clothing", done: true },
        { id: id("pk"), text: "Light jacket", group: "Clothing" }, { id: id("pk"), text: "Socks", group: "Clothing", qty: 6, done: true }, { id: id("pk"), text: "Sunscreen", group: "Toiletries" },
        { id: id("pk"), text: "Toothbrush", group: "Toiletries", done: true }, { id: id("pk"), text: "Vitamins", group: "Health and supplements" }, { id: id("pk"), text: "Passport", group: "Essential documents", who: sam },
      ],
      prep: [
        { id: id("pr"), title: "Book flights", cat: "Bookings", auto: "book:flight", priority: "high", due: d(-36) }, { id: id("pr"), title: "Book accommodation", cat: "Bookings", auto: "book:lodging", priority: "high", due: d(-21) },
        { id: id("pr"), title: "Check passport validity", cat: "Documents", auto: "passport", due: d(-66) }, { id: id("pr"), title: "Travel insurance", cat: "Documents", due: d(-6), done: true, doneOn: d(-8) },
        { id: id("pr"), title: "Arrange work coverage", cat: "Work", due: d(10) }, { id: id("pr"), title: "Confirm all reservations", cat: "Bookings", auto: "confirm", due: d(17) },
        { id: id("pr"), title: "Download boarding passes", cat: "Documents", auto: "boarding", due: d(23) }, { id: id("pr"), title: "Finish packing", cat: "Packing", auto: "pack", due: d(23) },
      ] },
    { name: "Colorado ski week", destination: "Colorado", destinations: [{ id: id("ds"), name: "Breckenridge", city: "Breckenridge", region: "Colorado", country: "United States" }], start: d(-50), end: d(-46), status: "done", purpose: "adventure", budget: 2500, currency: "USD", with: [sam], migratedAt: iso(d(-60), "09:00"),
      memories: "Best snow in years. Next time: book the lesson earlier.", wouldReturn: "yes", lessons: "Rent gear near the lifts, not in town.",
      highlights: [{ id: id("hl"), title: "First run of the day on fresh powder", kind: "moment", rating: 5 }, { id: id("hl"), title: "Mountain chili at the lodge", kind: "food", rating: 4 }] },
    { name: "Japan in spring", destination: "Japan", destinations: [{ id: id("ds"), name: "Kyoto", city: "Kyoto", country: "Japan" }, { id: id("ds"), name: "Tokyo", city: "Tokyo", country: "Japan" }], status: "idea", currency: "USD", migratedAt: iso(d(-10), "09:00") },
    // Sprint 10: a trip that's coming up with nothing booked yet: options being weighed, suggestions to prepare
    { name: "Athens & Naxos", destination: "Athens, Greece", destinations: [{ id: id("ds"), name: "Athens", city: "Athens", country: "Greece", tz: "Europe/Athens" }, { id: id("ds"), name: "Naxos", city: "Naxos", country: "Greece", tz: "Europe/Athens" }],
      start: d(11), end: d(16), status: "planned", purpose: "leisure", currency: "USD", homeTz: "America/Los_Angeles", destTz: "Europe/Athens",
      options: [
        { id: id("op"), kind: "stay", name: "Flat near the Acropolis", price: 540, currency: "EUR", nights: 3, pros: "Walk to everything", cons: "Fourth floor, no lift" },
        { id: id("op"), kind: "stay", name: "Hotel in Koukaki", price: 610, currency: "USD", nights: 3, pros: "Breakfast, late checkout", picked: true },
        { id: id("op"), kind: "other", name: "Ferry Piraeus → Naxos", price: 80, currency: "EUR", note: "Morning or afternoon sailing" },
      ] },
  ].map((x) => ({ id: id("tr"), ...x, ...stamp(d(-60)) }));
  const [lis, ski] = trips.map((t) => t.id);
  const at = (off, hm) => `${d(off)}T${hm}`;
  const reservations = [
    { tripId: lis, type: "flight", name: "SFO ⇄ LIS", provider: "Sample Air", status: "confirmed", payment: "paid", confirmation: "DMO4KQ", travelers: ["me", sam, priya], actual: 2580, estimate: 2700, currency: "USD", paidBy: "me", split: { mode: "equal", among: ["me", sam, priya] }, carryOn: "1 × 10 kg", checked: "1 × 23 kg", bookedOn: d(-40),
      segments: [
        { id: id("sg"), carrier: "SA", number: "112", from: "SFO", fromName: "San Francisco", to: "EWR", dep: at(23, "21:50"), depTz: "America/Los_Angeles", arr: at(24, "06:20"), arrTz: "America/New_York", dir: "out", seat: "22A", cabin: "Economy" },
        { id: id("sg"), carrier: "SA", number: "208", from: "EWR", fromName: "Newark", to: "LIS", toName: "Lisbon", dep: at(24, "07:40"), depTz: "America/New_York", arr: at(24, "19:30"), arrTz: "Europe/Lisbon", dir: "connect", seat: "31C", cabin: "Economy" },
        { id: id("sg"), carrier: "SA", number: "209", from: "LIS", fromName: "Lisbon", to: "SFO", toName: "San Francisco", dep: at(29, "12:15"), depTz: "Europe/Lisbon", arr: at(29, "16:05"), arrTz: "America/Los_Angeles", dir: "return", seat: "30A", cabin: "Economy" },
      ] },
    { tripId: lis, type: "lodging", name: "Apartment in Príncipe Real", provider: "Sample Stays", subtype: "rental", status: "confirmed", payment: "deposit", confirmation: "HM8812", travelers: ["me", sam, priya], estimate: 1350, currency: "EUR", paidBy: "me", split: { mode: "equal", among: ["me", sam, priya] },
      start: at(24, "16:00"), startTz: "Europe/Lisbon", end: at(28, "11:00"), endTz: "Europe/Lisbon", checkIn: "16:00", checkOut: "11:00", guests: 3, rooms: "2 bedrooms", beds: "1 queen, 2 singles", rating: 9.2, reviews: 418, cancelBy: d(14), cancelPolicy: "Full refund until 10 days before check-in.", payments: [{ id: id("py"), date: d(-35), amount: 400, kind: "deposit" }], location: "Rua da Escola Politécnica (sample)" },
    { tripId: lis, type: "lodging", name: "Hotel by the river", provider: "Sample Hotels", status: "tentative", payment: "unpaid", travelers: ["me", sam, priya], estimate: 260, currency: "EUR", start: at(28, "15:00"), end: at(29, "10:00"), startTz: "Europe/Lisbon", endTz: "Europe/Lisbon", cancelBy: d(20) },
    { tripId: lis, type: "car", name: "Compact car for Sintra", provider: "Sample Rentals", status: "confirmed", payment: "unpaid", travelers: ["me", sam], drivers: ["me", sam], estimate: 120, currency: "EUR", vehicleClass: "Compact, manual", start: at(26, "08:30"), end: at(27, "09:00"), startTz: "Europe/Lisbon", endTz: "Europe/Lisbon", fuel: "Full to full", mileage: "Unlimited" },
    { tripId: lis, type: "dining", name: "Dinner in Bairro Alto", venue: "Sample Taberna", status: "confirmed", payment: "unpaid", travelers: ["me", sam, priya], start: at(25, "20:30"), startTz: "Europe/Lisbon", confirmation: "T-2291" },
    { tripId: ski, type: "lodging", name: "Slope-side condo", status: "confirmed", payment: "paid", travelers: ["me", sam], actual: 1240, currency: "USD", paidBy: "me", split: { mode: "equal", among: ["me", sam] }, start: `${d(-50)}T16:00`, end: `${d(-46)}T10:00` },
  ].map((x) => ({ id: id("re"), ...x, ...stamp(d(-40)) }));
  const expenses = [
    { tripId: lis, title: "Airport train tickets", category: "Public transport", estimate: 30, currency: "EUR", paidBy: "me", paid: "planned", split: { mode: "equal", among: ["me", sam, priya] }, date: d(24) },
    { tripId: lis, title: "Travel insurance", category: "Insurance", actual: 96, currency: "USD", paidBy: "me", split: { mode: "payer", among: ["me"] }, date: d(-8) },
    { tripId: lis, title: "Sintra palace tickets", category: "Tickets", actual: 75, currency: "USD", paidBy: sam, split: { mode: "equal", among: ["me", sam, priya] }, date: d(-5) },
    { tripId: ski, title: "Lift passes", category: "Activities", actual: 640, currency: "USD", paidBy: sam, split: { mode: "equal", among: ["me", sam] }, date: d(-50) },
    { tripId: ski, title: "Groceries", category: "Food and drinks", actual: 180, currency: "USD", paidBy: "me", split: { mode: "percent", among: ["me", sam], percents: { me: 60, [sam]: 40 } }, date: d(-49) },
  ].map((x) => ({ id: id("ex"), ...x, ...stamp(d(-10)) }));
  const peers = [
    { date: d(-20), person: priya, dir: "received", amount: 500, currency: "USD", platform: "venmo", purpose: "reimbursement", status: "completed", tripId: lis, note: "Flights, part 1" },
    { date: d(-44), person: sam, dir: "received", amount: 300, currency: "USD", platform: "zelle", purpose: "reimbursement", status: "completed", tripId: ski, note: "Condo" },
  ].map((x) => ({ id: id("pe"), ...x, ...stamp(d(-20)) }));
  const places = [
    { name: "Kyoto", category: "city", country: "Japan", status: "wishlist" }, { name: "Patagonia", category: "other", status: "wishlist" }, { name: "Amalfi Coast", category: "other", country: "Italy", status: "wishlist" },
    { name: "Breckenridge", category: "city", country: "United States", status: "favorite", verified: true, tripIds: [ski] }, { name: "Mexico", category: "country", status: "visited" },
    { name: "Miradouro da Graça", category: "sight", city: "Lisbon", country: "Portugal", status: "saved", tripIds: [lis] },
    // Sprint 11 §9: everyday places for the library (invented names; coordinates placed around one city)
    { name: "Lakeside Climbing Gym", category: "gym", city: "Oakland", address: "Lakeshore", lat: 37.8087, lng: -122.26, status: "favorite", rating: 4, price: 2, occasions: ["Catch-up", "Weekend"], favItems: ["Bouldering wall", "Thursday social climb"], visited: [d(-3), d(-10)], visits: [{ date: d(-3), people: [sam] }, { date: d(-10), people: [sam, priya], note: "Priya's first time" }] },
    { name: "Redwood Ridge Park", category: "park", city: "Oakland", address: "The hills", lat: 37.8105, lng: -122.17, status: "visited", rating: 5, occasions: ["Outdoors", "Weekend", "Solo"], favItems: ["Stream trail loop"], visited: [d(-17)], visits: [{ date: d(-17), note: "Loop in 2 hours" }] },
    { name: "City Art Museum", category: "museum", city: "Oakland", address: "Downtown", lat: 37.7986, lng: -122.264, status: "wishlist", price: 2, occasions: ["Rainy day"] },
    { name: "Quiet Pages Café", category: "study", city: "Oakland", address: "Rockridge", lat: 37.833, lng: -122.263, status: "visited", rating: 4, price: 1, occasions: ["Work session", "Solo"], favItems: ["Oat flat white"], visited: [d(-6)], visits: [{ date: d(-6), cost: 7 }] },
    { name: "Blue Room", category: "venue", city: "Oakland", address: "Uptown", lat: 37.8044, lng: -122.2712, status: "visited", rating: 5, price: 2, occasions: ["Late", "Catch-up"], visited: [d(-150)], visits: [{ date: d(-150), people: [sam] }] },
    { name: "Coffee & Co", category: "cafe", city: "Oakland", address: "Temescal", lat: 37.838, lng: -122.262, status: "visited", occasions: ["Work session", "Quick bite"] },
  ].map((x) => ({ id: id("pl"), ...x, ...stamp(d(-90)) }));
  const experiences = [
    { title: "Sunrise hike at the reservoir", kind: "activity", status: "planned", date: d(5) },
    { title: "Try the new tasting menu downtown", kind: "date", status: "someday", cost: 220 },
    { title: "See the northern lights", kind: "bucket", status: "someday" },
    { title: "Cooking class with friends", kind: "memory", status: "done", date: d(-30), notes: "Handmade pasta — do it again.", category: "friendship", people: [sam, priya], favorite: true, highlight: true, place: "Little Kitchen School" },
    // Sprint 10: a few more memories so the life archive has years to revisit
    { title: "First half marathon", kind: "memory", status: "done", date: d(-220), category: "achievement", place: "Riverside", highlight: true },
    { title: "Jazz night at the Blue Room", kind: "memory", status: "done", date: d(-150), category: "concert", people: [sam], place: "Blue Room" },
    { title: "Mom's 60th birthday dinner", kind: "memory", status: "done", date: d(-400), category: "celebration", people: [people[2].id], place: "Osteria Nove", favorite: true, highlight: true },
    { title: "Learned to surf (mostly)", kind: "memory", status: "done", date: d(-520), endDate: d(-518), category: "first", place: "Half Moon Bay" },
  ].map((x) => ({ id: id("ex"), ...x, ...stamp(d(-80)) }));

  /* ── Wealth ── */
  const chk = id("ac"), sav = id("ac"), card = id("ac"), inv = id("ac"), ret = id("ac"), loan = id("ac");
  const bal = (series) => series.map(([off, amount]) => ({ id: id("b"), date: d(off), amount, source: "manual" }));
  const accounts = [
    { id: chk, name: "Everyday checking", type: "checking", institution: "Sample Bank", liquid: true, balances: bal([[-150, 5200], [-120, 6100], [-90, 5800], [-60, 6400], [-30, 6900], [0, 7350]]) },
    { id: sav, name: "High-yield savings", type: "savings", institution: "Sample Bank", liquid: true, balances: bal([[-150, 18000], [-120, 19200], [-90, 20500], [-60, 21600], [-30, 22800], [0, 24100]]) },
    { id: card, name: "Rewards card", type: "credit", institution: "Sample Card Co.", last4: "4242", limit: 8000, apr: 23.99, dueDay: 25, minPay: 40, autopay: "statement", annualFee: 95, feeMonth: 3, rewardsProgram: "Sample Points", balances: bal([[-60, -1450], [-30, -1890], [0, -1320]]), statements: [{ id: id("st"), close: d(-35), balance: 1890, min: 40, due: d(-10), paid: 1890, interest: 0 }, { id: id("st"), close: d(-5), balance: 1320, min: 40, due: d(20) }],
      // Sprint 11 §11: the card's credits (invented), with what's been used
      benefits: [{ id: id("cb"), name: "Travel credit", value: 100, period: "annual", resetMonth: 1, uses: [{ id: id("cu"), date: d(-12), amount: 64, note: "Lisbon flights seat fees" }] }, { id: id("cb"), name: "Streaming credit", value: 10, period: "monthly", uses: [{ id: id("cu"), date: d(-3), amount: 10 }] }, { id: id("cb"), name: "Airport lounge passes", period: "once", expires: d(150), note: "Two visits" }] },
    { id: id("ac"), name: "Our apartment's car", type: "asset", subtype: "vehicle", ownership: 50, acquired: d(-900), cost: 26000, valueSource: "Your estimate from listings", balances: bal([[-80, 19500]]) },
    { id: inv, name: "Brokerage", type: "investment", institution: "Sample Invest", balances: bal([[-150, 41000], [-90, 43800], [-30, 45200], [0, 46900]]) },
    { id: ret, name: "Retirement (401k)", type: "retirement", institution: "Sample Invest", balances: bal([[-150, 88000], [-90, 92500], [-30, 95600], [0, 98200]]) },
    { id: loan, name: "Car loan", type: "loan", institution: "Sample Auto", balances: bal([[-150, -16400], [-90, -15100], [-30, -13800], [0, -13150]]) },
  ].map((a) => ({ currency: "USD", ...a, ...stamp(d(-160)) }));
  const tx = [];
  const spendCats = [["Groceries", -86, "Fresh Market"], ["Dining", -42, "Corner Bistro"], ["Transport", -18, "Rideshare"], ["Shopping", -64, "Online store"], ["Groceries", -54, "Fresh Market"], ["Dining", -27, "Coffee & Co"], ["Entertainment", -15, "Streaming"]];
  for (let i = -58; i <= 0; i += 1) {
    const k = d(i);
    if (i % 2 === 0) { const [cat, amt, m] = spendCats[(i + 70) % spendCats.length]; tx.push({ date: k, amount: amt - ((i * 7) % 11), kind: "expense", category: cat, merchant: m, accountId: card, ...(m === "Coffee & Co" ? { tags: ["work"] } : {}) }); }
    if (k.endsWith("-01")) { tx.push({ date: k, amount: -2100, kind: "expense", category: "Housing", merchant: "Rent", accountId: chk }); tx.push({ date: k, amount: -65, kind: "expense", category: "Subscriptions", merchant: "Gym", accountId: card }); }
    if (k.endsWith("-15") || k.endsWith("-01")) tx.push({ date: k, amount: 4200, kind: "income", category: "Owner pay", merchant: "Sample Studio LLC", accountId: chk });
    if (k.endsWith("-20")) { tx.push({ date: k, amount: -1500, kind: "payment", category: "Card payment", merchant: "Rewards card", accountId: chk, toAccountId: card }); tx.push({ date: k, amount: -1000, kind: "transfer", category: "Savings", merchant: "To savings", accountId: chk, toAccountId: sav }); }
    if (k.endsWith("-08")) tx.push({ date: k, amount: -140, kind: "expense", category: "Utilities", merchant: "City Power", accountId: chk });
  }
  tx.push({ date: d(-12), amount: -640, kind: "expense", category: "Travel", merchant: "Airline", accountId: card, exceptional: true, note: "Lisbon flights", tripId: lis, tags: ["vacation"] });
  tx.push({ date: d(-33), amount: 1800, kind: "income", category: "Freelance", merchant: "Sample client", accountId: chk, scope: "business" }, { date: d(-31), amount: -240, kind: "expense", category: "Software", merchant: "Design tools", accountId: card, scope: "business" });
  // Sprint 11 §10: the refund for the sample returned headphones has arrived (the Cases page offers to link it)
  tx.push({ date: d(-1), amount: 129, kind: "refund", category: "Shopping", merchant: "Online store refund", accountId: card });
  const txns = tx.map((t) => ({ id: id("x"), ...t, ...stamp(t.date) }));
  const bills = [
    { name: "Rent", amount: 2100, kind: "bill", due: nextDom(today, 1), recur: { freq: "monthly", interval: 1, day: 1 }, category: "Housing", accountId: chk, autopay: true },
    { name: "Electricity", amount: 140, kind: "bill", due: nextDom(today, 8), recur: { freq: "monthly", interval: 1, day: 8 }, category: "Utilities", accountId: chk },
    { name: "Streaming bundle", amount: 17.99, kind: "subscription", due: nextDom(today, 12), recur: { freq: "monthly", interval: 1, day: 12 }, category: "Video", accountId: card, autopay: true, sharedWith: [people[1].id], sharePct: 50, prices: [{ id: id("pr"), date: d(-400), amount: 15 }, { id: id("pr"), date: d(-20), amount: 17.99 }], cancelUrl: "https://example.com/account/cancel", started: d(-700) },
    { name: "Music plus", amount: 10.99, kind: "subscription", due: nextDom(today, 3), recur: { freq: "monthly", interval: 1 }, category: "Music", accountId: card },
    { name: "Cloud drive", amount: 99.99, kind: "subscription", due: d(24), renewsOn: d(24), noticeDays: 7, recur: { freq: "yearly", interval: 1 }, category: "Cloud storage", accountId: card, scope: "business", alternatives: "The storage included with the design tools plan" },
    { name: "FilmBox", amount: 8.99, kind: "subscription", status: "trial", trialEnds: d(5), due: d(5), recur: { freq: "monthly", interval: 1 }, category: "Video", accountId: card },
    { name: "Old gym", amount: 45, kind: "subscription", status: "cancelled", due: d(-60), recur: { freq: "monthly", interval: 1 }, category: "Fitness", cancelledOn: d(-60) },
    { name: "Car loan payment", amount: 410, kind: "debt", due: nextDom(today, 20), recur: { freq: "monthly", interval: 1, day: 20 }, category: "Transport", accountId: chk, autopay: true },
  ].map((b) => ({ id: id("bl"), status: "active", ...b, ...stamp(d(-100)) }));
  const fgoals = [
    { name: "Emergency reserve (6 months)", kind: "emergency", target: 30000, accountId: sav, status: "active", monthly: 1000 },
    { name: "Lisbon trip", kind: "purchase", target: 1800, deadline: d(20), contributions: [{ id: id("fc"), date: d(-40), amount: 600 }, { id: id("fc"), date: d(-10), amount: 600 }], status: "active" },
  ].map((g) => ({ id: id("fg"), ...g, ...stamp(d(-120)) }));
  const loans = [
    { name: "Car help for Sam", dir: "lent", type: "informal", person: people[0].id, principal: 3000, currency: "USD", method: "zero", rateType: "none", start: d(-150), payment: 250, firstDue: d(-120), perYear: 12, status: "active",
      events: [{ id: id("le"), date: d(-119), type: "payment", amount: 250, note: "Venmo" }, { id: id("le"), date: d(-90), type: "payment", amount: 250 }, { id: id("le"), date: d(-58), type: "payment", amount: 100, note: "Partial: rest next month" }] },
    { name: "Car loan", dir: "borrowed", type: "vehicle", counterparty: "Sample Auto", principal: 18000, currency: "USD", ratePct: 5.9, rateType: "fixed", method: "amortizing", start: d(-540), payment: 410, firstDue: d(-510), perYear: 12, n: 48, status: "active", accountId: loan,
      events: Array.from({ length: 17 }, (_, i) => ({ id: id("le"), date: d(-510 + i * 30), type: "payment", amount: 410 })) },
    { name: "Laptop for Priya", dir: "lent", type: "personal", person: people[1].id, principal: 1200, premium: 60, currency: "USD", method: "zero", rateType: "none", start: d(-70), graceDays: 5, lateFee: 20, status: "active",
      custom: [{ id: id("cp"), date: d(-40), amount: 420, note: "After the first paycheck" }, { id: id("cp"), date: d(-10), amount: 420 }, { id: id("cp"), date: d(20), amount: 420, note: "Last one" }],
      events: [{ id: id("le"), date: d(-39), type: "payment", amount: 420, note: "Venmo" }, { id: id("le"), date: d(-3), type: "payment", amount: 200 }],
      noncash: [{ id: id("nc"), text: "Keep the old laptop for parts", done: true }, { id: id("nc"), text: "Set up the new one together", due: d(6) }],
      amendments: [{ id: id("am"), date: d(-45), change: "Second payment moved from the 1st to mid-month", note: "Her pay date changed" }] },
  ].map((x) => ({ id: id("ln"), ...x, ...stamp(d(-150)) }));
  const loyaltys = [{ id: id("ly"), program: "Sample Points", type: "points", accountId: card, valuePer: 1, valueSource: "Statement credit rate", balances: [{ id: id("lb"), date: d(-35), amount: 41200 }, { id: id("lb"), date: d(-5), amount: 43850 }] }].map((x) => ({ ...x, ...stamp(d(-60)) }));
  const bizmetrics = [
    { period: d(-60).slice(0, 8) + "01", metric: "revenue", value: 48000, label: "Monthly revenue", source: "Sample monthly report" },
    { period: d(-30).slice(0, 8) + "01", metric: "revenue", value: 52500, label: "Monthly revenue", source: "Sample monthly report" },
    { period: d(-30).slice(0, 8) + "01", metric: "owner-pay", value: 8400, label: "Owner pay", source: "Sample payroll" },
  ].map((b) => ({ id: id("bz"), ...b, ...stamp(d(-30)) }));

  /* ── Goals ── */
  const g1 = id("g"), g2 = id("g"), g3 = id("g"), g4 = id("g");
  const goals = [
    { id: g1, title: "Reach a healthy, sustainable weight", area: "health", horizon: "year", measure: "linked", link: "weight", unit: "lb", startValue: 185, targetValue: 165, start: d(-120), target: d(240), priority: "high", motivation: "Energy for the next decade." },
    { id: g2, title: "Fully funded emergency reserve", area: "wealth", horizon: "year", measure: "linked", link: "savings", start: d(-120), target: d(200), priority: "high" },
    { id: g3, title: "Read 24 books this year", area: "mind", horizon: "year", measure: "linked", link: "books-done", startValue: 0, targetValue: 24, start: d(-300), priority: "medium" },
    { id: g4, title: "Hand off operations to a lead", area: "professional", horizon: "quarter", measure: "milestones", start: d(-30), target: d(60), priority: "high", milestones: [{ id: id("ms"), title: "Write role scorecard", done: true, doneOn: d(-20) }, { id: id("ms"), title: "Hire ops lead", due: d(20) }, { id: id("ms"), title: "First month handover", due: d(55) }] },
    { id: id("g"), title: "Run a half marathon", area: "health", horizon: "year", measure: "done", status: "planned", target: d(180) },
    // Sprint 10: a vision the others sit under, and what each asks of a week
    { id: "demo_vision_g", title: "A calm, creative, healthy life", area: "personal", horizon: "vision", measure: "done", motivation: "Time for the studio, the people I love, and my health." },
  ].map((g) => ({ status: "active", ...g, ...stamp(g.start || d(-30)) }));
  for (const [gid, h, parent] of [[g1, 4, "demo_vision_g"], [g3, 3.5, "demo_vision_g"], [g4, 5, "demo_vision_g"], [g2, 0.5, null]]) { const gg = goals.find((x) => x.id === gid); if (gg) { gg.hoursPerWeek = h; if (parent) gg.parent = parent; } }
  const habitLog = (pattern) => Object.fromEntries(Array.from({ length: 21 }, (_, i) => [d(-20 + i), pattern(i)]).filter(([, v]) => v));
  const habits = [
    { title: "Read 20 minutes", area: "mind", link: "reading", kind: "duration", target: 20, unit: "min", freq: "daily" },
    { title: "Train", area: "health", link: "workout", kind: "check", freq: "perWeek", times: 4 },
    { title: "Meditate", area: "mind", link: "meditation", kind: "duration", target: 10, unit: "min", freq: "daily" },
    { title: "No phone in bed", area: "personal", kind: "check", freq: "daily", log: habitLog((i) => (i % 4 === 3 ? 0 : 1)) },
    { title: "Evening journal", area: "mind", link: "journal", kind: "check", freq: "weekdays", days: ["1", "2", "3", "4", "5"] },
    { title: "Call family", area: "lifestyle", kind: "check", freq: "perWeek", times: 1, log: habitLog((i) => (i % 7 === 2 ? 1 : 0)) },
  ].map((h) => ({ id: id("h"), ...h, ...stamp(d(-60)), start: d(-60) }));

  // monthly contributions into the brokerage (facts); growth is what's left of the change, calculated
  const trades = [-120, -90, -60, -30].map((n) => ({ date: d(n), accountId: inv, action: "deposit", amount: 500, text: "Monthly contribution" })).map((x) => ({ id: id("tr"), ...x, ...stamp(x.date) }));
  // Sprint 10: what Specular HQ and Entertainment OS might send once connected (invented; sample mode only)
  const bz = (app, category, type, payload, off) => ({ id: id("br"), app, category, type, recordId: `sample-${n}`, rev: 1, at: iso(d(off), "09:00"), payload, source: "connected", ...stamp(d(off)) });
  const bridgeds = [
    bz("specular-hq", "business.deadlines", "deadline", { title: "Spring campaign: final cut due", due: d(3), dueTime: "17:00", project: "Spring campaign", priority: "high", status: "open" }, -2),
    bz("specular-hq", "business.meetings", "meeting", { title: "Production sync", start: iso(d(1), "15:00"), end: iso(d(1), "15:45"), status: "confirmed" }, -1),
    bz("specular-hq", "business.production", "production", { title: "Studio shoot", date: d(9), kind: "shoot" }, -3),
    bz("specular-hq", "business.workload", "workload", { weekStart: monday, plannedMinutes: 1980, capacityMinutes: 2400, openTasks: 14 }, -1),
    bz("entertainment-os", "entertainment.releases", "release", { title: "Example Saga: season 2", date: d(6), kind: "season", franchise: "Example Saga" }, -4),
    bz("entertainment-os", "entertainment.active", "series", { title: "Example Saga", kind: "show", progress: "S1 E6", nextDate: d(1) }, -1),
    bz("entertainment-os", "entertainment.completed", "completed", { title: "A quiet novel", kind: "book", completedAt: d(-5), rating: 8 }, -5),
    bz("entertainment-os", "entertainment.time", "enttime", { date: d(-1), minutes: 95, kind: "watch" }, -1),
  ];
  // Sprint 10: medical records (invented; values shown only as recorded)
  const gp = id("pv"), dent = id("pv"), pharm = id("pv");
  const providers = [
    { id: gp, name: "Example Family Medicine", type: "doctor", specialty: "Primary care", phone: "+1 555 0100" },
    { id: dent, name: "Sample Dental Studio", type: "dentist", phone: "+1 555 0101" },
    { id: pharm, name: "Corner Pharmacy", type: "pharmacy", phone: "+1 555 0102" },
  ].map((x) => ({ ...x, ...stamp(d(-400)) }));
  const appointments = [
    { date: d(19), time: "09:30", providerId: gp, type: "checkup", reason: "Annual checkup", status: "planned" },
    { date: d(-160), time: "14:00", providerId: dent, type: "dental", reason: "Cleaning", status: "done", notes: "Next cleaning in six months." },
    { date: d(-200), time: "08:15", providerId: gp, type: "lab", reason: "Blood work", status: "done" },
  ].map((x) => ({ id: id("ap"), ...x, ...stamp(x.date) }));
  const labresults = [
    { date: d(-565), test: "Cholesterol, total", value: "188", unit: "mg/dL", range: "<200", providerId: gp },
    { date: d(-200), test: "Cholesterol, total", value: "176", unit: "mg/dL", range: "<200", providerId: gp },
    { date: d(-565), test: "Vitamin D, 25-hydroxy", value: "27", unit: "ng/mL", range: "30–100", flag: "L", providerId: gp },
    { date: d(-200), test: "Vitamin D, 25-hydroxy", value: "34", unit: "ng/mL", range: "30–100", providerId: gp },
    { date: d(-200), test: "Hemoglobin A1c", value: "5.2", unit: "%", range: "4.0–5.6", providerId: gp },
  ].map((x) => ({ id: id("lr"), ...x, ...stamp(x.date) }));
  const medications = [
    { name: "Vitamin D3", kind: "supplement", dose: "2,000 IU", schedule: "Once a day with breakfast", start: d(-190), status: "active" },
    { name: "Allergy tablet", kind: "medication", dose: "10 mg", schedule: "As needed in spring", start: d(-900), status: "active", prescriberId: gp, refillOn: d(9) },
  ].map((x) => ({ id: id("md"), ...x, ...stamp(d(-190)) }));
  const vaccinations = [
    { name: "Flu (seasonal)", date: d(-75), dose: "Annual", providerId: pharm },
    { name: "Tetanus (Td)", date: d(-2100), dose: "Booster", nextDue: d(1550) },
  ].map((x) => ({ id: id("vx"), ...x, ...stamp(x.date) }));
  const medhistorys = [
    { kind: "allergy", title: "Seasonal pollen", status: "ongoing", severity: "a nuisance in spring" },
    { kind: "injury", title: "Sprained left ankle", date: d(-700), end: d(-660), status: "resolved", bodyPart: "Left ankle", notes: "Physio exercises helped." },
    { kind: "surgery", title: "Wisdom teeth removed", date: d(-3600), status: "historical", providerId: dent },
  ].map((x) => ({ id: id("mh"), ...x, ...stamp(d(-300)) }));
  const screenings = [
    { title: "Dental cleaning", everyMonths: 6, last: d(-160), providerType: "dentist" },
    { title: "Eye exam", everyMonths: 24, last: d(-690), providerType: "optometrist" },
  ].map((x) => ({ id: id("sc"), ...x, ...stamp(d(-160)) }));
  // Sprint 10: wardrobe (no photos in samples: colour swatches stand in)
  const gw = (name, category, x = {}) => ({ id: id("gm"), name, category, status: "owned", ...x, ...stamp(d(-300)) });
  const garments = [
    gw("Navy linen shirt", "top", { brand: "Sample Co.", colors: ["navy"], price: 68, currency: "USD", seasons: ["summer"], occasions: ["dinner", "travel"] }),
    gw("White oxford shirt", "top", { brand: "Sample Co.", colors: ["white"], price: 55, currency: "USD", occasions: ["work"] }),
    gw("Charcoal chinos", "bottom", { colors: ["charcoal"], price: 80, currency: "USD", occasions: ["work", "dinner"] }),
    gw("Dark denim", "bottom", { colors: ["indigo"], price: 120, currency: "USD" }),
    gw("Suede chelsea boots", "shoes", { colors: ["tan"], price: 190, currency: "USD", purchased: d(-400) }),
    gw("White sneakers", "shoes", { colors: ["white"], price: 95, currency: "USD" }),
    gw("Wool overcoat", "outerwear", { colors: ["camel"], price: 320, currency: "USD", seasons: ["winter"], purchased: d(-700) }),
    gw("Steel field watch", "watch", { colors: ["silver"], price: 250, currency: "USD", purchased: d(-900) }),
    gw("Rain shell", "outerwear", { status: "wishlist", brand: "Example Outdoors", price: 160, currency: "USD", link: "https://example.com/rain-shell" }),
  ];
  const G = Object.fromEntries(garments.map((g) => [g.name, g.id]));
  const outfits = [
    { id: id("of"), name: "Studio day", items: [G["White oxford shirt"], G["Charcoal chinos"], G["White sneakers"], G["Steel field watch"]], occasions: ["work"], favorite: true },
    { id: id("of"), name: "Dinner out", items: [G["Navy linen shirt"], G["Dark denim"], G["Suede chelsea boots"]], occasions: ["dinner"] },
  ].map((x) => ({ ...x, ...stamp(d(-200)) }));
  const wears = [-1, -3, -6, -8, -10, -13, -15, -20].map((off, i) => ({ id: id("we"), date: d(off), outfitId: outfits[i % 3 === 2 ? 1 : 0].id, ...stamp(d(off)) }));
  const looks = [-150, -112, -76, -41, -6].map((off) => ({ id: id("lk"), date: d(off), kind: "haircut", where: "Corner Barber", cost: 38, currency: "USD", ...stamp(d(off)) }));
  // Sprint 10: documents (details only: sample mode never holds files)
  const pOld = id("dc");
  const docs = [
    { id: pOld, title: "Passport", category: "identity", identity: true, issuer: "Sample State Dept.", number4: "0000", issued: d(-3700), expires: d(-50), collection: "Travel documents", holder: "Me" },
    { id: id("dc"), title: "Passport", category: "identity", identity: true, issuer: "Sample State Dept.", number4: "0001", issued: d(-60), expires: d(3590), renewedFrom: pOld, collection: "Travel documents", holder: "Me" },
    { id: id("dc"), title: "Car insurance card", category: "insurance", issuer: "Sample Insurance", number4: "4821", expires: d(75), remindDays: 30, collection: "Car" },
    { id: id("dc"), title: "Apartment lease", category: "contract", issuer: "Sample Properties", issued: d(-300), expires: d(65), remindDays: 60, collection: "Home", tags: ["rent"] },
    { id: id("dc"), title: "Dishwasher warranty", category: "warranty", issuer: "Bosch", expires: d(30), collection: "Home" },
  ].map((x) => ({ ...x, ...stamp(d(-60)) }));
  // Sprint 10: projects, a collection, digital life (references only: no passwords in samples either)
  const pDesk = id("pj"), pGarage = id("pj");
  const projects = [
    { id: pDesk, title: "Build a standing desk", kind: "home", status: "active", start: d(-20), target: d(40), budget: 300, currency: "USD", dependsOn: [pGarage],
      milestones: [{ id: id("ms"), title: "Design and cut list", done: true, doneOn: d(-15) }, { id: id("ms"), title: "Buy lumber", done: true, doneOn: d(-8) }, { id: id("ms"), title: "Assemble frame", due: d(14) }, { id: id("ms"), title: "Finish and oil", due: d(35) }],
      costs: [{ id: id("co"), date: d(-8), amount: 184.5, note: "Walnut boards" }, { id: id("co"), date: d(-6), amount: 42, note: "Hardware" }] },
    { id: pGarage, title: "Clear the garage", kind: "home", status: "planned", target: d(10), checklist: [{ id: id("ck"), text: "Sort into keep, sell, donate", done: true }, { id: id("ck"), text: "Donation run" }, { id: id("ck"), text: "Pegboard for tools" }] },
    { id: id("pj"), title: "Film photography zine", kind: "creative", status: "idea", resources: [{ id: id("rs"), title: "Local risograph studio", url: "https://example.com/riso" }] },
    { id: id("pj"), title: "Learn to make sourdough", kind: "learning", status: "done", doneOn: d(-90), start: d(-150), target: d(-90), milestones: [{ id: id("ms"), title: "Starter alive", done: true }, { id: id("ms"), title: "First good loaf", done: true }] },
  ].map((x) => ({ ...x, ...stamp(d(-30)) }));
  const colW = id("cl");
  const collections = [{ id: colW, name: "Watches", type: "watches", fields: ["Movement", "Year"] }].map((x) => ({ ...x, ...stamp(d(-400)) }));
  const collectibles = [
    { name: "Steel diver", collectionId: colW, status: "owned", acquired: d(-900), price: 420, currency: "USD", value: 520, valueSource: "Recent sales of the same reference", valueDate: d(-40), condition: "Very good", attrs: [{ id: id("at"), k: "Movement", v: "Automatic" }, { id: id("at"), k: "Year", v: "2019" }] },
    { name: "Vintage dress watch", collectionId: colW, status: "owned", acquired: d(-1500), price: 650, currency: "USD", value: 900, valueSource: "Dealer quote", valueDate: d(-600), condition: "Serviced", attrs: [{ id: id("at"), k: "Movement", v: "Manual" }, { id: id("at"), k: "Year", v: "1968" }] },
    { name: "Field chronograph", collectionId: colW, status: "wishlist", price: 1800, currency: "USD" },
  ].map((x) => ({ id: id("ci"), ...x, ...stamp(d(-100)) }));
  const digitals = [
    { name: "Personal email", kind: "account", provider: "Example Mail", secretIn: "password manager", pmEntry: "Email (personal)", twofa: "key", recovery: "set", legacy: "Keep open for a year so people can be told, then close." },
    { name: "Old photo forum", kind: "account", twofa: "none", recovery: "missing" },
    { name: "Bank app", kind: "account", provider: "Sample Bank", secretIn: "password manager", pmEntry: "Bank - joint", twofa: "sms", recovery: "set" },
    { name: "Laptop", kind: "device", provider: "Sample Computers", warrantyUntil: d(200), backupEvery: 7, lastBackup: d(-12), serial4: "8F2K" },
    { name: "studio-example.com", kind: "domain", provider: "Sample Registrar", renews: d(18), cost: 14, currency: "USD", legacy: "Transfer to the studio." },
    { name: "Photo library", kind: "service", provider: "Example Cloud" },
  ].map((x) => ({ id: id("dg"), ...x, ...stamp(d(-200)) }));
  // Sprint 10: food, experiments, opportunities
  const restaurants = [
    { name: "Osteria Nove", cuisine: "Italian", city: "Oakland", area: "Temescal", status: "been", favorite: true, rating: 5, price: 3, dishes: ["Cacio e pepe", "Burrata"], visits: [{ id: id("vi"), date: d(-9), people: [sam], cost: 86, currency: "USD", note: "Portfolio chat" }, { id: id("vi"), date: d(-400), people: [people[2].id], note: "Mom's 60th" }] },
    { name: "Taqueria La Esquina", cuisine: "Mexican", city: "Oakland", area: "Fruitvale", status: "been", rating: 4, price: 1, dishes: ["Al pastor"], visits: [{ id: id("vi"), date: d(-21), people: [sam, priya], cost: 38, currency: "USD" }] },
    { name: "Coffee & Co", cuisine: "Café", city: "Oakland", area: "Temescal", status: "been", price: 1 },
    { name: "Tavern by the Acropolis", cuisine: "Greek", city: "Athens", area: "Plaka", status: "want", notes: "A friend's recommendation" },
  ].map((x) => ({ id: id("rt"), ...x, ...stamp(d(-60)) }));
  const cooks = [
    { date: d(-2), dish: "Sourdough", again: true, skill: "Shaping" }, { date: d(-6), dish: "Chickpea curry", people: [priya], again: true },
    { date: d(-13), dish: "Sourdough", again: true }, { date: d(-20), dish: "Handmade pasta", people: [sam, priya] },
  ].map((x) => ({ id: id("ck"), ...x, ...stamp(x.date) }));
  const mon = (() => { const dd = new Date(`${today}T12:00:00`); const off = (dd.getDay() + 6) % 7; return d(-off); })();
  const menus = [{ id: id("mn"), week: mon, days: [
    { id: id("md"), date: mon, slot: "dinner", dish: "Chickpea curry", ingredients: ["Chickpeas", "Coconut milk", "Spinach", "Rice"] },
    { id: id("md"), date: d(-((new Date(`${today}T12:00:00`).getDay() + 6) % 7) + 2), slot: "dinner", dish: "Greek salad & pitta", ingredients: ["Tomatoes", "Feta", "Cucumber", "Pitta"] },
  ], ...stamp(mon) }];
  const experiments = [
    { title: "Walk after dinner", hypothesis: "I'll sleep a little longer", start: d(-10), end: d(4), status: "running", link: "sleep", baselineDays: 14 },
    { title: "No phone in bed", hypothesis: "Evenings feel calmer", start: d(-12), status: "running", metric: "Calm 1–5", baselineDays: 7,
      checkins: [d(-17), d(-15), d(-13), d(-11), d(-8), d(-5), d(-2)].map((dt, i) => ({ id: id("xc"), date: dt, value: [2, 3, 2, 3, 4, 4, 3][i] })) },
  ].map((x) => ({ id: id("xp"), ...x, ...stamp(d(-12)) }));
  const opportunitys = [
    { title: "Evening ceramics course", type: "learning", site: "Community arts centre", url: "https://example.com/ceramics", deadline: d(12), estCost: 240, currency: "USD", status: "saved", checkedOn: d(-3), why: "Hands-on, near the studio" },
    { title: "Spring jazz festival", type: "event", site: "Festival site", url: "https://example.com/jazz", when: d(95), status: "followup", followUp: d(-1), checkedOn: d(-50) },
  ].map((x) => ({ id: id("op"), ...x, ...stamp(d(-20)) }));
  // Sprint 10: what-if scenarios (made-up assumptions) and a saved review of last month with its frozen numbers
  const simBase = { years: 15, startCash: 14000, startInvested: 38000, income: 5200, raisePct: 2, spending: 2400, housing: 1650, travel: 3000, contribution: 500, debt: 6200, debtRatePct: 19.9, debtPayment: 350, returnPct: 5, cashPct: 1, inflationPct: 2.5, sleep: 7.5, workHours: 42, commute: 4, care: 9, exercise: 4, projects: 3, learning: 2, social: 6 };
  const scenarios = [
    { name: "Steady as now", ...simBase, events: [{ id: id("se"), label: "Replace the car", year: 3, amount: -18000, every: 0 }], goals: [{ id: id("sg"), goalId: g3, title: "Read 24 books this year", hours: 3, year: 0 }] },
    { name: "Smaller place closer in", ...simBase, housing: 1250, commute: 1.5, events: [{ id: id("se"), label: "Moving costs", year: 0, amount: -3500, every: 0 }, { id: id("se"), label: "Replace the car", year: 3, amount: -18000, every: 0 }] },
    { name: "Four-month sabbatical", ...simBase, travel: 6000, events: [{ id: id("se"), label: "Four months without pay", year: 4, amount: -20800, every: 0 }, { id: id("se"), label: "Long trip", year: 4, amount: -7000, every: 0 }], notes: "What if I took four months off in year four?" },
  ].map((x) => ({ id: id("sc"), ...x, ...stamp(d(-15)) }));
  const lastMonth = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const retros = [{ id: `demo_rv-${lastMonth}`, period: lastMonth, kind: "month", title: "Last month's review", wins: "Kept the Sunday plan going every week. Handed the first two ops processes to the new lead.", hard: "Too many late evenings around the launch.", lessons: "Protect one evening a week with nothing on it.", next: "Book the Athens flights; finish the role scorecard.", snapshot: { at: `${d(-1)}T20:00:00.000Z`, period: lastMonth, n: { experiences: 0 } }, ...stamp(d(-1)) }];
  // Sprint 11 A: sample emergency information (invented names, 555 numbers)
  const mom = people[2]?.id;
  const emergencys = [{ id: "demo_emergency", contacts: [{ id: id("ec"), personId: sam, relation: "Best friend", phone: "+1 555 0142", primary: true }, ...(mom ? [{ id: id("ec"), personId: mom, relation: "Mother", phone: "+1 555 0177" }] : [])],
    medical: { allergies: "Penicillin", medicationIds: [medications[1]?.id].filter(Boolean), providerId: gp, donor: "yes" },
    insurance: [{ id: id("ei"), kind: "health", insurer: "Sample Health Co", phone: "+1 555 0190", policy4: "4821" }, { id: id("ei"), kind: "car", insurer: "Sample Mutual", phone: "+1 555 0191", policy4: "0937" }],
    vehicle: { provider: "Sample Roadside", phone: "+1 555 0199", member4: "5510" },
    instructions: "Spare key is with Sam. The cat is fed twice a day; food is in the hall cupboard.",
    checklist: PREP_SAMPLE.map((text, i) => ({ id: id("ek"), text, done: i < 4 })), ...stamp(d(-30)) }];
  // Sprint 11: an international-travel procedure already under way for the sample Athens trip
  const athens = trips.find((t) => /Athens/.test(t.name));
  const sopruns = [];
  if (athens?.start) {
    const run = startRun(SOP_TEMPLATES.find((x) => x.id === "intl-travel"), athens.start, { today, link: { k: "trip", id: athens.id, rel: "for" } });
    run.steps = run.steps.map((x, i) => (i < 3 ? { ...x, done: true, doneOn: d(-2) } : x));
    sopruns.push({ id: id("sr"), ...run, started: d(-5), ...stamp(d(-5)) });
  }
  // Sprint 11 §10 and §14: life-admin cases and appointments (invented organizations and numbers)
  const admincases = [
    { id: id("ac"), title: "Refund: wireless headphones", category: "refund", status: "waiting", priority: "normal", org: "Online store", ref: "RF-88231", submitted: d(-9), expectedBy: d(3), followUp: d(2), amount: 129, currency: "USD", amountKind: "expected",
      correspondence: [{ id: id("cc"), date: d(-9), dir: "out", via: "portal", summary: "Started the return online and printed the label" }, { id: id("cc"), date: d(-6), dir: "out", via: "letter", summary: "Dropped the parcel at the post office" }, { id: id("cc"), date: d(-3), dir: "in", via: "email", summary: "Return received; refund in 5 to 7 working days" }], ...stamp(d(-9)) },
    { id: id("ac"), title: "Insurance claim: cracked phone screen", category: "claim", status: "open", priority: "high", org: "Sample Insurance", ref: "CLM-20417", submitted: d(-20), deadline: d(-1), amount: 240, currency: "USD", amountKind: "claimed",
      correspondence: [{ id: id("cc"), date: d(-20), dir: "out", via: "phone", summary: "Reported the damage; asked for the repair quote" }], ...stamp(d(-20)) },
    { id: id("ac"), title: "Passport renewal", category: "government", status: "waiting", priority: "normal", org: "Passport office", submitted: d(-38), expectedBy: d(-4), ...stamp(d(-38)) },
    { id: id("ac"), title: "Internet bill overcharge", category: "dispute", status: "resolved", org: "Sample Fibre", amount: 35, currency: "USD", amountKind: "refunded", resolvedOn: d(-12), resolution: "Credited on the next bill", outcome: "won", ...stamp(d(-40)) },
  ];
  const appts = [
    { id: id("ap"), title: "Haircut", category: "haircut", date: d(2), time: "10:00", endTime: "10:45", location: "Corner Barbers", provider: "Corner Barbers", travelMin: 15, prep: [{ id: id("pp"), text: "Reference photo", done: true }], status: "booked", cost: 45, currency: "USD", ...stamp(d(-10)) },
    { id: id("ap"), title: "Car service", category: "vehicle", date: d(9), time: "08:30", location: "Sample Motors service centre", travelMin: 25, prep: [{ id: id("pp"), text: "Service book", done: false }, { id: id("pp"), text: "Spare key", done: false }], status: "booked", ...stamp(d(-4)) },
    { id: id("ap"), title: "Tailor fitting", category: "other", date: d(-2), time: "17:30", location: "Stitch & Co", status: "booked", ...stamp(d(-14)) },
  ];
  // Sprint 11 §13.2: gifts (a plan for Sam's birthday, one given, one received)
  const gifts = [
    { id: id("gi"), title: "Film camera strap", people: [sam], occasion: "birthday", occasionDate: d(12), status: "bought", budget: 60, cost: 48, currency: "USD", store: "Camera shop", delivery: "shipped", fromPref: "hobbies", ...stamp(d(-6)) },
    { id: id("gi"), title: "Pottery class voucher", people: [priya], occasion: "thank-you", status: "given", givenOn: d(-24), cost: 75, currency: "USD", notes: "For helping with the move", ...stamp(d(-30)) },
    { id: id("gi"), title: "Handmade mug", dir: "received", people: [priya], status: "received", givenOn: d(-20), ...stamp(d(-20)) },
  ];
  // Sprint 11 §12: purchase research (invented products and stores; prices entered by hand)
  const researchs = [{ id: id("rs"), title: "Robot vacuum", category: "appliance", status: "shortlisted", budget: 450, currency: "USD", decideBy: d(10), need: "Keep the floors clear between weekly cleans; the cat sheds.",
    criteria: ["Handles pet hair", "Quiet", "No subscription"],
    options: [
      { name: "Sweeper S7", brand: "Sample Home", store: "Appliance store", price: 399, currency: "USD", warrantyMonths: 24, lifespanYears: 5, rating: 4, features: ["Mopping: yes", "Noise: 58 dB", "Self-emptying: no", "App: yes"], pros: ["Good on rugs"], cons: ["Loud on max"] },
      { name: "CleanBot Pro", brand: "Example Co", store: "Online store", price: 520, currency: "USD", warrantyMonths: 12, lifespanYears: 6, subMonthly: 4, features: ["Mopping: yes", "Noise: 52 dB", "Self-emptying: yes", "App: yes"], pros: ["Empties itself"], cons: ["Bags are a subscription", "Over budget"] },
      { name: "Basic V2", brand: "Sample Home", store: "Appliance store", price: 229, currency: "USD", warrantyMonths: 12, lifespanYears: 3, features: ["Mopping: no", "Noise: 60 dB", "App: no"], cons: ["No map"] },
    ],
    prices: [{ date: d(-20), option: "Sweeper S7", price: 449, store: "Appliance store" }, { date: d(-6), option: "Sweeper S7", price: 399, store: "Appliance store", note: "Seasonal sale" }, { date: d(-4), option: "CleanBot Pro", price: 520, store: "Online store" }],
    ...stamp(d(-21)) }];
  const out = {
    gifts, researchs,
    admincases, appts,
    emergencys, sopruns,
    scenarios, retros,
    restaurants, cooks, menus, experiments, opportunitys,
    projects, collections, collectibles, digitals,
    docs, garments, outfits, wears, looks,
    bridgeds, interactions, providers, appointments, labresults, medications, vaccinations, medhistorys, screenings,
    tasks, events, timeentrys, plans, leverages, journals, mindfuls, topics, notes, studys, decisions, principles,
    chores, assets, supplys, renewals, checklists, trips, persons: people, experiences, reservations, expenses, peers, places,
    accounts, txns, bills, fgoals, bizmetrics, goals, habits, loans, loyaltys, trades,
  };
  // Never mix samples into a kind that already has real records.
  for (const k of Object.keys(out)) if ((lib?.[k] || []).length) delete out[k];
  return out;
}

/** The next date (today or later) on a given day of the month. */
function nextDom(today, day) {
  const [y, m] = today.split("-").map(Number);
  const pad = (x) => String(x).padStart(2, "0");
  const thisMonth = `${y}-${pad(m)}-${pad(day)}`;
  if (thisMonth >= today) return thisMonth;
  return m === 12 ? `${y + 1}-01-${pad(day)}` : `${y}-${pad(m + 1)}-${pad(day)}`;
}
