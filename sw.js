// Haalt de nieuwste versie op als er internet is, en anders de bewaarde versie.
const CACHE = "voetbalboekje-v104";
const BESTANDEN = ["./", "clubs.js", "competities.js", "widget.js", "manifest.webmanifest", "icoon-180.png", "icoon-192.png", "icoon-512.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BESTANDEN.map(b => new Request(b, {cache:"reload"})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(n => n.startsWith("voetbalboekje-") && n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { signal: AbortSignal.timeout(4000) });
      if (r.ok) await cache.put(e.request, r.clone());
      return r;
    } catch {
      return (await cache.match(e.request)) || (e.request.mode === "navigate" && await cache.match("./")) || Response.error();
    }
  })());
});
