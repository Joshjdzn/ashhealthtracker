/* The colour theme: System (follows the device), Dark or Light.

   The choice is saved on this device (localStorage "ash-theme"), not to the
   account: a phone can follow the system while a desktop stays dark.
   js/theme-boot.js applies it before the first paint; this module changes
   it, follows the system setting while on System, and keeps the browser's
   theme-color (the phone's status bar) in step. */

export const THEMES = [["system", "System"], ["dark", "Dark"], ["light", "Light"]];
const KEY = "ash-theme";
const BAR = { dark: "#0B0C10", light: "#EDEFF2" };

export function themePref() {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.some(([k]) => k === v) ? v : "system";
  } catch { return "system"; }
}

const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: light)") : null;

/** What the page actually shows: "light" or "dark". */
export function resolvedTheme(pref = themePref()) {
  if (pref === "light" || pref === "dark") return pref;
  return media?.matches ? "light" : "dark";
}

export function applyTheme(pref = themePref()) {
  const t = resolvedTheme(pref);
  document.documentElement.setAttribute("data-theme", t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", BAR[t]);
  return t;
}

export function setThemePref(pref) {
  if (!THEMES.some(([k]) => k === pref)) return;
  try {
    if (pref === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch { /* storage blocked: the theme still applies for this visit */ }
  applyTheme(pref);
}

/** Follow the device while on System. */
export function watchTheme(onChange) {
  applyTheme();
  media?.addEventListener?.("change", () => {
    if (themePref() === "system") { applyTheme(); onChange?.(); }
  });
  // another tab changed it
  addEventListener("storage", (e) => { if (e.key === KEY) { applyTheme(); onChange?.(); } });
}
