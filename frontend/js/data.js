/** Loads what the signed-in user sees into the state. */

import { api } from "./api.js";
import { state } from "./state.js";

/** `caseId` is the case to show, if the user turns out to have it. */
export async function loadSession(caseId) {
  [state.user] = await Promise.all([api("/me"), loadCases(caseId), refreshUnread()]);
}

/** The user's cases. `selected` is the one shown if it is among them, or else the newest. */
export async function loadCases(selected = state.selectedCaseId) {
  state.cases = await api("/cases");
  const found = state.cases.some((c) => c.case_id === selected);
  state.selectedCaseId = found ? selected : (state.cases[0]?.case_id ?? null);
  await loadTasks();
}

/** Tasks and moods of the selected case. An answer for a case the user has left is dropped. */
export async function loadTasks() {
  const caseId = state.selectedCaseId;
  const [tasks, moods] = caseId
    ? await Promise.all([
        api(`/cases/${caseId}/tasks`),
        api(`/cases/${caseId}/moods`).catch(() => []),
      ])
    : [[], []];
  if (caseId === state.selectedCaseId) Object.assign(state, { tasks, moods });
}

/** Returns whether new notifications arrived, in which case the tasks were reloaded too. */
export async function refreshUnread() {
  try {
    const { count } = await api("/notifications/unread-count");
    const grew = count > state.unreadCount;
    state.unreadCount = count;
    if (grew && state.user) await loadTasks();
    return grew;
  } catch {
    return false; // Keep the last known count until the next poll.
  }
}
