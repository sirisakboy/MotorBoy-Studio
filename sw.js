const CACHE_NAME = "motorboy-studio-v23";
const APP_SHELL = [
  "./",
  "./assets/styles.css",
  "./assets/hardware-tools.js",
  "./assets/kline-client.js",
  "./assets/mascot-offline.js",
  "./assets/mascot.js",
  "./assets/mascot/rcmb_idle.webp",
  "./assets/mascot/rcmb_think.webp",
  "./assets/mascot/rcmb-avatar.jpg",
  "./assets/mascot/ai-poses/pose-gemini.webp",
  "./assets/mascot/ai-poses/pose-workers.webp",
  "./assets/mascot/ai-poses/pose-public.webp",
  "./assets/mascot/ai-poses/pose-offline.webp",
  "./assets/mascot/ai-poses/pose-offline-media.webp",
  "./assets/motorboy-neon-rider.jpg",
  "./assets/motorboy-neon-city.jpg",
  "./assets/fonts/barlow-condensed-latin-700-normal.woff2",
  "./assets/fonts/barlow-condensed-latin-800-normal.woff2",
  "./assets/fonts/barlow-condensed-latin-800-italic.woff2",
  "./assets/fonts/barlow-condensed-latin-900-italic.woff2",
  "./assets/fonts/barlow-condensed-latin-900-normal.woff2",
  "./assets/app.js",
  "./assets/model-lab.js",
  "./assets/finance-lab.js",
  "./assets/vision-lab.js",
  "./assets/game-lab.js",
  "./assets/translation-lab.js",
  "./assets/atlas.js",
  "./assets/study.js",
  "./assets/firebase-cloud.js",
  "./assets/studio-modules.js",
  "./atlas/project-index.json",
  "./study/allowlist.json",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname === "/firebase-applet-config.json"
  ) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (!response || response.status !== 200 || response.type !== "basic") return response;
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return response;
      }).catch(() => {
        if (request.mode === "navigate") return caches.match("./");
        return Response.error();
      });
    })
  );
});