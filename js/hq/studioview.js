/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Projects (#/projects?v=list|board|timeline), Collections
   (#/collections?c=) and Digital life (#/digital). Logic in studio.js.
   Projects are personal: business work stays in Specular HQ.
   Digital life keeps references only: text that looks like a password,
   recovery code or seed phrase is refused before it's saved.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, relDays, shortDate, money, bar, MO } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { hue } from "./ix.js";
import { PROJECT_STATUS, projectView, board, projectTimeline, collectionStats, looksSecret, digitalChecklist } from "./studio.js";
import { daysBetween } from "./recur.js";

const PS = { idea: "Ideas", planned: "Planned", active: "Active", paused: "Paused", done: "Done", dropped: "Dropped" };
const seg = (key, val, opts) => `<div class="kx-seg sm mdr-tabs" role="group">${opts.map(([v, l, ico]) => `<button type="button" class="kx-sgb${val === v ? " on" : ""}" aria-pressed="${val === v}" data-act="st-p" data-k="${key}" data-v="${v}">${ico ? icon(ico) : ""}<span>${l}</span></button>`).join("")}</div>`;
R.acts["st-p"] = (el) => { const p = { ...(H.ctx().params || {}) }; if (el.dataset.v) p[el.dataset.k] = el.dataset.v; else delete p[el.dataset.k]; H.setRouteParams(p); return false; };

/* ══ projects ══════════════════════════════════════════════════════════ */
R.pages.projects = {
  title: "Projects",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, cur = hqOf(st).wealth.currency;
    const all = list(st, "project"), v = ["list", "board", "timeline"].includes(ctx.params?.v) ? ctx.params.v : "board";
    const card = (p) => { const pv = projectView(p, all, cur); return `<button type="button" class="pj-c st-${esc(p.status || "idea")}" data-act="hq-edit" data-kind="project" data-id="${esc(p.id)}" style="--h:${hue(p.kind || p.id)}">
      <b>${esc(p.title)}</b><small>${esc([p.kind, p.target ? `by ${shortDate(p.target)}` : ""].filter(Boolean).join(" · "))}</small>
      ${pv.frac != null ? bar(pv.frac, pv.basis === "milestones" ? `${pv.done} of ${pv.total} milestones` : pv.basis === "checklist" ? `${pv.done} of ${pv.total} done` : "Done") : ""}
      ${p.budget != null ? `<span class="pj-b${pv.over ? " over" : ""}">${money(pv.spent, pv.currency)} of ${money(p.budget, pv.currency)}${pv.over ? ` · ${money(pv.over, pv.currency)} over` : ""}</span>` : pv.spent ? `<span class="pj-b">${money(pv.spent, pv.currency)} spent</span>` : ""}
      ${pv.blockedBy.length ? `<span class="pj-w">${icon("link")}Waits on ${esc(pv.blockedBy.join(", "))}</span>` : ""}
      ${p.status !== "done" && p.status !== "dropped" ? `<span class="pj-mv">${PROJECT_STATUS.indexOf(p.status || "idea") > 0 ? `<i data-act="pj-mv" data-id="${esc(p.id)}" data-d="-1" role="button" tabindex="0" aria-label="Move back">${icon("chevl")}</i>` : ""}<i data-act="pj-mv" data-id="${esc(p.id)}" data-d="1" role="button" tabindex="0" aria-label="Move forward">${icon("chevr")}</i></span>` : ""}
    </button>`; };
    let body = "";
    if (!all.length) body = section("", empty({ ico: "layers", title: "Your projects studio", text: "Creative, home, learning and side projects: milestones, a checklist, a budget, resources. Work for the business stays in Specular HQ.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="project">Start a project</button>` }));
    else if (v === "board") { const b = board(all); body = `<div class="pj-board">${PROJECT_STATUS.filter((s) => s !== "dropped" || b.dropped.length).map((s) => `<section class="pj-col"><h2>${PS[s]} <small>${b[s].length}</small></h2>${b[s].map(card).join("") || `<p class="hint small">—</p>`}</section>`).join("")}</div>`; }
    else if (v === "list") body = section("All projects", `<div class="pj-list">${all.slice().sort((a, b) => PROJECT_STATUS.indexOf(a.status) - PROJECT_STATUS.indexOf(b.status) || a.title.localeCompare(b.title)).map(card).join("")}</div>`, { ico: "list" });
    else {
      const tl = projectTimeline(all, k), span = Math.max(1, daysBetween(tl.from, tl.to)), X = (d) => `${(Math.max(0, Math.min(span, daysBetween(tl.from, d))) / span) * 100}%`;
      body = section("Timeline", `${tl.bars.length ? `<ol class="pj-tl">${tl.bars.map(({ p, a, b }) => `<li><span class="pj-tn">${esc(p.title)}</span><span class="pj-tt"><i class="pj-now" style="left:${X(k)}"></i><button type="button" class="pj-bar st-${esc(p.status)}" style="left:${X(a)};width:calc(${X(b)} - ${X(a)} + 6px);--h:${hue(p.kind || p.id)}" data-act="hq-edit" data-kind="project" data-id="${esc(p.id)}" title="${esc(`${shortDate(a)} → ${shortDate(b)}`)}"></button>${(p.milestones || []).filter((m) => m.due).map((m) => `<i class="pj-ms${m.done ? " done" : ""}" style="left:${X(m.due)}" title="${esc(`${m.title}: ${shortDate(m.due)}`)}"></i>`).join("")}</span></li>`).join("")}</ol><p class="hint small">${esc(shortDate(tl.from))} ${tl.from.slice(0, 4)} to ${esc(shortDate(tl.to))} ${tl.to.slice(0, 4)}. Dots are milestones; the line is today.</p>` : `<p class="hint small">Give projects a start or target date to see them here.</p>`}${tl.undated.length ? `<p class="hint small">Without dates: ${tl.undated.map((p) => esc(p.title)).join(", ")}.</p>` : ""}`, { ico: "timeline" });
    }
    return `${header(ctx, { title: "Projects", sub: "Personal, creative, home and learning projects. Business work stays in Specular HQ.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="project">${icon("plus")}<span>New project</span></button>` })}
      ${all.length ? seg("v", v, [["board", "Board", "grid"], ["list", "List", "list"], ["timeline", "Timeline", "timeline"]]) : ""}${body}`;
  },
};
R.acts["pj-mv"] = (el) => {
  const p = byId(H.state(), "project", el.dataset.id); if (!p) return false;
  const i = Math.max(0, Math.min(PROJECT_STATUS.length - 2, PROJECT_STATUS.indexOf(p.status || "idea") + Number(el.dataset.d)));
  const status = PROJECT_STATUS[i];
  saveRecord("project", { ...p, status, doneOn: status === "done" ? H.ctx().today : p.doneOn }, { silent: true });
  return false;
};

/* ══ collections ═══════════════════════════════════════════════════════ */
R.pages.collections = {
  title: "Collections",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const cols = list(st, "collection"), items = list(st, "collectible");
    const sel = cols.find((c) => c.id === ctx.params?.c) || null;
    if (!cols.length) return `${header(ctx, { title: "Collections" })}${section("", empty({ ico: "gem", title: "What you collect", text: "Books, watches, fragrances, records, games: whatever you keep, with photos, what you paid and (if you like) an estimated value with its source.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="collection">Start a collection</button>` }))}`;
    if (!sel) {
      return `${header(ctx, { title: "Collections", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="collection">${icon("plus")}<span>New collection</span></button>` })}
        <div class="cl-grid">${cols.map((c) => { const mine = items.filter((i) => i.collectionId === c.id), s = collectionStats(mine, k), pics = mine.filter((i) => i.photo).slice(0, 4); return `<button type="button" class="cl-card" data-act="st-p" data-k="c" data-v="${esc(c.id)}" style="--h:${hue(c.type || c.name)}">
          <span class="cl-pics">${pics.length ? pics.map((i) => `<i style="background-image:url('${esc(i.photo)}')"></i>`).join("") : `<em>${icon("gem")}</em>`}</span>
          <b>${esc(c.name)}</b><small>${plural(s.owned, "item")}${s.wishlist ? ` · ${s.wishlist} wanted` : ""}</small></button>`; }).join("")}</div>`;
    }
    const mine = items.filter((i) => i.collectionId === sel.id), s = collectionStats(mine, k);
    const shown = mine.filter((i) => (ctx.params?.s || "owned") === "all" || (i.status || "owned") === (ctx.params?.s || "owned"));
    return `${header(ctx, { title: sel.name, eyebrow: "Collections", actions: `<button type="button" class="btn" data-act="hq-edit" data-kind="collection" data-id="${esc(sel.id)}">${icon("edit")}<span>Collection</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="collectible" data-preset='${esc(JSON.stringify({ collectionId: sel.id, status: "owned" }))}'>${icon("plus")}<span>Add an item</span></button>` })}
      <p><button type="button" class="linkish" data-act="st-p" data-k="c" data-v="">${icon("chevl")} All collections</button></p>
      <div class="wdr-stats">${[["Items", s.owned], ["Paid", Object.entries(s.paid).map(([c, v]) => money(v, c, { cents: false })).join(" + ") || "—"], ["Estimated value", Object.entries(s.value).map(([c, v]) => money(v, c, { cents: false })).join(" + ") || "—"], ["Wishlist", s.wishlist]].map(([l, v]) => `<div><b>${esc(String(v))}</b><span>${l}</span></div>`).join("")}</div>
      ${s.valued ? `<p class="hint small">Estimated value is what you entered for ${plural(s.valued, "item")}, each with its source and date${s.stale ? `; ${plural(s.stale, "estimate")} over a year old` : ""}${s.unvalued ? `; ${s.unvalued} without an estimate aren't counted` : ""}. It isn't a valuation or a price you'd get.</p>` : ""}
      ${seg("s", ctx.params?.s || "owned", [["owned", "Owned"], ["wishlist", "Wishlist"], ["all", "All"]])}
      ${shown.length ? `<div class="wdr-grid">${shown.map((i) => `<article class="wdr-c"><button type="button" class="wdr-open" data-act="hq-edit" data-kind="collectible" data-id="${esc(i.id)}" aria-label="Edit ${esc(i.name)}">${i.photo ? `<span class="wdr-ph" style="background-image:url('${esc(i.photo)}')"></span>` : `<span class="wdr-ph none" style="--h:${hue(i.name)}">${icon("gem")}</span>`}</button>
        <div class="wdr-m"><b>${esc(i.name)}</b><small>${esc([i.condition, (i.attrs || []).slice(0, 2).map((a) => (a.v ? `${a.k}: ${a.v}` : a.k)).join(" · ")].filter(Boolean).join(" · "))}</small>
        <span class="wdr-cw">${i.value != null ? `${money(i.value, i.currency || "USD", { cents: false })} <em>est.${i.valueDate ? ` ${esc(i.valueDate.slice(0, 7))}` : ""}</em>` : i.price != null ? `${money(i.price, i.currency || "USD", { cents: false })} <em>paid</em>` : ""}</span></div>
        <button type="button" class="wdr-pbtn" data-act="cl-photo" data-id="${esc(i.id)}" aria-label="Photo of ${esc(i.name)}">${icon("camera")}</button></article>`).join("")}</div>` : section("", `<p class="hint">Nothing here yet.</p>`)}`;
  },
};
R.acts["cl-photo"] = (el) => {
  const id = el.dataset.id, inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
  inp.onchange = () => { const file = inp.files?.[0]; if (!file) return; const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const S = 240, c = document.createElement("canvas"), s = Math.min(img.width, img.height); c.width = S; c.height = S; c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, S, S); URL.revokeObjectURL(url);
      let data = c.toDataURL("image/jpeg", 0.8); if (data.length > 69000) data = c.toDataURL("image/jpeg", 0.6); if (data.length > 69000) { H.toast("That photo is too detailed; try another"); return; }
      const rec = byId(H.state(), "collectible", id); if (rec) saveRecord("collectible", { ...rec, photo: data }, { silent: true }) && H.toast("Photo saved"); };
    img.onerror = () => { URL.revokeObjectURL(url); H.toast("That file couldn't be read as a picture"); }; img.src = url; };
  inp.click(); return false;
};

/* ══ digital life ══════════════════════════════════════════════════════ */
const DK = { account: "Accounts", service: "Services", software: "Software", device: "Devices", domain: "Domains", license: "Licences", asset: "Digital assets" };
R.pages.digital = {
  title: "Digital life",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, items = list(st, "digital");
    const chk = digitalChecklist(items, k);
    const by = {}; for (const d of items) (by[d.kind || "account"] ||= []).push(d);
    return `${header(ctx, { title: "Digital life", sub: "Accounts, devices, domains and licences, and what would happen to them. Where a password lives, never the password.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="digital">${icon("plus")}<span>Add</span></button>` })}
      <p class="dg-note">${icon("lock")} Ash never stores passwords, recovery codes or seed phrases, and refuses text that looks like one. Note which password-manager entry holds it instead.</p>
      ${items.length ? `${section("Security checklist", chk.length ? `<ul class="mdr-list">${chk.map((c) => `<li class="dg-${c.level}"><button type="button" class="mdr-row" data-act="hq-edit" data-kind="digital" data-id="${esc(c.rec.id)}"><span class="mdr-i">${icon(c.level === "todo" ? "alert" : c.level === "check" ? "question" : "info")}</span><span><b>${esc(c.text)}</b><small>${c.level === "todo" ? "to do" : c.level === "check" ? "worth checking: not recorded" : "for information"}</small></span></button></li>`).join("")}</ul>` : `<p class="hint small">Nothing to do from what you've recorded.</p>`, { ico: "shield" })}
        <div class="tw-cols">${Object.keys(DK).filter((x) => by[x]).map((x) => section(DK[x], `<ul class="mdr-list">${by[x].map((d) => `<li><button type="button" class="mdr-row" data-act="hq-edit" data-kind="digital" data-id="${esc(d.id)}"><span><b>${esc(d.name)}</b><small>${esc([d.provider, d.twofa && d.twofa !== "unknown" ? `2FA: ${d.twofa}` : "", d.secretIn ? `in ${d.secretIn}${d.pmEntry ? ` (“${d.pmEntry}”)` : ""}` : "", d.renews ? `renews ${relDays(d.renews, k)}` : ""].filter(Boolean).join(" · "))}</small></span></button></li>`).join("")}</ul>`, { ico: x === "device" ? "laptop" : x === "domain" ? "globe" : "cloud" })).join("")}</div>
        ${(() => { const leg = items.filter((d) => d.legacy); return section("If something happened to you", leg.length ? `<ul class="mdr-list">${leg.map((d) => `<li><span><b>${esc(d.name)}</b><small>${esc(d.legacy.slice(0, 200))}</small></span></li>`).join("")}</ul><p class="hint small">Instructions you wrote for whoever handles your affairs. The Emergency Centre can include them in a package you share on purpose.</p>` : `<p class="hint small">Add what should happen to an account (close it, memorialise it, hand it over) under “Legacy”.</p>`, { ico: "users" }); })()}`
        : section("", empty({ ico: "cloud", title: "Your digital life, mapped", text: "Email, cloud storage, devices, domains, licences. Note two-step sign-in, recovery options and backups: Ash checks what's missing.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="digital">Add an account or device</button>` }))}`;
  },
};
// the generic form's submit is wrapped for digital records so a secret never reaches storage
const baseSubmit = R.forms.record;
if (typeof baseSubmit === "function") {
  R.forms.record = (f, ...rest) => {
    if (f.dataset.kind === "digital") {
      const txt = [...f.querySelectorAll("input[type=text], input:not([type]), textarea")].map((x) => x.value).join("\n");
      if (looksSecret(txt)) { H.toast("That looks like a password, recovery code or seed phrase. Ash doesn't store those: note the password-manager entry instead."); return false; }
    }
    return baseSubmit(f, ...rest);
  };
}
export { looksSecret };
