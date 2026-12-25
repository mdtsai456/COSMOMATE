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

/** How many changes were made here to the tasks and the moods. */
let changes = 0;

/**
 * Makes a change to the tasks that the server has already made, from its answer.
 * A list that was asked for before the change may lack it, so `loadTasks` asks for it again.
 */
export function changeTasks(change) {
  changes += 1;
  state.tasks = change(state.tasks);
}

/** The same for the moods, which are loaded with the tasks. */
export function changeMoods(change) {
  changes += 1;
  state.moods = change(state.moods);
}

/** Tasks and moods of the selected case. An answer for a case the user has left is dropped. */
export async function loadTasks() {
  const caseId = state.selectedCaseId;
  const asked = changes;
  const [tasks, moods] = caseId
    ? await Promise.all([
        api(`/cases/${caseId}/tasks`),
        api(`/cases/${caseId}/moods`).catch(() => []),
      ])
    : [[], []];
  if (caseId !== state.selectedCaseId) return;
  if (asked !== changes) return loadTasks();
  Object.assign(state, { tasks, moods });
}

/**
 * Counts the unread notifications, and returns whether their number changed.
 * It grows when someone assigns or finishes a task, and shrinks when that is taken back.
 */
export async function refreshUnread() {
  try {
    const { count } = await api("/notifications/unread-count");
    const changed = count !== state.unreadCount;
    state.unreadCount = count;
    return changed;
  } catch {
    return false; // Keep the last known count until the next poll.
  }
}

/** Whether the tasks are still to be loaded. A load that failed leaves them owed. */
let tasksDue = false;

/**
 * Brings what others did meanwhile, and returns whether there was any. When the notifications
 * changed, so did the tasks, and they are loaded again. `afterAbsence` loads them whatever the
 * notifications say. It fails when the tasks could not be loaded.
 */
export async function loadNews(afterAbsence = false) {
  tasksDue ||= afterAbsence;
  const early = tasksDue;
  // Tasks already known to be due do not wait for the count: both are asked for at once.
  const [changed] = await Promise.all([refreshUnread(), early && loadTasks()]);
  if (changed && !early) {
    tasksDue = true;
    await loadTasks();
  }
  tasksDue = false;
  return early || changed;
}

/**
 * Counts the notifications again after a change here took some away with it. The count also
 * changes when someone else did something, so the tasks are then loaded again. If that fails,
 * the page stays as the change left it.
 */
export async function recountUnread() {
  if (await refreshUnread()) await loadTasks().catch(() => {});
}
