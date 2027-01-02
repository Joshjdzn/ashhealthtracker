/* ──────────────────────────────────────────────────────────────────────────
   Lifestyle → Documents (#/documents) and Purchases (#/purchases), and the
   Inbox buttons that turn an order email into a purchase and a booking
   email into a trip's reservations.

   Documents: details here; the file encrypted on the server (server/docs.mjs).
   Identity documents need the server's own key first, and never leave it.
   Purchases: a status is only what an email said (with the phrase and date)
   or what you set. Ash HQ doesn't track parcels, order or start returns.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, plural, shortDate, relDays } from "./kit.js";
import { cameraButton } from "./ios.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { addDays, daysBetween } from "./recur.js";
import { orderFrom, trackingLink } from "./extract.js";
import { bookingsFrom, proposalPlan, toReservation } from "./bookings.js";
import { RES_TYPES } from "./travel.js";
import { connectionsCache, loadConnections } from "./connectionsview.js";
import { uploadDocFile } from "../store.js";
import { suggestCategory, renewalChain, searchDocs, collections, expiring } from "./docs2.js";

const CATS = { insurance: "Insurance", home: "Home", vehicle: "Vehicle", medical: "Medical", tax: "Tax", warranty: "Warranties", receipt: "Receipts", travel: "Travel", legal: "Legal", identity: "Identity", contract: "Contracts", loan: "Loans", certificate: "Certificates", correspondence: "Letters", education: "Education", other: "Other" };
const kb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const strongKey = () => connectionsCache.data?.providers?.vault === "TOKEN_KEY";

/* ── documents ── */
function expiryChip(d, k) {
  if (!d.expires) return "";
  const n = daysBetween(k, d.expires);
  return `<span class="hq-chip ${n < 0 ? "bad" : n <= (d.remindDays || 60) ? "warn" : "calm"}">${n < 0 ? `Expired ${esc(shortDate(d.expires))}` : n === 0 ? "Expires today" : `Expires ${esc(relDays(d.expires, k))}`}</span>`;
}
R.pages.documents = {
  title: "Documents",
  render: (ctx) => {
    const all = list(ctx.state, "doc");
    const k = ctx.today, q = ctx.params?.q || "", col = ctx.params?.col || "";
    // Sprint 10: search, your folders, and what's coming up for renewal
    const docs = searchDocs(all, q).filter((d) => !col || d.collection === col);
    const cols = collections(all), soon = expiring(all, k, 90);
    const by = {};
    for (const d of docs) (by[d.category] ||= []).push(d);
    const head = header(ctx, { title: "Documents", sub: `${icon("lock")} The papers you need to find quickly. Details live here; each file is encrypted on your server and only ever downloaded by you.`, actions: `<button type="button" class="btn primary" data-act="doc-new">${icon("plus")}<span>Add a document</span></button>` });
    const card = (d) => `<li class="dc">
      <span class="dc-ico">${icon(d.identity ? "shield" : d.mime?.startsWith("image/") ? "file" : "file")}</span>
      <div class="dc-b"><b>${esc(d.title)}</b><span>${[d.holder, d.collection, renewalChain(all, d.id).length > 1 ? `${renewalChain(all, d.id).length - 1} earlier` : "", d.issuer, d.number4 ? `…${d.number4}` : "", d.file ? `${esc(d.fileName || "file")} · ${kb(d.size || 0)}` : "No file"].filter(Boolean).map((x) => (x.startsWith("<") ? x : esc(x))).join(" · ")}</span></div>
      ${expiryChip(d, k)}
      <div class="dc-a">${d.file ? `${d.mime?.startsWith("image/") && d.mime !== "image/heic" ? `<a class="btn sm ghost" href="/api/docs/file/${esc(d.file)}?inline=1" target="_blank" rel="noopener">View</a>` : ""}<a class="btn sm ghost" href="/api/docs/file/${esc(d.file)}" download>${icon("upload")}<span>Download</span></a>` : ""}<button type="button" class="btn sm" data-act="doc-edit" data-id="${esc(d.id)}">${icon("edit")}<span>Edit</span></button></div>
    </li>`;
    const tools = all.length ? `<div class="dc-tools"><form class="kn-search" data-form="doc-q" role="search"><span class="kx-sv">${icon("search")}<input name="q" type="search" value="${esc(q)}" placeholder="Search documents" aria-label="Search documents"></span></form>${cols.length ? `<div class="prs-chips" role="group" aria-label="Folder"><button type="button" class="srcchip${col ? "" : " on"}" data-act="doc-col" data-v="" aria-pressed="${!col}">All</button>${cols.map((c) => `<button type="button" class="srcchip${col === c.name ? " on" : ""}" aria-pressed="${col === c.name}" data-act="doc-col" data-v="${esc(c.name)}">${esc(c.name)} · ${c.n}</button>`).join("")}</div>` : ""}</div>
      ${soon.length && !q && !col ? section("Coming up for renewal", `<ul class="mdr-list">${soon.slice(0, 8).map((x) => `<li class="${x.days < 0 ? "late" : ""}"><button type="button" class="mdr-row" data-act="doc-edit" data-id="${esc(x.d.id)}"><span><b>${esc(x.d.title)}</b><small>${esc([x.d.holder, x.days < 0 ? `expired ${relDays(x.d.expires, k)}` : `expires ${relDays(x.d.expires, k)}`].filter(Boolean).join(" · "))}</small></span></button><button type="button" class="btn xs" data-act="doc-renew" data-id="${esc(x.d.id)}">Renewed</button></li>`).join("")}</ul><p class="hint small">When you get the new one, “Renewed” adds it and keeps the old one in its history.</p>`, { ico: "hourglass" }) : ""}` : "";
    return `${head}${tools}
      ${docs.length ? Object.keys(CATS).filter((c) => by[c]).map((c) => section(CATS[c], `<ul class="dc-list">${by[c].sort((a, b) => (a.expires || "9") < (b.expires || "9") ? -1 : 1).map(card).join("")}</ul>`, { ico: c === "identity" ? "shield" : "file" })).join("")
        : `<section class="card">${empty({ ico: "file", title: "No documents yet", text: "Insurance cards, warranties, the car's papers, tax letters: add the details and, if you like, the file. Expiry dates show up in the Action Center before they arrive." })}</section>`}
      ${section("How files are kept", `<ul class="fresh"><li>Only PDF, PNG, JPEG, WebP and HEIC, checked by their contents. Nothing that could run or display as a page is accepted. 15 MB at most.</li><li>Photos lose their location and camera details. Every file is encrypted before it's stored, and checked when it's read back.</li><li>Files always download (images can be viewed in a locked-down tab). They're never read, indexed or sent anywhere.</li><li>The list of documents is in your backups; the files themselves aren't (your database's own backups hold them), so keep the originals.</li><li>Identity documents (passport, licence, ID card) ${strongKey() ? "are accepted: this server has its own encryption key. They never leave it, even if you allow documents in off-site copies." : "need the server's own encryption key first (TOKEN_KEY on Railway). Until then, keep only the details here, not the file."}</li></ul>`, { ico: "shield" })}`;
  },
  mount: () => { if (!connectionsCache.data) loadConnections(); },
};
R.forms["doc-q"] = (f) => { const p = { ...(H.ctx().params || {}) }; const q = f.elements.q.value.trim(); if (q) p.q = q; else delete p.q; H.setRouteParams(p); return false; };
R.acts["doc-col"] = (el) => { const p = { ...(H.ctx().params || {}) }; if (el.dataset.v && p.col !== el.dataset.v) p.col = el.dataset.v; else delete p.col; H.setRouteParams(p); return false; };
// a local guess from the words you typed (no AI, nothing sent): it only fills the choice, you still save
R.acts["doc-sug"] = (el) => { const f = el.closest("form"); const c = suggestCategory(f.elements.title.value, f.elements.issuer.value); if (c && f.elements.category.querySelector(`option[value="${c}"]`)) { f.elements.category.value = c; H.toast(`Looks like ${CATS[c] || c}`); } else H.toast("No suggestion from those words"); return false; };
// renewed: a new record that remembers the old one (the old one stays, with its file, in the history)
R.acts["doc-renew"] = (el) => { const d = byId(H.state(), "doc", el.dataset.id); if (d) H.openPanel({ kind: "docedit", doc: { id: null, title: d.title, category: d.category, issuer: d.issuer, holder: d.holder, collection: d.collection, tags: d.tags, identity: d.identity, remindDays: d.remindDays, renewedFrom: d.id } }); return false; };
R.acts["doc-new"] = () => { H.openPanel({ kind: "docedit", doc: { id: null, title: "", category: "insurance" } }); return false; };
R.acts["doc-edit"] = (el) => { const d = byId(H.state(), "doc", el.dataset.id); if (d) H.openPanel({ kind: "docedit", doc: { ...d } }); return false; };
R.panels.docedit = (ctx, p) => {
  const d = p.doc;
  const idOk = strongKey();
  return `<form class="qk hq-form" data-form="docedit">
    <header><div><div class="eyebrow">Document</div><h2>${esc(d.id ? d.title : "Add a document")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="hq-fields">
      <label class="field wide"><span>What it is</span><span class="inp"><input name="title" value="${esc(d.title)}" maxlength="200" required placeholder="e.g. Car insurance card" data-focus></span></label>
      <label class="field"><span>Kind <button type="button" class="linkish small" data-act="doc-sug">Suggest</button></span><span class="inp"><select name="category">${Object.entries(CATS).map(([v, l]) => `<option value="${v}"${d.category === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      <label class="field"><span>From (issuer)</span><span class="inp"><input name="issuer" value="${esc(d.issuer || "")}" maxlength="120"></span></label>
      <label class="field"><span>Last 4 of its number (optional)</span><span class="inp"><input name="number4" value="${esc(d.number4 || "")}" maxlength="4" inputmode="numeric" pattern="[0-9A-Za-z]{0,4}"></span></label>
      <label class="field"><span>Expires</span><span class="inp"><input type="date" name="expires" value="${esc(d.expires || "")}"></span></label>
      <label class="field"><span>Remind me (days before)</span><span class="inp"><input type="number" name="remindDays" min="0" max="365" value="${esc(d.remindDays ?? 60)}"></span></label>
      <label class="field"><span>Issued</span><span class="inp"><input type="date" name="issued" value="${esc(d.issued || "")}"></span></label>
      <label class="field"><span>Whose (optional)</span><span class="inp"><input name="holder" value="${esc(d.holder || "")}" maxlength="80" placeholder="Me, a family member…"></span></label>
      <label class="field"><span>Folder (optional)</span><span class="inp"><input name="collection" value="${esc(d.collection || "")}" maxlength="80" list="doc-cols"><datalist id="doc-cols">${collections(list(ctx.state, "doc")).map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></span></label>
      <label class="field"><span>Tags</span><span class="inp"><input name="tags" value="${esc((d.tags || []).join(", "))}" placeholder="Separate with commas"></span></label>
      <label class="field wide"><span>Replaces an older one (renewal history)</span><span class="inp"><select name="renewedFrom"><option value="">—</option>${list(ctx.state, "doc").filter((x) => x.id !== d.id).map((x) => `<option value="${esc(x.id)}"${d.renewedFrom === x.id ? " selected" : ""}>${esc(x.title)}${x.expires ? ` (expires ${esc(x.expires)})` : ""}</option>`).join("")}</select></span></label>
      <label class="chk hq-chk wide"><input type="checkbox" name="identity"${d.identity ? " checked" : ""}${idOk || d.identity ? "" : " disabled"}><i></i>Identity document (passport, licence, ID card)${idOk ? "" : " · needs TOKEN_KEY on the server before a file can be added"}</label>
      <label class="field wide"><span>${d.file ? `File: ${esc(d.fileName || "")} (${kb(d.size || 0)}). Choose another to replace it` : "File (optional): PDF, PNG, JPEG, WebP or HEIC, up to 15 MB"}</span><span class="inp"><input type="file" name="file" accept="application/pdf,image/png,image/jpeg,image/webp,image/heic,.heic"></span></label><div class="cam-row wide">${cameraButton("file")}<span class="hint small">On a phone or tablet: the photo goes into the file field above, then Save.</span></div>
      <label class="field wide"><span>Notes</span><span class="inp ta"><textarea name="notes" rows="3" maxlength="4000">${esc(d.notes || "")}</textarea></span></label>
    </div>
    <p class="hint small">Don't put full ID or account numbers in the notes: the last four digits are enough to recognise it.</p>
    <footer>${d.id ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="doc" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">${d.id ? "Save" : "Add"}</button></footer>
  </form>`;
};
R.forms.docedit = async (f) => {
  const p = H.panel(); if (!p) return;
  const d = p.doc;
  const v = (n) => f.elements[n]?.value?.trim() || undefined;
  const identity = f.elements.identity?.checked || false;
  const file = f.elements.file?.files?.[0];
  const btn = f.querySelector('button[type="submit"]');
  let info = null;
  if (file) {
    if (file.size > 15 * 1048576) { H.toast("That file is over 15 MB"); return; }
    if (btn) { btn.disabled = true; btn.textContent = "Encrypting and saving…"; }
    try { info = await uploadDocFile(file, { identity }); } catch (e) { H.toast(e.message); if (btn) { btn.disabled = false; btn.textContent = d.id ? "Save" : "Add"; } return; }
  }
  H.leaveDemo?.();
  const old = d.file;
  const rec = saveRecord("doc", { ...d, id: d.id || newId("dc"), title: v("title"), category: v("category"), issuer: v("issuer"), number4: v("number4"), expires: v("expires"), remindDays: Number(v("remindDays")) || 0, notes: v("notes"), identity,
    issued: v("issued"), holder: v("holder"), collection: v("collection"), renewedFrom: v("renewedFrom"), tags: (v("tags") || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
    ...(info ? { file: info.id, fileName: info.name, mime: info.mime, size: info.size, sha: info.sha } : {}) });
  if (rec) {
    if (info && old && old !== info.id) H.api.deleteDocFile?.(old).catch(() => {});
    H.closePanel(); H.toast(d.id ? "Saved" : "Document added");
  }
};

/* ── purchases ── */
const STATUS = { ordered: ["Ordered", "calm"], shipped: ["Shipped", "warn"], delivered: ["Delivered", "ok"], returned: ["Returned", "calm"], cancelled: ["Cancelled", "calm"], unknown: ["Status unknown", "calm"], wishlist: ["Wishlist", "calm"] };
R.pages.purchases = {
  title: "Purchases",
  render: (ctx) => {
    const k = ctx.today, cur = hqOf(ctx.state).wealth.currency;
    const ps = list(ctx.state, "purchase").sort((a, b) => ((b.date || "") > (a.date || "") ? 1 : -1));
    const wish = ps.filter((p) => p.status === "wishlist").sort((a, b) => ({ high: 0, medium: 1, low: 2, "": 3 }[a.priority || ""] - { high: 0, medium: 1, low: 2, "": 3 }[b.priority || ""]));
    const refunds = ps.filter((p) => p.status !== "wishlist" && (p.refund === "pending" || p.disputed));
    const open = ps.filter((p) => (p.status === "ordered" || p.status === "shipped") && !refunds.includes(p));
    const windows = ps.filter((p) => p.status === "delivered" && p.returnBy && p.returnBy >= k && !refunds.includes(p));
    const rest = ps.filter((p) => !open.includes(p) && !windows.includes(p) && !wish.includes(p) && !refunds.includes(p));
    const refundDone = ps.filter((p) => p.refund === "completed");
    const row = (p) => {
      const [label, cls] = STATUS[p.status] || STATUS.unknown;
      const link = trackingLink(p.carrier, p.tracking);
      return `<li class="pu">
        <div class="pu-b"><b>${esc(p.item)}</b><span>${[p.merchant, p.date ? shortDate(p.date) : "", p.orderId ? `Order ${p.orderId}` : ""].filter(Boolean).map(esc).join(" · ")}</span>
          <em><span class="hq-chip ${cls}">${label}</span>${p.evidence ? ` per the email of ${esc(shortDate(p.statusAt || p.date || k))}: ${esc(p.evidence)}` : p.statusAt ? ` as you set it on ${esc(shortDate(p.statusAt))}` : ""}</em>
          ${p.tracking ? `<em>${esc(p.carrier || "Carrier")} ${esc(p.tracking)}${link ? ` · <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">check with ${esc(p.carrier)}</a>` : ""}</em>` : ""}
          ${p.returnBy ? `<em class="${p.returnBy >= k && daysBetween(k, p.returnBy) <= 7 ? "warn" : ""}">Returns until ${esc(shortDate(p.returnBy))}${p.returnBy >= k ? ` (${plural(daysBetween(k, p.returnBy), "day")} left)` : " (closed)"}</em>` : ""}
          ${p.warrantyUntil ? `<em>Warranty until ${esc(shortDate(p.warrantyUntil))}</em>` : ""}</div>
        <span class="pu-amt">${p.amount ? money(Math.abs(p.amount), p.currency || cur) : ""}</span>
        <div class="pu-a">${p.status === "shipped" ? `<button type="button" class="btn sm" data-act="pu-status" data-id="${esc(p.id)}" data-v="delivered">It arrived</button>` : ""}<button type="button" class="btn sm ghost" data-act="hq-edit" data-kind="purchase" data-id="${esc(p.id)}">${icon("edit")}</button></div>
      </li>`;
    };
    return `${header(ctx, { title: "Purchases", sub: "What you've bought and where it stands, as far as your emails say. Ash HQ doesn't track parcels, place orders or start returns.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="purchase" data-preset='${esc(JSON.stringify({ date: k, status: "ordered" }))}'>${icon("plus")}<span>Add a purchase</span></button>` })}
      ${ps.length ? "" : `<section class="card">${empty({ ico: "box", title: "No purchases yet", text: "Open an order, receipt or shipping email in the Inbox and choose “Track this order” at the top of the email, or add one by hand. Return windows show up in the Action Center before they close." })}</section>`}
      ${refunds.length ? section("Refunds and disputes in progress", `<p class="hint small">A pending refund isn't counted as money back until it's marked completed.</p><ul class="pu-list">${refunds.map(row).join("")}</ul>`, { ico: "undo" }) : ""}
      ${open.length ? section("On the way", `<ul class="pu-list">${open.map(row).join("")}</ul>`, { ico: "box" }) : ""}
      ${windows.length ? section("Can still be returned", `<ul class="pu-list">${windows.map(row).join("")}</ul>`, { ico: "history" }) : ""}
      ${rest.length ? section("Earlier", `<ul class="pu-list">${rest.slice(0, 60).map(row).join("")}</ul>`, { ico: "receipt" }) : ""}
      ${refundDone.length ? `<p class="hint small">${plural(refundDone.length, "completed refund")}: ${esc(money(refundDone.reduce((a, p) => a + (p.refundAmount || 0), 0), cur))} back (the amounts you recorded).</p>` : ""}
      ${wish.length ? section("Wishlist", `<p class="hint small">Things you might buy. Nothing is bought, tracked for price or counted as spending.</p><ul class="pu-list">${wish.map(row).join("")}</ul>`, { ico: "star" }) : ""}`;
  },
};
R.acts["pu-status"] = (el) => {
  const p = byId(H.state(), "purchase", el.dataset.id); if (!p) return false;
  const k = H.ctx().today;
  const days = Number((p.notes || "").match(/returns within (\d+) days/i)?.[1]) || 0;
  saveRecord("purchase", { ...p, status: el.dataset.v, statusAt: k, evidence: undefined, returnBy: p.returnBy || (days ? addDays(k, days) : undefined) }, { silent: true });
  H.toast(days ? `Marked delivered. Returns open until ${shortDate(addDays(k, days))}.` : "Marked delivered");
  return false;
};

/* ── from the Inbox: an order → a purchase; a booking → a trip ── */
const msgInput = (t, messages) => (messages || []).map((m) => ({ id: t.id, subject: m.subject || t.subject, text: m.text || m.snippet || "", from: m.from || t.from, date: m.date || t.date }));
/** Bookings read from a thread, newest message last, one per confirmation (a later email about the same booking wins). */
function threadBookings(t, messages) {
  const byKey = new Map();
  for (const p of msgInput(t, messages).flatMap(bookingsFrom)) byKey.set(`${p.type}|${p.confirmation || p.name}`, p);
  return [...byKey.values()];
}
R.mailExtras = (t, messages) => {
  const st = H.state();
  const out = [];
  const found = msgInput(t, messages).map(orderFrom).filter(Boolean);
  if (found.length) {
    const o = found.reduce((a, b) => ({ ...a, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v != null)) }), {});
    const have = list(st, "purchase").find((p) => (o.orderId && p.orderId === o.orderId) || p.fromMail === t.id);
    const newer = have && o.status && o.status !== have.status && (!have.statusAt || (o.statusAt || "") >= have.statusAt) && ["ordered", "shipped", "delivered", "returned", "cancelled"].indexOf(o.status) > ["ordered", "shipped", "delivered", "returned", "cancelled"].indexOf(have.status);
    out.push(have ? `<button type="button" class="ix-made" data-act="hq-edit" data-kind="purchase" data-id="${esc(have.id)}">${icon("box")}<span>Purchase: <b>${esc(have.item)}</b> · ${esc((STATUS[have.status] || STATUS.unknown)[0])}</span></button>${newer ? `<button type="button" class="btn sm" data-act="pu-from-mail" data-id="${esc(have.id)}">Update to “${esc(STATUS[o.status][0])}” (this email says ${esc(o.evidence || "so")})</button>` : ""}`
      : `<button type="button" class="btn sm" data-act="pu-from-mail">${icon("box")}<span>Track this order</span></button>`);
  } else if ((t.cats || []).includes("receipts") && !(t.cats || []).includes("finance")) {
    // sorted as an order or receipt but nothing readable in it (an image-only email, an unusual layout): still one tap,
    // unless this email already became a purchase. Not for money mail (a bank or broker "receipt" isn't an order)
    const have = list(st, "purchase").find((p) => p.fromMail === t.id);
    out.push(have ? `<button type="button" class="ix-made" data-act="hq-edit" data-kind="purchase" data-id="${esc(have.id)}">${icon("box")}<span>Purchase: <b>${esc(have.item)}</b></span></button>`
      : `<button type="button" class="btn sm" data-act="pu-from-mail">${icon("box")}<span>Track as an order</span></button>`);
  }
  const props = threadBookings(t, messages);
  if (props.length) {
    const plans = props.map((p) => proposalPlan(p, { reservations: list(st, "reservation", { archived: true }), trips: list(st, "trip") }));
    const done = plans.every((x) => x.action === "same");
    const ex = plans.find((x) => x.existing);
    out.push(done && ex ? `<a class="ix-made" href="#/trip?id=${encodeURIComponent(ex.existing.tripId || "")}&tab=reservations">${icon("plane")}<span>Already in Travel: <b>${esc(ex.existing.name)}</b></span></a>`
      : `<button type="button" class="btn sm" data-act="trip-from-mail">${icon("plane")}<span>${plans.some((x) => x.action === "cancel") ? "Apply the cancellation" : plans.some((x) => x.action === "update") ? "Update the booking" : `Add ${props.length === 1 ? `the ${(RES_TYPES[props[0].type]?.label || "booking").toLowerCase()}` : `${props.length} bookings`} to a trip`}</span></button>`);
  }
  return out.join("");
};
const openThread = () => R.inboxOpen?.() || null;
R.acts["pu-from-mail"] = (el) => {
  const o0 = openThread(); if (!o0) return false;
  const { thread: t, messages } = o0;
  const o = msgInput(t, messages).map(orderFrom).filter(Boolean).reduce((a, b) => ({ ...a, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v != null)) }), {});
  const have = el.dataset.id && byId(H.state(), "purchase", el.dataset.id);
  if (have) {
    const k = H.ctx().today;
    saveRecord("purchase", { ...have, status: o.status, evidence: o.evidence, statusAt: o.statusAt, carrier: have.carrier || o.carrier || undefined, tracking: have.tracking || o.tracking || undefined, returnBy: have.returnBy || (o.status === "delivered" && o.returnDays ? addDays(o.statusAt || k, o.returnDays) : undefined) }, { silent: true });
    H.toast(`Updated to “${STATUS[o.status][0]}”, from this email`);
    return false;
  }
  const shop = o.merchant || t.from?.name || (t.from?.email || "").split("@")[1] || "";
  H.runAct("hq-new", { kind: "purchase", preset: JSON.stringify({ item: o.item || `Order${o.orderId ? ` ${o.orderId}` : ""} from ${shop || "a shop"}`, merchant: shop || undefined, date: String(t.date || "").slice(0, 10) || H.ctx().today, amount: o.amount ? -Math.abs(o.amount) : undefined, currency: o.currency || undefined, orderId: o.orderId || undefined, status: o.status || "unknown", evidence: o.evidence || undefined, statusAt: o.statusAt || undefined, carrier: o.carrier || undefined, tracking: o.tracking || undefined, fromMail: t.id, notes: o.returnDays ? `Returns within ${o.returnDays} days of delivery (as the email says).` : undefined }) });
  return false;
};
R.acts["trip-from-mail"] = () => {
  const o0 = openThread(); if (!o0) return false;
  const props = threadBookings(o0.thread, o0.messages);
  const st = H.state();
  const plans = props.map((p) => proposalPlan(p, { reservations: list(st, "reservation", { archived: true }), trips: list(st, "trip") }));
  H.openPanel({ kind: "tripadd", props, plans, subject: o0.thread.subject, trip: plans.find((x) => x.trip)?.trip?.id || "new" });
  return false;
};
const ACTION = { create: "New booking", review: "Check before adding", update: "Changes a booking you have", cancel: "Cancels a booking you have", same: "Already in Travel" };
R.panels.tripadd = (ctx, p) => {
  const k = ctx.today;
  const trips = list(ctx.state, "trip").filter((x) => x.status !== "cancelled" && (!x.end || x.end >= addDays(k, -30)));
  const adding = p.plans.some((x) => x.action === "create" || x.action === "review");
  const row = (pr, i) => {
    const pl = p.plans[i], ty = RES_TYPES[pr.type] || RES_TYPES.other;
    const when = pr.start ? `${shortDate(pr.start.slice(0, 10))}${pr.start.slice(11, 16) !== "00:00" ? ` ${pr.start.slice(11, 16)}` : ""}${pr.end ? ` → ${shortDate(pr.end.slice(0, 10))}${pr.end.slice(11, 16) && pr.end.slice(11, 16) !== "00:00" ? ` ${pr.end.slice(11, 16)}` : ""}` : ""}` : "date not stated";
    return `<li class="mb-p ${pl.action}" style="--rc:${ty.color}"><label class="dlp-row"><input type="checkbox" name="take" value="${i}"${pl.action === "same" ? " disabled" : " checked"}><span>
      <b>${icon(ty.ico)} ${esc(pr.name)}</b>
      <small>${esc([ty.label, when, pr.confirmation ? `ref ${pr.confirmation}` : "", pr.amount != null ? money(pr.amount, pr.currency || "USD") : ""].filter(Boolean).join(" · "))}</small>
      <em class="mb-a">${esc(ACTION[pl.action])}${pl.changed?.length ? `: ${esc(pl.changed.map((c) => c.k).join(", "))}` : ""}</em>
      ${pr.uncertain?.length ? `<em class="mb-u">${icon("alert")} Not in the email: ${esc(pr.uncertain.join(", "))}</em>` : ""}
      ${pr.segments?.length > 1 ? `<small>${esc(pr.segments.map((s) => `${s.carrier || ""}${s.number || ""} ${s.from || s.fromName || "?"}→${s.to || s.toName || "?"}`).join(" · "))}</small>` : ""}
    </span></label></li>`;
  };
  return `<div class="qk mb">
    <header><div><div class="eyebrow">From “${esc(p.subject)}”</div><h2>Bookings in this email</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <ul class="mb-list">${p.props.map(row).join("")}</ul>
    <p class="hint small">Read from the email as written: nothing is looked up or guessed, and what the email doesn't say is left blank. Check times with the airline or hotel. The email itself can't make Ash HQ do anything.</p>
    ${adding ? `<label class="field"><span>Trip</span><span class="inp"><select data-trip-pick><option value="new"${p.trip === "new" ? " selected" : ""}>A new trip</option>${trips.map((x) => `<option value="${esc(x.id)}"${p.trip === x.id ? " selected" : ""}>${esc(x.name)}${x.start ? ` (${esc(shortDate(x.start))})` : ""}</option>`).join("")}</select></span></label>
      ${p.plans.find((x) => x.tripWhy) ? `<p class="hint small">Suggested because ${esc(p.plans.find((x) => x.tripWhy).tripWhy.toLowerCase())}.</p>` : ""}` : ""}
    <div class="formfoot"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" data-act="trip-add-go">Apply</button></div>
  </div>`;
};
document.addEventListener("change", (e) => { const p = H?.panel?.(); if (p?.kind === "tripadd" && e.target.matches("[data-trip-pick]")) { p.trip = e.target.value; } });
R.acts["trip-add-go"] = (el) => {
  const p = H.panel(); if (!p) return false;
  H.leaveDemo?.();
  const box = el.closest(".qk");
  const take = new Set([...box.querySelectorAll('input[name="take"]:checked')].map((x) => Number(x.value)));
  const st = H.state();
  let trip = p.trip !== "new" ? byId(st, "trip", p.trip) : null;
  const toAdd = p.props.map((pr, i) => ({ pr, pl: p.plans[i], i })).filter((x) => take.has(x.i));
  if (!toAdd.length) { H.closePanel(); return false; }
  if (!trip && toAdd.some((x) => x.pl.action === "create" || x.pl.action === "review")) {
    const dates = toAdd.flatMap((x) => [x.pr.start, x.pr.end]).filter(Boolean).map((d) => d.slice(0, 10)).sort();
    const fl = toAdd.find((x) => x.pr.type === "flight")?.pr;
    const dest = fl?.segments?.find((s) => s.dir !== "connect")?.to || toAdd[0].pr.name;
    trip = saveRecord("trip", { name: `Trip to ${dest}`, destination: dest, start: dates[0], end: dates.at(-1), status: "booked", migratedAt: new Date().toISOString() }, { silent: true });
  }
  let n = 0;
  for (const { pr, pl } of toAdd) {
    if (pl.action === "cancel" && pl.existing) { saveRecord("reservation", { ...pl.existing, status: "cancelled", notes: [pl.existing.notes, `Cancelled per the email “${p.subject}”.`].filter(Boolean).join("\n") }, { silent: true, by: "mail" }); n++; continue; }
    if (pl.action === "update" && pl.existing) {
      const patch = Object.fromEntries((pl.changed || []).map((c) => [c.k, c.k === "segments" ? pr.segments : c.to]));
      saveRecord("reservation", { ...pl.existing, ...patch, status: pl.existing.status === "cancelled" ? "confirmed" : pl.existing.status === "tentative" ? "confirmed" : pl.existing.status, notes: [pl.existing.notes, `Updated from the email “${p.subject}”.`].filter(Boolean).join("\n") }, { silent: true, by: "mail" });
      n++; continue;
    }
    if (pl.action === "same") continue;
    saveRecord("reservation", toReservation(pr, { tripId: trip?.id, subject: p.subject }), { silent: true, by: "mail" });
    n++;
  }
  if (trip) { const dates = toAdd.flatMap((x) => [x.pr.start, x.pr.end]).filter(Boolean).map((d) => d.slice(0, 10)).sort(); const cur = byId(H.state(), "trip", trip.id); if (cur && dates.length) saveRecord("trip", { ...cur, start: [cur.start, dates[0]].filter(Boolean).sort()[0], end: [cur.end, dates.at(-1)].filter(Boolean).sort().at(-1), status: ["idea", "planned"].includes(cur.status) ? "booked" : cur.status }, { silent: true }); }
  H.closePanel();
  H.toast(`${plural(n, "booking")} ${n === 1 ? "is" : "are"} in Travel now${trip ? ` · ${trip.name}` : ""}`);
  return false;
};

/* ── what needs you: expiring documents, closing return windows ── */
R.extraActions = (ctx) => {
  const k = ctx.today, out = [];
  for (const d of list(ctx.state, "doc")) {
    if (!d.expires) continue;
    const n = daysBetween(k, d.expires);
    if (n > (d.remindDays || 60) || n < -30) continue;
    out.push({ key: `doc:${d.id}:${d.expires}`, dept: "lifestyle", ico: "file", when: n <= 14 ? "now" : "soon", weight: n < 0 ? 6 : 3, title: n < 0 ? `${d.title} expired` : `${d.title} expires ${relDays(d.expires, k)}`, sub: `${shortDate(d.expires)}${d.issuer ? ` · ${d.issuer}` : ""}`, primary: { label: "Open", act: "doc-edit", data: { id: d.id } } });
  }
  for (const p of list(ctx.state, "purchase")) {
    if (p.status !== "delivered" || !p.returnBy || p.returnBy < k) continue;
    const n = daysBetween(k, p.returnBy);
    if (n > 7) continue;
    out.push({ key: `return:${p.id}:${p.returnBy}`, dept: "lifestyle", ico: "box", when: n <= 2 ? "now" : "soon", weight: 3, title: `Return window for ${p.item} closes ${relDays(p.returnBy, k)}`, sub: `${p.merchant || ""}${p.merchant ? " · " : ""}only if you want to return it`, primary: { label: "Open", href: "#/purchases" } });
  }
  return out;
};
