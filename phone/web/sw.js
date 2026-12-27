// Keeps the whole app on the phone, so it opens offline. build.py puts VERSION and FILES above.
const PREFIX = "not-evil-budget-";
const CACHE = PREFIX + VERSION;

addEventListener("install", (e) => {
  const files = FILES.map((name) => new Request(name, { cache: "reload" }));
  e.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(files))
      .then(() => skipWaiting()),
  );
});

addEventListener("activate", (e) => {
  // Other sites of the same account share this storage, so only our own old versions go.
  const old = (name) => name.startsWith(PREFIX) && name !== CACHE;
  e.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter(old).map((name) => caches.delete(name))))
      .then(() => clients.claim()),
  );
});

addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const page = e.request.mode === "navigate";
  e.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(page ? "./" : e.request, { ignoreSearch: true }))
      .then((found) => found ?? fetch(e.request)),
  );
});
