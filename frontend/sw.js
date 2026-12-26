/**
 * Keeps the page in the browser, so opening it again waits for no network. A newer one is fetched
 * meanwhile, and the page is told to change over to it. Also shows news while the page is closed.
 */

import { newsText } from "./js/news.js";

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
        if (isNew) (await self.clients.get(e.resultingClientId))?.postMessage({ newPage: true });
      },
      () => {} // Offline: the page that is kept has been shown.
    )
  );
});

/** A push says only that there is news. What it is comes from our own server, with the login. */
async function showNews() {
  const answer = await fetch("/notifications?unread_only=true").catch(() => null);
  const [latest, ...others] = answer?.ok ? await answer.json() : [];
  // Something has to be shown for every push, or the browser stops passing them on.
  const { title, body } = latest ? newsText(latest) : { title: "CosmoMate", body: "有新的消息" };
  await self.registration.showNotification(title, {
    body: others.length ? `${body}\n還有 ${others.length} 則未讀` : body,
    icon: "/img/icon-192.png",
    tag: "news",
    renotify: true,
    data: latest,
  });
}
self.addEventListener("push", (e) => e.waitUntil(showNews()));

async function openNews(news) {
  const [page] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (!page) return self.clients.openWindow(news ? `/#news=${news.notification_id}` : "/");
  page.postMessage({ news });
  return page.focus();
}
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(openNews(e.notification.data));
});
