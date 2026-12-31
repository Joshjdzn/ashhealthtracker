/* ──────────────────────────────────────────────────────────────────────────
   "Confirm it's you" (Sprint 06).

   Sensitive actions (revealing a token, downloading everything, turning
   two-step sign-in on or off, adding a passkey, letting more data leave the
   server) need a sign-in or a confirmation in the last ten minutes. When the
   server says so (403 { reauth: true }), this small dialog asks for the
   password, plus a code when two-step sign-in is on, or a passkey, and the
   request is sent again. It's its own dialog, so it can sit over an open
   panel (the authenticator setup, say) without closing it.

   Download links (backups, the documents archive) can't be retried, so a
   click on one checks first and asks before the browser follows it.
   ────────────────────────────────────────────────────────────────────────── */
import { setReauthHandler, ensureRecent } from "../store.js";
import { passkeysSupported, usePasskey, passkeyErrorText } from "../webauthn.js";
import { esc, icon } from "./kit.js";

let dlg = null, pending = null;

async function postJson(url, body) {
  const res = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
  if (res.status === 401 && !url.includes("/reauth")) { location.href = "/login"; throw new Error("Signed out"); }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || `The server said ${res.status}`), { status: res.status, field: d.field });
  return d;
}

function ensureDialog() {
  if (dlg) return dlg;
  dlg = document.createElement("dialog");
  dlg.className = "rau";
  dlg.setAttribute("aria-labelledby", "rau-h");
  document.body.append(dlg);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) finish(false); });
  return dlg;
}
function finish(ok) {
  if (dlg?.open) dlg.close();
  const p = pending; pending = null;
  p?.resolve(ok);
}

function draw(info, error = "", field = "") {
  const mfa = !!info.mfa, pk = !!info.passkey && passkeysSupported();
  dlg.innerHTML = `<form class="rau-f" data-rau novalidate>
    <span class="rau-ico" aria-hidden="true">${icon("shield")}</span>
    <h2 id="rau-h">Confirm it's you</h2>
    <p class="hint">This change is protected. ${mfa ? "Enter your password and a code from your authenticator" : "Enter your password"}${pk ? ", or use a passkey" : ""}. You won't be asked again for ten minutes.</p>
    ${error ? `<p class="rau-err" role="alert">${esc(error)}</p>` : ""}
    <label class="field"><span>Password</span><span class="inp"><input type="password" name="password" autocomplete="current-password" required${field === "code" ? "" : " data-focus"}></span></label>
    ${mfa ? `<label class="field"><span>Authenticator code</span><span class="inp"><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="14" placeholder="123456" class="rau-code" required${field === "code" ? " data-focus" : ""}></span><em class="fh">Or one of your recovery codes.</em></label>` : ""}
    <div class="rau-acts">
      ${pk ? `<button type="button" class="btn" data-rau-pk>${icon("key")}<span>Use a passkey</span></button>` : "<span></span>"}
      <span class="rau-main"><button type="button" class="btn ghost" data-rau-cancel>Cancel</button><button type="submit" class="btn primary">Confirm</button></span>
    </div>
  </form>`;
  const f = dlg.querySelector("form");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = f.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      await postJson("/api/security/reauth", { password: f.elements.password.value, code: f.elements.code?.value || undefined });
      finish(true);
    } catch (err) { draw(info, err.message, err.field); }
  });
  f.querySelector("[data-rau-cancel]").addEventListener("click", () => finish(false));
  f.querySelector("[data-rau-pk]")?.addEventListener("click", async () => {
    try {
      const o = await postJson("/api/security/reauth/passkey/options", {});
      await postJson("/api/security/reauth/passkey/verify", { response: await usePasskey(o) });
      finish(true);
    } catch (err) { draw(info, err.status ? err.message : passkeyErrorText(err)); }
  });
  requestAnimationFrame(() => (dlg.querySelector("[data-focus]") || dlg.querySelector("input"))?.focus());
}

/** Ask. → true once confirmed, false if cancelled. One question at a time: a second asker waits for the same answer. */
export function reauth(info = {}) {
  if (pending) return pending.promise;
  ensureDialog();
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  pending = { promise, resolve };
  draw(info);
  if (!dlg.open) dlg.showModal();
  return promise;
}

if (globalThis.document) {
  setReauthHandler((info) => reauth(info));
  // download links to the API: check (and ask) before the browser follows them
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[download][href^="/api/"]');
    if (!a || a.dataset.fresh === "1") return;
    e.preventDefault();
    ensureRecent().then((ok) => {
      if (!ok) return;
      a.dataset.fresh = "1";
      a.click();
      setTimeout(() => { delete a.dataset.fresh; }, 0);
    });
  }, true);
}

/**
 * Ask for a passphrase (or any secret) in a masked field. `twice` asks for it again to catch typos.
 * → the text, or null if cancelled. Nothing is stored.
 */
export function askSecret({ title = "Passphrase", text = "", label = "Passphrase", button = "Continue", twice = false, min = 0 } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "rau";
    d.innerHTML = `<form class="rau-f" novalidate>
      <span class="rau-ico" aria-hidden="true">${icon("lock")}</span>
      <h2>${esc(title)}</h2>${text ? `<p class="hint">${text}</p>` : ""}
      <p class="rau-err" role="alert" hidden></p>
      <label class="field"><span>${esc(label)}</span><span class="inp"><input type="password" name="a" autocomplete="new-password" required></span></label>
      ${twice ? `<label class="field"><span>Again, to be sure</span><span class="inp"><input type="password" name="b" autocomplete="new-password" required></span></label>` : ""}
      <div class="rau-acts"><span></span><span class="rau-main"><button type="button" class="btn ghost" data-x>Cancel</button><button type="submit" class="btn primary">${esc(button)}</button></span></div>
    </form>`;
    document.body.append(d);
    const done = (v) => { d.close(); d.remove(); resolve(v); };
    const f = d.querySelector("form"), err = d.querySelector(".rau-err");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const a = f.elements.a.value;
      const bad = a.length < min ? `Use at least ${min} characters (a few unrelated words is easy to remember).` : twice && a !== f.elements.b.value ? "The two don't match." : "";
      if (bad) { err.textContent = bad; err.hidden = false; return; }
      done(a);
    });
    d.querySelector("[data-x]").addEventListener("click", () => done(null));
    d.addEventListener("cancel", (e) => { e.preventDefault(); done(null); });
    d.showModal();
    requestAnimationFrame(() => f.elements.a.focus());
  });
}

/** Download a sealed export: your data now, or one backup (`id`), locked with a passphrase you choose. */
export async function downloadSealed(id = null) {
  const pass = await askSecret({ title: "Encrypted download", text: "The file opens only with this passphrase, so it's safe to keep in iCloud, Google Drive or a USB stick. <b>Ash HQ doesn't keep the passphrase: if you forget it, the file can't be opened.</b> Save it in your password manager.", button: "Download", twice: true, min: 12 });
  if (!pass) return false;
  const go = async () => fetch(id ? `/api/backups/${encodeURIComponent(id)}/download-sealed` : "/api/export/sealed", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ passphrase: pass }) });
  let res = await go();
  if (res.status === 403 && (await res.clone().json().catch(() => ({}))).reauth) { if (!(await ensureRecent())) return false; res = await go(); }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `The server said ${res.status}`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || "ash-hq-sealed.json";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await res.blob());
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}
