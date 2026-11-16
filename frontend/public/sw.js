// SPHEREx Star Gazing service worker: keeps pictures and image lists on the visitor's device, so
// coming back to a sequence (or replaying it) is instant and costs our free server nothing.
//
//   pictures (/api/cutout.png, /api/color.png, /api/diff.png): cache first. A picture's address
//     holds everything that decides it, so a saved copy is always right. Up to MAX_PICTURES kept,
//     oldest dropped first.
//   image lists (/api/frames, /api/objects/frames): shown from the cache at once if saved, and
//     refreshed in the background for next time (new SPHEREx data arrives weekly).
//   the site itself (index.html, /assets/*): the page is fetched fresh when online and served from
//     the cache when not; hashed assets are cache first (their names change when they do).
// Everything else (searches, measurements, flags, other sites) goes straight to the network.

const VERSION = "v1";
const PICTURES = `pictures-${VERSION}`;
const LISTS = `lists-${VERSION}`;
const SITE = `site-${VERSION}`;
const MAX_PICTURES = 600;
const MAX_LISTS = 60;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PICTURES, LISTS, SITE]);
      for (const name of await caches.keys()) if (!keep.has(name)) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i += 1) await cache.delete(keys[i]);
}

async function cacheFirst(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.status === 200) {
    cache.put(request, response.clone()).then(() => max && trim(cacheName, max));
  }
  return response;
}

async function staleWhileRevalidate(event, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(event.request);
  const refresh = fetch(event.request)
    .then((response) => {
      if (response.ok) cache.put(event.request, response.clone()).then(() => trim(cacheName, max));
      return response;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(refresh);
    return hit;
  }
  const fresh = await refresh;
  return fresh ?? Response.error();
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const hit = (await cache.match(request)) ?? (await cache.match("/"));
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path === "/api/cutout.png" || path === "/api/color.png" || path === "/api/diff.png") {
    event.respondWith(cacheFirst(request, PICTURES, MAX_PICTURES));
  } else if (path === "/api/frames" || path === "/api/objects/frames") {
    event.respondWith(staleWhileRevalidate(event, LISTS, MAX_LISTS));
  } else if (path.startsWith("/assets/")) {
    event.respondWith(cacheFirst(request, SITE, 0));
  } else if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, SITE));
  }
});
