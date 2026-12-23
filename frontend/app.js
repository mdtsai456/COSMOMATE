/** Entry point: decides which page is shown, and keeps the dashboard up to date. */

import { setError } from "./js/api.js";
import { paintUnreadBadge, renderApp } from "./js/dashboard.js";
import { loadSession, refreshUnread } from "./js/data.js";
import { renderIntro } from "./js/intro.js";
import { renderLogin } from "./js/login.js";
import { showPage } from "./js/page.js";
import { clearSession, state } from "./js/state.js";

const POLL_MS = 8000;
let pollTimer;

async function openDashboard() {
  await loadSession();
  renderApp();
  startPolling();
}

/** Continues a saved login. An expired one ends the session, which shows the login form. */
async function resume() {
  try {
    await openDashboard();
  } catch {
    if (state.token) renderOffline();
  }
}

function renderOffline() {
  showPage("app", `
    <main class="offline" role="alert">
      <p>暫時無法連線，請稍後再試。</p>
      <button type="button" class="dash-btn" id="offline-retry">重試</button>
    </main>
  `);
  document.getElementById("offline-retry").addEventListener("click", resume);
}

function startPolling() {
  clearInterval(pollTimer);
  let renderDue = false;
  pollTimer = setInterval(async () => {
    renderDue = (await refreshUnread()) || renderDue;
    if (!state.user) return;
    // Rendering replaces the page, so wait until nothing is being filled in.
    if (renderDue && !document.querySelector("form, .modal, textarea:focus")) {
      renderDue = false;
      renderApp();
    } else {
      paintUnreadBadge();
    }
  }, POLL_MS);
}

/** Signing out and an expired login both end here. */
window.addEventListener("session-end", (e) => {
  clearInterval(pollTimer);
  clearSession();
  renderLogin(openDashboard);
  setError(e.detail);
});

if (state.token) resume();
else renderIntro(() => renderLogin(openDashboard));
