// Cache-first: the app opens instantly from the phone, even with no or weak signal.
// Updates are fetched quietly in the background and show up on the next launch.
const CACHE = "air-traffic-v15";
const FILES = ["./", "./index.html", "./core.js", "./app.js", "./manifest.webmanifest", "./schedule.json",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.searchParams.has("__time")) return; // clock sync goes straight to the network
  e.respondWith(caches.open(CACHE).then(async c => {
    let hit = await c.match(req, { ignoreSearch: true });
    if (!hit && req.mode === "navigate") hit = await c.match("./");
    const fresh = fetch(req, { cache: "no-cache" })
      .then(r => { if (r && r.ok) c.put(req, r.clone()); return r; })
      .catch(() => null);
    if (hit) { e.waitUntil(fresh); return hit; }
    return (await fresh) || new Response("Offline and not saved yet", { status: 503 });
  }));
});
