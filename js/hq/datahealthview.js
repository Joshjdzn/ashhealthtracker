/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §23: the Data Health Centre (#/datahealth, Overview).
   What might be wrong with your records, grouped: broken links, possible
   duplicates, missing or out-of-date information, categories outside your
   lists and payments matched with a different amount. Every fix is a button
   you press, with Undo; uncertain money or people duplicates are only ever
   shown, never merged. "Leave it" hides an issue until the record changes.
   Logic in datahealth.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, money } from "./kit.js";
import { R, H, list, byId, saveRecord, saveHQ } from "./registry.js";
import { hqOf, KINDS } from "./records.js";
import { healthReport, fixLink } from "./datahealth.js";

const label = (k) => KINDS[k]?.label || k;
const open = (kind, id) => `<button type="button" class="btn sm ghost" data-act="hq-edit" data-kind="${esc(kind)}" data-id="${esc(id)}">Open</button>`;
const leave = (key) => `<button type="button" class="btn sm ghost" data-act="dh-leave" data-key="${esc(key)}">Leave it</button>`;
const SECT = [
  ["links", "Links to missing records", "link", "A record points at something that's been deleted. Removing the link changes nothing else."],
  ["duplicates", "Possible duplicates", "layers", "Exact copies of everyday records can be archived. Money and people records are only shown: you decide."],
  ["gaps", "Missing or out of date", "alert", "Information some features need, or figures that may have changed."],
  ["categories", "Categories outside your lists", "tag", "These don't show up in budgets or time totals until they're in your lists or changed."],
  ["matches", "Payments matched with a different amount", "receipt", "A linked transaction doesn't agree with the record's amount."],
];

R.pages.datahealth = {
  title: "Data health",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, cur = hq.wealth.currency;
    const r = healthReport(st.library || {}, hq, k, { dismissed: hq.dataHealth.dismissed });
    const row = (g, x) => {
      if (g === "links") return `<li><span class="dhx-b"><b>${esc(x.title)}</b><small>${esc(label(x.kind))} · its “${esc(x.field)}” points at a ${esc(label(x.target).toLowerCase())} that no longer exists</small></span><span class="dhx-a">${open(x.kind, x.id)}<button type="button" class="btn sm" data-act="dh-unlink" data-key="${esc(x.key)}">Remove the link</button>${leave(x.key)}</span></li>`;
      if (g === "duplicates") return `<li><span class="dhx-b"><b>${esc(x.titles[0])}</b><small>${esc(label(x.kind))} · ${esc(x.why.join(", "))}${x.exact ? "" : " · possible, not certain"}</small></span><span class="dhx-a">${open(x.kind, x.ids[0])}${open(x.kind, x.ids[1]).replace(">Open<", ">Open the other<")}${x.safe ? `<button type="button" class="btn sm" data-act="dh-archive" data-kind="${esc(x.kind)}" data-id="${esc(x.ids[1])}">Archive the copy</button>` : x.kind === "txn" ? `<button type="button" class="btn sm" data-act="dh-dupof" data-a="${esc(x.ids[0])}" data-b="${esc(x.ids[1])}">It's a copy</button>` : ""}${leave(x.key)}</span></li>`;
      if (g === "gaps") return `<li class="${x.severity}"><span class="dhx-b"><b>${esc(x.title)}</b><small>${esc(label(x.kind))} · ${esc(x.what)}. ${esc(x.why)}</small></span><span class="dhx-a">${open(x.kind, x.id)}${leave(x.key)}</span></li>`;
      if (g === "categories") return `<li><span class="dhx-b"><b>${x.category ? esc(x.category) : "No category"}</b><small>${esc(plural(x.n, label(x.kind).toLowerCase()))} · ${esc(x.why)}</small></span><span class="dhx-a">${x.kind === "txn" ? `<a class="btn sm ghost" href="#/transactions${x.category ? `?cat=${encodeURIComponent(x.category)}` : "?cat=__none"}">See them</a><a class="btn sm ghost" href="#/settings?s=wealth">Categories</a>` : `<a class="btn sm ghost" href="#/settings?s=time">Time categories</a>`}${leave(x.key)}</span></li>`;
      return `<li><span class="dhx-b"><b>${esc(x.title)}</b><small>${esc(label(x.kind))} · recorded ${esc(money(x.recorded, cur))}, the payment was ${esc(money(x.paid, cur))}. ${esc(x.why)}</small></span><span class="dhx-a">${open(x.kind, x.id)}${open("txn", x.txnId).replace(">Open<", ">Open the payment<")}${leave(x.key)}</span></li>`;
    };
    return `${header(ctx, { title: "Data health", sub: "What might be wrong with your records, and why it was flagged. Nothing is changed until you press a button, and every fix can be undone." })}
    <div class="dhx-sum card"><b>${r.n ? plural(r.n, "thing") : "Nothing"}</b><span>${r.n ? "to look at" : "looks wrong right now"}</span>${r.dismissedCount ? `<button type="button" class="linkish small" data-act="dh-reset">Show the ${plural(r.dismissedCount, "issue")} you left</button>` : ""}</div>
    ${r.n ? SECT.filter(([g]) => r.groups[g].length).map(([g, title, ico, note]) => section(title, `<ul class="dhx-list">${r.groups[g].slice(0, 40).map((x) => row(g, x)).join("")}</ul>${r.groups[g].length > 40 ? `<p class="hint small">And ${r.groups[g].length - 40} more.</p>` : ""}<p class="hint small">${esc(note)}</p>`, { ico })).join("")
      : section("", empty({ ico: "check", title: "Your records look consistent", text: "No broken links, duplicates, gaps or stray categories found. This checks again every time you open it." }))}
    <p class="hint small">${icon("lock")} Checked on this device from your records. Connection problems (sync failures, expired access) are in the Connections Centre. <a class="linkish" href="#/connections">Open it</a></p>`;
  },
};

const report = () => { const st = H.state(), hq = hqOf(st); return healthReport(st.library || {}, hq, H.ctx().today, { dismissed: hq.dataHealth.dismissed }); };
R.acts["dh-leave"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, dataHealth: { dismissed: { ...hq.dataHealth.dismissed, [el.dataset.key]: H.ctx().today } } }); H.toast("Left as it is", { label: "Undo", run: () => saveHQ({ ...hqOf(H.state()), dataHealth: hq.dataHealth }) }); return false; };
R.acts["dh-reset"] = () => { const hq = hqOf(H.state()); saveHQ({ ...hq, dataHealth: { dismissed: {} } }); return false; };
R.acts["dh-unlink"] = (el) => {
  const x = report().groups.links.find((i) => i.key === el.dataset.key); if (!x) return false;
  const rec = byId(H.state(), x.kind, x.id); if (!rec) return false;
  const next = { ...rec, ...fixLink(x.kind, rec, x) };
  for (const [f, v] of Object.entries(next)) if (v === undefined) delete next[f];
  if (saveRecord(x.kind, next)) H.toast("Link removed", { label: "Undo", run: () => saveRecord(x.kind, rec) });
  return false;
};
R.acts["dh-archive"] = (el) => { const rec = byId(H.state(), el.dataset.kind, el.dataset.id); if (!rec) return false; if (saveRecord(el.dataset.kind, { ...rec, archived: true })) H.toast("Copy archived", { label: "Undo", run: () => saveRecord(el.dataset.kind, rec) }); return false; };
R.acts["dh-dupof"] = (el) => {
  const st = H.state(), a = byId(st, "txn", el.dataset.a), b = byId(st, "txn", el.dataset.b); if (!a || !b) return false;
  // the later-added one is marked as a copy of the other: it stays, but totals leave it out (the usual way copies are handled)
  const [keep, copy] = String(a.createdAt || "") <= String(b.createdAt || "") ? [a, b] : [b, a];
  if (saveRecord("txn", { ...copy, dupOf: keep.id })) H.toast("Marked as a copy: left out of totals", { label: "Undo", run: () => saveRecord("txn", copy) });
  return false;
};
R.quick.push({ id: "datahealth", label: "Data health", icon: "shield", dept: "overview", act: "nav-datahealth", words: "duplicates broken links missing data health cleanup" });
R.acts["nav-datahealth"] = () => { location.hash = "#/datahealth"; return false; };
