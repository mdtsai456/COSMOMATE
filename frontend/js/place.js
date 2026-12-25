/**
 * Where the user is: a view of a case. Each place has an entry in the browser's history,
 * so Back returns to the one before, and the case is kept for the next visit.
 */

import { state } from "./state.js";

const CASE_KEY = "pcp_case";

/** Where this tab was before a reload, or else the case last looked at in this browser. */
export function lastPlace() {
  return history.state ?? { view: "open", caseId: Number(localStorage.getItem(CASE_KEY)) || null };
}

/** Whether the page shows what a history entry describes. */
export function isHere(entry) {
  return entry?.view === state.view && entry.caseId === state.selectedCaseId;
}

/**
 * Called whenever the page is drawn. A place the user moved on to gets an entry of its own.
 * `overlaid` tells that a dialog or the notifications are still open over the page.
 */
export function recordPlace(overlaid = false) {
  // A case that is still on its way is no place yet: the page shows the one before.
  if (state.selectedCaseId !== state.tasksCaseId) return;
  const place = { view: state.view, caseId: state.selectedCaseId };
  const entry = history.state;
  if (place.caseId) localStorage.setItem(CASE_KEY, place.caseId);
  if (isHere(entry)) return;
  // The entry the page was opened in describes no place yet, and takes the first one.
  // So does the step of an overlay.
  history[entry && !entry.overlay ? "pushState" : "replaceState"](place, "");
  // An overlay that is still open gets its step again, on top of the new place, so Back closes
  // it and the page stays.
  if (overlaid) enterOverlay();
}

/**
 * Something open over the page, a dialog or the notifications, is a step on top of its place,
 * so Back closes it. Closed some other way, it leaves the step behind for the next one to use.
 */
export function enterOverlay() {
  if (!history.state?.overlay) history.pushState({ ...history.state, overlay: true }, "");
}
