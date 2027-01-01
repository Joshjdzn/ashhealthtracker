/* Ash HQ's service worker.
   - Shows push notifications and opens the right page when one is clicked.
   - When a page can't load because there's no connection, it shows the offline page instead of the browser's
     error. That page shows a trip itinerary only if you saved one on this device (Trip → Offline copy).
   It never caches your data: no API response, record or page is stored here. The only thing it keeps is the
   offline page's own script, which holds no information. The site always loads fresh when it can. */
const SHELL = "ash-shell-v2";
const SHELL_FILES = ["/js/offline.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex"><meta name="theme-color" content="#0b1411"><title>Offline · Ash HQ</title>
<style>
:root{color-scheme:light dark;--bg:#f5f7f6;--fg:#142019;--mut:#5b6b63;--line:#d8e0dc;--card:#fff;--acc:#1f8a62}
@media (prefers-color-scheme:dark){:root{--bg:#0b1411;--fg:#e6efe9;--mut:#93a69c;--line:#22312a;--card:#111d18;--acc:#4cc597}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;padding:max(20px,env(safe-area-inset-top)) 16px max(28px,env(safe-area-inset-bottom))}
main{max-width:640px;margin:0 auto}h1{font-size:22px;margin:8px 0 2px}h2{font-size:15px;margin:22px 0 8px;color:var(--mut);font-weight:600}
.st{display:flex;gap:10px;align-items:center;padding:12px 14px;border:1px solid var(--line);border-radius:14px;background:var(--card);margin:10px 0 18px}
.dot{width:10px;height:10px;border-radius:50%;background:#d99a2b;flex:none}.mut{color:var(--mut);font-size:14px;margin:0}
ol{list-style:none;margin:0;padding:0}li.it{display:grid;grid-template-columns:84px 1fr;gap:10px;padding:10px 0;border-top:1px solid var(--line)}
li.it:first-child{border-top:0}.tm{font-variant-numeric:tabular-nums;color:var(--mut);font-size:14px;padding-top:1px}.tt b{display:block;font-weight:600}.tt span{display:block;color:var(--mut);font-size:14px}
.day{border:1px solid var(--line);border-radius:14px;background:var(--card);padding:4px 14px;margin-bottom:12px}.day.today{border-color:var(--acc)}
button{font:inherit;min-height:44px;padding:0 18px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--fg)}
a{color:var(--acc)}
</style></head><body><main id="off"><h1>You're offline</h1><p class="mut">Ash HQ will load again as soon as there's a connection.</p></main><script src="/js/offline.js"></script></body></html>`;

function offlinePage() {
  return new Response(OFFLINE_HTML, { status: 200, headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  } });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // pages: always the network; the offline page only when the network fails (never a stored copy of a page)
  if (req.mode === "navigate") { e.respondWith(fetch(req).catch(offlinePage)); return; }
  if (url.pathname === "/js/offline.js") e.respondWith(fetch(req).catch(() => caches.match("/js/offline.js")));
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Ash HQ", {
    body: d.body || "",
    tag: d.tag || undefined,
    renotify: !!d.tag,
    requireInteraction: d.priority === "critical",
    data: { link: d.link || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const link = e.notification.data?.link || "/";
  const url = new URL(link.startsWith("#") ? `/${link}` : link, self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) {
        await w.focus();
        if ("navigate" in w) await w.navigate(url).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
