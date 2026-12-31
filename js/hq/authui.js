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
