/* ──────────────────────────────────────────────────────────────────────────
   Sprint 09: every outside account Ash HQ can read from, in one catalog, with
   an honest status (pure; tested in test/s9connect.test.js).

   Evidence levels, never blurred:
   - implemented: the code exists in Ash HQ;
   - synthetic:   tested end to end against invented stand-ins or files;
   - live:        working on YOUR deployment, read from real facts at runtime
                  (a connection that synced, data that arrived). The developer
                  has not verified any of these against a real account;
   - blocked:     what stops it, when the provider offers no authorised way
                  (no public API for personal data, or a developer
                  agreement Ash HQ doesn't have). Scraping or sharing bank
                  passwords is never an option.
   Financial connections stay read-only: nothing can move money or trade.
   ────────────────────────────────────────────────────────────────────────── */

export const CATEGORY = { mail: "Email", calendar: "Calendar", health: "Health", bank: "Banks and cards", broker: "Investments", crypto: "Crypto", p2p: "Payments between people", aggregator: "Bank connection service", ai: "AI", weather: "Weather and places", feeds: "Feeds" };

export const CATALOG = [
  { id: "gmail", name: "Google Gmail", cat: "mail", ico: "mail", route: "Google sign-in (OAuth), with the permissions you tick",
    can: ["Read and sort your mail into the Inbox", "Find bookings, orders and deadlines", "Drafts; sending only after you press Send"],
    perms: "Read mail; optionally compose and send (asked separately). Tokens are sealed on the server.", every: "About every 5 minutes",
    imports: "None needed", implemented: true, synthetic: "Synthetic Google account (server/fakegoogle.mjs; hqconnect and s7 tests)",
    needs: "A Google OAuth client (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, PUBLIC_URL in Railway), then Connect Google", manage: "#/connections" },
  { id: "gcal", name: "Google Calendar", cat: "calendar", ico: "calendar", route: "Google sign-in (OAuth), with the permissions you tick",
    can: ["Show your calendars", "Create and change events after you confirm", "Invitations and Find a time"],
    perms: "Read events; optionally edit (asked separately, confirmed per change).", every: "About every 10 minutes",
    imports: "Calendar subscriptions (.ics links) for calendars you can't connect", implemented: true, synthetic: "Synthetic Google calendar (hqcalendar, s7calendar tests)",
    needs: "The same Google OAuth client as Gmail", manage: "#/connections" },
  { id: "apple", name: "Apple Health", cat: "health", ico: "health", route: "Health Auto Export or an iOS Shortcut sends to your own /api/ingest address with an upload token",
    can: ["Steps, workouts, active energy, weight", "Sleep, only if you switch it on (yours always wins)"],
    perms: "Only what your phone sends; each token can be revoked.", every: "Whenever your phone sends (typically hourly with Health Auto Export)",
    imports: "None needed", implemented: true, synthetic: "Recorded and invented exports (apple, steps, sources tests)",
    needs: "An upload token (Settings → Apple Health) and the app or Shortcut on your iPhone", manage: "#/settings?s=apple" },
  { id: "simplefin", name: "SimpleFIN Bridge", cat: "aggregator", ico: "bank", route: "A read-only setup token from your own SimpleFIN Bridge account (a paid service you choose)",
    can: ["Balances and transactions from banks and cards it supports", "Categorised by your rules and history as they arrive"],
    perms: "Read-only by design: the protocol can't move money. The access address is sealed on the server.", every: "About every 4 hours",
    imports: "Bank and card CSV files", implemented: true, synthetic: "Invented Bridge (hqfinance, hqwealth tests)",
    needs: "Your own SimpleFIN Bridge subscription and a setup token pasted into Connections", manage: "#/connections" },
  { id: "chase", name: "Chase", cat: "bank", ico: "bank", match: /chase/i, route: "Through SimpleFIN Bridge, or a CSV file you download from Chase",
    can: ["Checking, savings and card transactions", "Balances"], perms: "Read-only.", every: "With SimpleFIN about every 4 hours; files when you import",
    imports: "Checking and card CSV (recognised automatically)", implemented: true, synthetic: "Invented Chase-format CSVs (hqwealth tests)",
    blocked: "Chase offers direct access only to approved aggregators; Ash HQ uses SimpleFIN or files instead", via: "simplefin", manage: "#/transactions" },
  { id: "fidelity", name: "Fidelity", cat: "broker", ico: "trend", match: /fidelity/i, route: "SimpleFIN Bridge for balances (reported), and Fidelity's positions and history CSVs",
    can: ["Balances", "Holdings and activity from files"], perms: "Read-only.", every: "Files when you import",
    imports: "Positions and history CSV (recognised automatically)", implemented: true, synthetic: "Invented Fidelity-format CSVs (hqinvest tests)",
    blocked: "No public API for personal accounts; holdings aren't part of the SimpleFIN protocol", via: "simplefin", manage: "#/portfolio" },
  { id: "vanguard", name: "Vanguard", cat: "broker", ico: "trend", match: /vanguard/i, route: "Vanguard's holdings and activity CSVs (SimpleFIN listing unverified)",
    can: ["Holdings and activity from files"], perms: "Read-only.", every: "Files when you import",
    imports: "Holdings and activity CSV (recognised automatically)", implemented: true, synthetic: "Invented Vanguard-format CSVs (hqinvest tests)",
    blocked: "No public API for personal accounts", via: "simplefin", manage: "#/portfolio" },
  { id: "robinhood", name: "Robinhood", cat: "broker", ico: "trend", match: /robinhood/i, route: "Robinhood's activity CSV",
    can: ["Activity and holdings from files"], perms: "Read-only.", every: "Files when you import",
    imports: "Activity CSV (recognised automatically)", implemented: true, synthetic: "Invented Robinhood-format CSVs (hqinvest tests)",
    blocked: "No official API for personal data; SimpleFIN support is reported inconsistently", manage: "#/portfolio" },
  { id: "coinbase", name: "Coinbase", cat: "crypto", ico: "coins", match: /coinbase/i, route: "Coinbase's transaction history CSV",
    can: ["Transactions and holdings from files"], perms: "Read-only.", every: "Files when you import",
    imports: "Transaction history CSV (recognised automatically)", implemented: true, synthetic: "Invented Coinbase-format CSVs (hqinvest tests)",
    blocked: "Coinbase's API needs a developer key you create; a read-only API connector isn't built yet (file import works today)", manage: "#/portfolio" },
  { id: "venmo", name: "Venmo", cat: "p2p", ico: "handshake", match: /venmo/i, route: "Venmo's statement CSV (Venmo → Statements)",
    can: ["Payments with people, matched to shared costs", "Repayments recorded against what people owe you"], perms: "Read-only. Ash HQ never requests or sends money.", every: "Files when you import",
    imports: "Statement CSV, previewed before saving, duplicates skipped", implemented: true, synthetic: "Invented Venmo statements (s7 shared-expense tests)",
    blocked: "Venmo has no public API for personal accounts", manage: "#/shared" },
  { id: "anthropic", name: "Anthropic (Ask Ash)", cat: "ai", ico: "spark", route: "Your own Anthropic API key, kept on the server",
    can: ["Ask Ash answers from the categories you allow", "Optional food photo reading"], perms: "Only the categories you allow; journals and credentials never. Monthly limits apply.", every: "Only when you ask",
    imports: "None", implemented: true, synthetic: "Stand-in Claude client (hqask, s7ask tests)",
    needs: "An Anthropic API key (Settings → Food lookup / Ask Ash)", manage: "#/ask" },
  { id: "openmeteo", name: "Open-Meteo (weather)", cat: "weather", ico: "sun", route: "Free public forecasts, no account or key; asked by the server through its outside-address guard",
    can: ["16-day forecasts for your home place and trips", "Packing and outdoor suggestions from the forecast", "Finding a place by name (for weather and the map)"],
    perms: "Sends only the rounded coordinates of places you chose, and words you type in the place search. Never your live location.", every: "When a page shows a forecast (kept for an hour)",
    imports: "None", implemented: true, synthetic: "Real Open-Meteo answers replayed through the server code (s12weather tests); not reachable from the test sandbox's server",
    needs: "Switch it on in Personalize → Weather", manage: "#/personalize?s=weather" },
  { id: "feeds", name: "RSS and Atom feeds (Opportunities)", cat: "feeds", ico: "bookmark", route: "Feed addresses you add yourself; read by the server over https, about hourly while you look",
    can: ["New items from sources you trust, shown as suggestions", "Save one as an opportunity, or set it aside"], perms: "Reads only the addresses you add. Nothing is stored from a feed until you save an item; nothing is followed or bought.", every: "When the Opportunities page opens (kept for an hour)",
    imports: "None", implemented: true, synthetic: "Sample RSS and Atom documents (s12radar tests)",
    needs: "Add a feed on the Opportunities page", manage: "#/radar" },
];

const day = (iso) => (iso ? String(iso).slice(0, 10) : null);
const n = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * One provider's status from real facts. facts: { conns: [public connections], apple: lastSync, ai: { key, on },
 * accounts, txns, holdings, peers, imports, google: { configured } }.
 * → { state: "live" | "attention" | "ready" | "files" | "off", label, last, error, manual, coverage[] }
 */
export function integrationStatus(entry, facts = {}) {
  const conns = facts.conns || [];
  const google = conns.filter((c) => c.provider === "google" && !c.synthetic);
  const out = { state: "off", label: "Not set up", last: null, error: null, manual: null, coverage: [] };
  const svc = (c, s) => c.services?.[s];
  if (entry.id === "gmail" || entry.id === "gcal") {
    const s = entry.id === "gmail" ? "mail" : "calendar";
    const rows = google.map((c) => ({ c, v: svc(c, s) })).filter((x) => x.v?.allowed);
    if (!rows.length) { out.manual = facts.google?.configured ? "Connect Google on the Connections page" : entry.needs; out.state = facts.google?.configured ? "ready" : "off"; out.label = facts.google?.configured ? "Ready to connect" : "Needs setting up"; return out; }
    const bad = rows.find((x) => x.c.status === "auth" || x.v.status === "error" || x.v.lastError && (!x.v.lastOk || x.v.lastTry > x.v.lastOk));
    out.last = rows.map((x) => x.v.lastOk).filter(Boolean).sort().at(-1) || null;
    out.coverage = rows.map((x) => `${x.c.account || x.c.name}${x.c.kind === "business" ? " (business)" : ""}`);
    if (bad) { out.state = "attention"; out.label = bad.c.status === "auth" ? "Reconnect needed" : "Last sync failed"; out.error = bad.v.lastError || bad.c.statusText || "Google asked you to sign in again"; out.manual = "Reconnect on the Connections page"; return out; }
    out.state = "live"; out.label = `Connected (${n(rows.length, "account")})`; return out;
  }
  if (entry.id === "apple") {
    const a = facts.apple;
    if (!a?.at) { out.manual = entry.needs; out.label = "Nothing received yet"; return out; }
    out.last = a.at; out.coverage = [`${a.source || "Apple Health"}${a.days ? ` · last batch ${a.days} day${a.days === 1 ? "" : "s"}` : ""}`];
    const gap = facts.today ? Math.round((Date.parse(`${facts.today}T12:00:00Z`) - Date.parse(a.at)) / 86_400_000) : 0;
    if (gap >= 3) { out.state = "attention"; out.label = `Quiet for ${gap} days`; out.manual = "Check Health Auto Export or the Shortcut on your iPhone"; return out; }
    out.state = "live"; out.label = "Receiving data"; return out;
  }
  if (entry.id === "anthropic") {
    if (!facts.ai?.key) { out.manual = entry.needs; out.label = "No API key"; return out; }
    out.state = facts.ai.on ? "live" : "ready"; out.label = facts.ai.on ? "On" : "Key saved; Ask Ash is off"; out.manual = facts.ai.on ? null : "Switch on Ask Ash and choose what it may see"; return out;
  }
  if (entry.id === "feeds") {
    const n = (facts.feeds || []).length, on = (facts.feeds || []).filter((f) => f.on).length;
    if (!n) { out.manual = entry.needs; out.label = "No feeds"; return out; }
    out.state = on ? "ready" : "off"; out.label = on ? `${on} of ${n} feed${n === 1 ? "" : "s"} on` : "All feeds paused"; out.coverage = (facts.feeds || []).map((f) => f.name); return out;
  }
  if (entry.id === "openmeteo") {
    if (!facts.weather?.on) { out.manual = entry.needs; out.label = "Off"; return out; }
    // on is a setting, not proof of a working connection: the forecast card shows each answer's time or why there's none
    out.state = "ready"; out.label = facts.weather.home ? `On · home place ${facts.weather.home.name}` : "On · no home place yet"; out.manual = facts.weather.home ? null : "Choose a home place in Personalize → Weather"; return out;
  }
  const sf = conns.filter((c) => c.provider === "simplefin" && !c.synthetic);
  if (entry.id === "simplefin") {
    if (!sf.length) { out.manual = entry.needs; out.label = "Not connected"; return out; }
    const bad = sf.find((c) => c.status === "auth" || svc(c, "finance")?.status === "error" || (svc(c, "finance")?.lastError && (!svc(c, "finance")?.lastOk || svc(c, "finance").lastTry > svc(c, "finance").lastOk)));
    out.last = sf.map((c) => svc(c, "finance")?.lastOk).filter(Boolean).sort().at(-1) || null;
    out.coverage = sf.map((c) => `${c.name || "Bridge"}${svc(c, "finance")?.found?.length ? ` · ${n(svc(c, "finance").found.length, "account")}` : ""}`);
    if (bad) { out.state = "attention"; out.label = "Last sync failed"; out.error = svc(bad, "finance")?.lastError || bad.statusText || "The Bridge refused the access address"; out.manual = "Reconnect with a new setup token"; return out; }
    out.state = "live"; out.label = "Connected"; return out;
  }
  // institutions: what your records show (accounts named for it, imports, holdings, Venmo payments)
  const accts = (facts.accounts || []).filter((a) => !a.archived && entry.match && entry.match.test(`${a.institution || ""} ${a.name || ""}`));
  const ids = new Set(accts.map((a) => a.id));
  const txns = (facts.txns || []).filter((t) => ids.has(t.accountId));
  const viaBridge = txns.some((t) => String(t.importId || "").startsWith("sf:"));
  const holdings = (facts.holdings || []).filter((h) => ids.has(h.accountId));
  const peers = entry.id === "venmo" ? (facts.peers || []).filter((p) => p.platform === "venmo" || /venmo/i.test(p.prov?.label || "")) : [];
  const last = [...txns.map((t) => t.date), ...holdings.map((h) => h.asOf), ...peers.map((p) => p.date)].filter(Boolean).sort().at(-1) || null;
  if (accts.length) out.coverage.push(`${n(accts.length, "account")}${txns.length ? ` · ${n(txns.length, "transaction")}` : ""}${holdings.length ? ` · ${n(holdings.length, "holding")}` : ""}`);
  if (peers.length) out.coverage.push(`${n(peers.length, "payment")} with people`);
  out.last = last;
  if (viaBridge) { out.state = "live"; out.label = "Syncing through SimpleFIN"; return out; }
  if (accts.length || peers.length) { out.state = "files"; out.label = last ? `From files, up to ${day(last)}` : "Account added, no data yet"; out.manual = `Import a newer ${entry.name} file when you want it current`; return out; }
  out.label = "Nothing from here yet"; out.manual = entry.imports ? `Import a ${entry.name} file` : null;
  return out;
}

/** Evidence for the integration matrix (docs and the page): what's true of the code, separately from your data. */
export const evidence = (entry) => ({ implemented: !!entry.implemented, synthetic: entry.synthetic || null, live: "Shown per deployment from real facts; not verified by the developer", blocked: entry.blocked || null });
