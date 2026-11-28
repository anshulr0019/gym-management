const cacheName = "kd-public-v3";
const offline = "/offline.html";
const staticAsset = /^\/(?:_next\/static\/|icons\/)/;
// Exercise position photos are cached only once viewed, so the 21 MB set is never bulk-downloaded.
const trainingAsset = /^\/(?:data\/(?:exercises|foods)\.json|exercise-media\/[\w-]+\.(?:webp|jpg|png)|exercises\/[\w.-]+\.webp)$/;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.add(offline)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((name) => name.startsWith("kd-public-") && name !== cacheName)
    .map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.match(offline)) ?? Response.error()));
  } else if (staticAsset.test(url.pathname) || trainingAsset.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      const found = await cache.match(request);
      if (found) return found;
      const response = await fetch(request);
      if (response.ok && response.type === "basic" && !response.headers.get("Cache-Control")?.includes("private")) {
        await cache.put(request, response.clone());
      }
      return response;
    })());
  }
});
