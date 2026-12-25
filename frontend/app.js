/** Entry point: decides which page is shown, and keeps the dashboard up to date. */

import { setError } from "./js/api.js";
import { canShow, isBusy, isOutdated, paintUnreadBadge, renderApp } from "./js/dashboard.js";
import { keepPage, loadNews, loadSession, recallPage, refreshThread } from "./js/data.js";
import { renderLogin, startIntro } from "./js/login.js";
import { hasTyped, showPage } from "./js/page.js";
import { lastPlace } from "./js/place.js";
import { clearSession, state } from "./js/state.js";

const POLL_MS = 8000;
let pollTimer;
/** Something arrived while the user was filling in a form; show it once they are done. */
let renderDue = false;

/** Draws the dashboard where the user last was, as far as the person signed in now can be there. */
function showDashboard(last) {
  if (canShow(last)) state.view = last.view;
  renderApp();
  clearInterval(pollTimer);
  pollTimer = setInterval(catchUp, POLL_MS);
}

async function openDashboard() {
  const last = lastPlace();
  await loadSession(last.caseId);
  showDashboard(last);
  keepPage();
}

/**
 * Continues a saved login. The page is shown as it was left, and drawn again if the server knows
 * better. An expired login ends the session, which shows the login form.
 */
async function resume() {
  const last = lastPlace();
  const recalled = recallPage(last.caseId);
  if (recalled) showDashboard(last);
  else showPage("app", `<p class="page-note" role="status">載入中…</p>`);
  try {
    if (!recalled) return await openDashboard();
    showNews(await loadSession(last.caseId));
    keepPage();
  } catch (err) {
    if (!state.token) return;
    if (recalled) setError(err.message);
    else renderOffline();
  }
}

function renderOffline() {
  showPage("app", `
    <main class="page-note" role="alert">
      <p>暫時無法連線，請稍後再試。</p>
      <button type="button" class="btn" id="offline-retry">重試</button>
    </main>
  `);
  document.getElementById("offline-retry").addEventListener("click", resume);
}

/**
 * Draws the page again for what arrived, or when it is out of date. That replaces the page, so it
 * waits until nothing is being filled in.
 */
function showNews(arrived) {
  if (!state.user) return;
  renderDue ||= arrived || isOutdated();
  if (renderDue && !isBusy()) {
    renderDue = false;
    renderApp();
  } else {
    paintUnreadBadge();
  }
}

/** Asked every few seconds, and when the tab is looked at again. */
async function catchUp() {
  const { user } = state;
  if (document.hidden || !user) return;
  // What fails to arrive is asked for again the next time.
  const arrived = await loadNews().catch(() => false);
  // New comments stay unread while something is being filled in: they could not be shown yet.
  const mayRead = state.user === user && !isBusy();
  const read = mayRead && (await refreshThread().catch(() => false));
  // The answer is for whoever asked. Someone else may be signed in by now.
  if (state.user === user) showNews(arrived || read);
}

/** A tab that was in the background shows what happened meanwhile as soon as it is looked at. */
document.addEventListener("visibilitychange", () => {
  if (document.hidden) keepPage();
  else catchUp();
});
window.addEventListener("pagehide", keepPage);

/** Signing out and an expired login both end here. */
window.addEventListener("session-end", (e) => {
  clearInterval(pollTimer);
  clearSession();
  renderDue = false;
  // What a failed action said was about the page that is gone.
  document.getElementById("toast").replaceChildren();
  renderLogin(openDashboard);
  setError(e.detail);
});

if (state.token) resume();
else startIntro(openDashboard);

/** The page is kept in the browser. It says when it showed an old one, which is changed at once. */
const { serviceWorker } = navigator;
serviceWorker?.addEventListener("message", () => {
  const isTyping = document.activeElement?.matches("input, textarea");
  if (!isBusy() && !isTyping && !state.moodDraft && !hasTyped()) location.reload();
});
serviceWorker?.startMessages();
window.addEventListener("load", () => serviceWorker?.register("/sw.js").catch(() => {}));
