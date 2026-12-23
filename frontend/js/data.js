/** Loads what the signed-in user sees into the state. */

import { api } from "./api.js";
import { state } from "./state.js";

export async function loadSession() {
  state.user = await api("/me");
  await loadCases();
  await refreshUnread();
}

export async function loadCases() {
  // An Admin belongs to no case.
  state.cases = state.user.role === "Admin" ? [] : await api("/cases");
  if (!state.cases.some((c) => c.case_id === state.selectedCaseId)) {
    state.selectedCaseId = state.cases[0]?.case_id ?? null;
  }
  await loadTasks();
}

/** Tasks and moods of the selected case. */
export async function loadTasks() {
  const caseId = state.selectedCaseId;
  [state.tasks, state.moods] = caseId
    ? await Promise.all([
        api(`/cases/${caseId}/tasks`),
        api(`/cases/${caseId}/moods`).catch(() => []),
      ])
    : [[], []];
}

/** Returns whether new notifications arrived, in which case the tasks were reloaded too. */
export async function refreshUnread() {
  try {
    const { count } = await api("/notifications/unread-count");
    const grew = count > state.unreadCount;
    state.unreadCount = count;
    if (grew) await loadTasks();
    return grew;
  } catch {
    return false; // Keep the last known count until the next poll.
  }
}

export async function loadNotifications() {
  state.notifications = await api("/notifications");
}
