// Service worker for Ancient Health Care Clinic OS (offline-capable PWA).
const CACHE = "ahc-clinic-v2";
const PRECACHE_ASSETS = ["/manifest.json", "/logo-small.webp", "/icon.png", "/apple-icon.png"];
const PRECACHE_ROUTES = [
  "/",
  "/appointments/",
  "/appointments/new/",
  "/patients/",
  "/patients/new/",
  "/consultations/",
  "/consultations/new/",
  "/prescriptions/",
  "/prescriptions/new/",
  "/therapies/",
  "/programmes/",
  "/bills/",
  "/bills/new/",
  "/stock/",
  "/stock/add/",
  "/stock/reorder/",
  "/suppliers/",
  "/fees/",
  "/expenses/",
  "/expenses/new/",
  "/report/",
  "/settings/",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await Promise.allSettled(PRECACHE_ASSETS.map((url) => cache.add(url)));
      await Promise.allSettled(PRECACHE_ROUTES.map((url) => cache.add(url)));
    }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Never cache Supabase API/auth calls in the service worker; IndexedDB handles offline data.
  if (url.hostname.endsWith("supabase.co") || url.origin !== self.location.origin) return;

  // HTML navigations: network first, fallback to cached route or home shell.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("/"))),
    );
    return;
  }

  // Static assets (_next/static, images, fonts, css, js): cache first, then network & store.
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchAndCache = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchAndCache;
    }),
  );
});
