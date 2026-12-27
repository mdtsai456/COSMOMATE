/** Entry point: decides which page is shown, and keeps it up to date. */

import { render } from "preact";
import { startIntro, renderLogin } from "./js/login.js";
import { SIGNED_IN_KEY } from "./js/kept.js";
import { keepOn } from "./js/push.js";
import { drafts, forget, open, say, state, sync, whenChanged } from "./js/store.js";
import { App } from "./ui/App.jsx";
import { openNews } from "./ui/News.jsx";

const POLL_MS = 8000;
const root = document.getElementById("app");

/** Each page has its own background, set by a class on the body. */
function showPage(name) {
  document.body.className = `${name}-active`;
  document.documentElement.classList.remove("is-signed-in");
}

/** Preact takes the element over, so whatever was drawn without it goes first. */
function show(page) {
  if (!document.body.classList.contains("app-active")) {
    root.replaceChildren();
    scrollTo(0, 0);
  }
  showPage("app");
  render(page, root);
}

whenChanged(() => {
  if (state.session && state.view) show(<App />);
});

/** A press on a notification of the phone opened the page, or came to the one that was open. */
function openFromPhone() {
  const id = Number(location.hash.match(/^#news=(\d+)$/)?.[1]);
  if (!id) return;
  history.replaceState(history.state, "", "/");
  const news = state.session.notifications?.find((n) => n.notification_id === id);
  if (news) openNews(news);
}

/** Shows the page of whoever the server says is signed in. */
async function enter() {
  await open();
  localStorage.setItem(SIGNED_IN_KEY, "1");
  openFromPhone();
  keepOn().catch(() => {});
}

/** Goes on with the login of an earlier visit. If it has ended, `session-end` shows the form. */
async function resume() {
  show(
    <p class="page-note" role="status">
      載入中…
    </p>
  );
  try {
    await enter();
  } catch {
    if (!localStorage.getItem(SIGNED_IN_KEY)) return;
    show(
      <main class="page-note" role="alert">
        <p>暫時無法連線，請稍後再試。</p>
        <button type="button" class="btn" onClick={resume}>
          重試
        </button>
      </main>
    );
  }
}

/** Signing out and an expired login both end here. */
window.addEventListener("session-end", ({ detail: message }) => {
  localStorage.removeItem(SIGNED_IN_KEY);
  delete globalThis.early;
  forget();
  render(null, root);
  history.replaceState(null, "", "/");
  say("");
  showPage("stage");
  renderLogin(enter, message);
});

/** Asked every few seconds, and at once when the tab is looked at again. */
const catchUp = () => {
  // What fails to arrive is asked for again the next time.
  if (!document.hidden && state.session) sync().catch(() => {});
};
setInterval(catchUp, POLL_MS);
document.addEventListener("visibilitychange", catchUp);

if (localStorage.getItem(SIGNED_IN_KEY)) resume();
else startIntro(enter);

/** The page is kept in the browser. It hears when it is an old one, and changes over at once. */
const { serviceWorker } = navigator;
serviceWorker?.addEventListener("message", ({ data }) => {
  const isBusy = state.overlay || document.activeElement?.matches("input, textarea");
  if (data.newPage && !isBusy && !drafts.size) location.reload();
  if (data.news && state.session) openNews(data.news);
});
serviceWorker?.startMessages();
window.addEventListener("load", () => serviceWorker?.register("/sw.js").catch(() => {}));
