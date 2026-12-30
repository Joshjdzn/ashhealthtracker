/* Sets the colour theme before the page paints, so a light-theme user never
   sees a dark flash. A classic script (not a module) because it must run
   before the stylesheets apply; the page's content-security policy allows no
   inline scripts, hence this file. js/theme.js does the rest. */
(function () {
  var pref = "system";
  try { pref = localStorage.getItem("ash-theme") || "system"; } catch (e) { /* storage blocked */ }
  var light = pref === "light" || (pref === "system" && window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.setAttribute("data-theme", light ? "light" : "dark");
  // animation intensity (Personalize → Motion): full (default), subtle or off; per device
  var motion = "full";
  try { motion = localStorage.getItem("ash-motion") || "full"; } catch (e) { /* storage blocked */ }
  if (motion === "subtle" || motion === "off") document.documentElement.setAttribute("data-motion", motion);
})();
