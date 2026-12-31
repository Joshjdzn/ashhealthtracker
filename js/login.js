/* The sign-in page's passkey button (the page itself works without
   JavaScript: password and code are plain forms). Served before sign-in, so
   it holds nothing but this. */
import { passkeysSupported, usePasskey, passkeyErrorText } from "./webauthn.js";

const btn = document.querySelector("[data-passkey]");
const err = document.querySelector("[data-pk-err]");

async function post(url, body) {
  const res = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `The server said ${res.status}`), { server: true });
  return data;
}

if (btn && passkeysSupported()) {
  btn.hidden = false;
  btn.addEventListener("click", async () => {
    const step = btn.hasAttribute("data-step");
    err.hidden = true;
    btn.disabled = true;
    try {
      const options = await post("/login/passkey/options", { step });
      const response = await usePasskey(options);
      const r = await post("/login/passkey/verify", { step, response });
      location.href = r.redirect || "/";
    } catch (e) {
      err.textContent = e.server ? e.message : passkeyErrorText(e);
      err.hidden = false;
      btn.disabled = false;
    }
  });
}
