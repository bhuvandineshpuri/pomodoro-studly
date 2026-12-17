const CACHE_NAME = "studly-v2";
const ASSETS = [
  "./index.html",
  "./login.html",
  "./menu.html",
  "./planner.html",
  "./materials.html",
  "./flashcards.html",
  "./notes.html",
  "./stats.html",
  "./src/scene.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(ASSETS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});
