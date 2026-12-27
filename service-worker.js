const CACHE_NAME = "chase-static-v31";
const CORE_ASSETS = [
  "./",
  "index.html",
  "wishlist.html",
  "buy-list.html",
  "helper.html",
  "floors.json",
  "set-catalogs.json",
  "manifest.webmanifest",
  "icon.svg",
  "supabase-config.js",
  "family-vault-auth.js",
  "show-sync.js",
  "set-intake.js",
];

/** The sync library lives on a CDN; without a copy the app can't start offline. */
const CDN_HOSTS = ["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"];
/** At a busy show the signal can hang for a minute, so give up and use the copy. */
const NETWORK_WAIT_MS = 5000;

/** Drop ?v= / ?timestamp so each file has one saved copy, always the newest. */
function cacheKeyFor(request) {
  const url = new URL(request.url);
  return url.origin === location.origin ? url.origin + url.pathname : request.url;
}

/** Network-first with offline fallback — keeps HTML/JS fresh after publishes. */
async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE_NAME);
  const key = cacheKeyFor(request);
  const network = fetch(request).then(response => {
    if (response.ok || response.type === "opaque") cache.put(key, response.clone());
    return response;
  });
  const saved = async () =>
    (await cache.match(key)) || (fallbackUrl ? cache.match(fallbackUrl) : undefined);
  try {
    const slow = new Promise(resolve => setTimeout(resolve, NETWORK_WAIT_MS, null));
    const first = await Promise.race([network, slow]);
    if (first) return first;
    return (await saved()) || (await network);
  } catch (err) {
    const copy = await saved();
    if (copy) return copy;
    throw err;
  }
}

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_ASSETS))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: "window" }))
      .then(clients => {
        for (const client of clients) {
          client.postMessage({ type: "CHASE_SW_UPDATED", cache: CACHE_NAME });
        }
      })
  );
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET") return;
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(networkFirst(event.request));
    return;
  }
  if (url.origin !== location.origin) return;

  const path = url.pathname;
  const isHtmlNav =
    event.request.mode === "navigate" ||
    path.endsWith("/") ||
    path.endsWith("/index.html") ||
    path.endsWith("/wishlist.html") ||
    path.endsWith("/buy-list.html") ||
    path.endsWith("/helper.html");

  if (isHtmlNav) {
    event.respondWith(networkFirst(event.request, "index.html"));
    return;
  }

  if (path.endsWith("/floors.json")) {
    event.respondWith(networkFirst(event.request, "floors.json"));
    return;
  }

  if (
    path.endsWith("/family-vault-auth.js") ||
    path.endsWith("/show-sync.js") ||
    path.endsWith("/set-intake.js") ||
    path.endsWith("/supabase-config.js") ||
    path.endsWith("/service-worker.js") ||
    path.endsWith("/manifest.webmanifest") ||
    path.endsWith("/icon.svg")
  ) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  event.respondWith(networkFirst(event.request));
});
