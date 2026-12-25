/**
 * Keeps the page in the browser, so opening it again waits for no network. A newer one is fetched
 * meanwhile, and the page is told to change over to it. Everything else goes past this.
 */

const PAGE = "/";
const keep = async (answer) => (await caches.open("page")).put(PAGE, answer);

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(fetch(PAGE).then((answer) => answer.ok && keep(answer)));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate" || new URL(e.request.url).pathname !== PAGE) return;
  const kept = caches.match(PAGE);
  const fetched = fetch(PAGE);

  e.respondWith(kept.then((answer) => answer ?? fetched.then((fresh) => fresh.clone())));
  e.waitUntil(
    Promise.all([kept, fetched]).then(
      async ([old, fresh]) => {
        if (!fresh.ok) return;
        const isNew = old && old.headers.get("etag") !== fresh.headers.get("etag");
        await keep(fresh.clone());
        if (isNew) (await self.clients.get(e.resultingClientId))?.postMessage("new-page");
      },
      () => {} // Offline: the page that is kept has been shown.
    )
  );
});
