/*
 * The service worker. It does one thing: when a page cannot load because the
 * device has no connection, it shows a page that says so, in the app's own
 * look, instead of the browser's error.
 *
 * It keeps nothing personal. The only thing it stores is offline.html, a
 * fixed page with no member's data in it. Every other request goes to the
 * network exactly as it would without a service worker, and nothing that
 * comes back is kept.
 */

// Change the version when offline.html changes, so the new page replaces the old one.
const CACHE = "sawaal-offline-v1";
const OFFLINE_PAGE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_PAGE, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Lets the browser start loading a page while this worker wakes up, so it never slows a page down.
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name.startsWith("sawaal-") && name !== CACHE).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  // Only a page being opened. Forms sent without scripts, data, images and
  // the app's own requests all go straight to the network, untouched.
  if (request.mode !== "navigate" || request.method !== "GET") return;

  event.respondWith(
    (async () => {
      try {
        const preloaded = await event.preloadResponse;
        if (preloaded) return preloaded;
        return await fetch(request);
      } catch {
        // Only a failure to reach the server lands here; an error page from the server is passed on as it is.
        const offline = await caches.match(OFFLINE_PAGE, { cacheName: CACHE });
        return offline ?? Response.error();
      }
    })(),
  );
});
