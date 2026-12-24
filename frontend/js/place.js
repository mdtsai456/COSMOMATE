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

/** Called whenever the page is drawn. A place the user moved on to gets an entry of its own. */
export function recordPlace() {
  const place = { view: state.view, caseId: state.selectedCaseId };
  const entry = history.state;
  if (place.caseId) localStorage.setItem(CASE_KEY, place.caseId);

  if (entry?.dialog) {
    // Drawing the page took the dialog away. Its step goes too, or becomes the new place.
    if (isHere(entry)) history.back();
    else history.replaceState(place, "");
  } else if (!isHere(entry)) {
    // The entry the page was opened in describes no place yet, and takes the first one.
    history[entry ? "pushState" : "replaceState"](place, "");
  }
}

/** An open dialog is a step of its own on top of its place, so Back closes it. */
export function enterDialog() {
  history.pushState({ ...history.state, dialog: true }, "");
}

/** A dialog that was closed some other way takes its step with it. */
export function leaveDialog() {
  if (history.state?.dialog) history.back();
}
