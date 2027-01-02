/* The offline page's script (served without signing in: it holds no information).
   Shows the itinerary you chose to keep on this device, if any, and reloads Ash HQ when the connection returns. */
(() => {
  const KEY = "ash.offline.v1";
  const root = document.getElementById("off");
  if (!root) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let copy = null;
  try { copy = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { copy = null; }
  const local = new Date();
  const today = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
  if (copy && copy.keepUntil && today > copy.keepUntil) { try { localStorage.removeItem(KEY); } catch {} copy = null; }
  const t24 = copy?.clock === "24";
  const tm = (h) => { if (!h) return ""; const [a, b] = h.split(":").map(Number); return t24 ? `${String(a).padStart(2, "0")}:${String(b || 0).padStart(2, "0")}` : `${((a + 11) % 12) + 1}${b ? `:${String(b).padStart(2, "0")}` : ""} ${a < 12 ? "AM" : "PM"}`; };
  const day = (k) => { const d = new Date(`${k}T12:00:00`); return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); };
  const saved = copy?.savedAt ? new Date(copy.savedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  const status = `<div class="st" role="status"><span class="dot" aria-hidden="true"></span><div><b>You're offline</b><p class="mut">${copy ? `This is the copy saved on this device${saved ? ` on ${esc(saved)}` : ""}. Live bookings and changes return when you're back online.` : "Ash HQ will load again as soon as there's a connection. Nothing from your records is kept on this device."}</p></div></div>`;
  if (!copy || !Array.isArray(copy.days)) {
    root.innerHTML = `<h1>Ash HQ</h1>${status}<button type="button" id="retry">Try again</button>`;
  } else {
    const days = copy.days.filter((d) => d.items?.length);
    root.innerHTML = `<h1>${esc(copy.name)}</h1><p class="mut">${esc(day(copy.start))}${copy.end && copy.end !== copy.start ? ` – ${esc(day(copy.end))}` : ""} · times are local to each place</p>${status}
      ${days.map((d) => `<h2>${esc(day(d.date))}${d.date === today ? " · today" : ""}</h2><section class="day${d.date === today ? " today" : ""}"><ol>${d.items.map((x) => `<li class="it"><span class="tm">${esc(tm(x.time))}${x.end ? `–${esc(tm(x.end))}${x.endDay ? ` <small>(${esc(day(x.endDay))})</small>` : ""}` : ""}</span><span class="tt"><b>${esc(x.title)}</b>${x.place ? `<span>${esc(x.place)}</span>` : ""}${x.address ? `<span>${esc(x.address)}</span>` : ""}${x.phone ? `<span><a href="tel:${esc(x.phone.replace(/[^\d+]/g, ""))}">${esc(x.phone)}</a></span>` : ""}</span></li>`).join("")}</ol></section>`).join("") || `<p class="mut">Nothing is planned on the itinerary yet.</p>`}
      <p><button type="button" id="retry">Try again</button></p>`;
    const el = root.querySelector(".day.today");
    if (el) el.scrollIntoView({ block: "start" });
  }
  // the emergency card you chose to keep on this device (Emergency → Keep a copy here), shown under the itinerary
  let em = null;
  try { em = JSON.parse(localStorage.getItem("ash.emergency.v1") || "null"); } catch { em = null; }
  if (em && em.keepUntil && today > em.keepUntil) { try { localStorage.removeItem("ash.emergency.v1"); } catch {} em = null; }
  if (em && em.kind === "emergency") {
    const tel = (p) => `<a href="tel:${esc(String(p).replace(/[^\d+]/g, ""))}">${esc(p)}</a>`;
    const rows = [];
    if (Array.isArray(em.contacts) && em.contacts.length) rows.push(`<h2>Who to call</h2><section class="day"><ol>${em.contacts.map((c) => `<li class="it"><span class="tt"><b>${esc(c.name)}</b>${c.relation ? `<span>${esc(c.relation)}</span>` : ""}${c.phone ? `<span>${tel(c.phone)}</span>` : ""}</span></li>`).join("")}</ol></section>`);
    if (em.instructions) rows.push(`<h2>Instructions</h2><section class="day"><p>${esc(em.instructions).replace(/\n/g, "<br>")}</p></section>`);
    if (em.medical) { const m = em.medical; const kv = [["Blood type", m.blood], ["Allergies", m.allergies], ["Conditions", m.conditions], ["Medicines", [(m.medicines || []).join(", "), m.medsNote].filter(Boolean).join(". ")], ["Doctor", m.doctor]].filter(([, v]) => v); if (kv.length) rows.push(`<h2>Medical</h2><section class="day"><ol>${kv.map(([k, v]) => `<li class="it"><span class="tt"><b>${esc(k)}</b><span>${esc(v)}</span></span></li>`).join("")}</ol></section>`); }
    if (Array.isArray(em.insurance) && em.insurance.length) rows.push(`<h2>Insurance</h2><section class="day"><ol>${em.insurance.map((i) => `<li class="it"><span class="tt"><b>${esc([i.kind, i.insurer].filter(Boolean).join(": "))}</b>${i.phone ? `<span>${tel(i.phone)}</span>` : ""}</span></li>`).join("")}</ol></section>`);
    if (rows.length) root.insertAdjacentHTML("beforeend", `<h1 class="em">Emergency</h1>${rows.join("")}`);
  }
  root.querySelector("#retry")?.addEventListener("click", () => location.reload());
  addEventListener("online", () => location.reload());
})();
