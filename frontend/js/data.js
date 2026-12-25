/** Loads what the signed-in user sees into the state. */

import { api } from "./api.js";
import { state } from "./state.js";

/** `caseId` is the case to show, if the user turns out to have it. */
export async function loadSession(caseId) {
  [state.user] = await Promise.all([api("/me"), loadCases(caseId), refreshUnread()]);
  // Everything was just loaded. What a session before this one still owed is not owed to this one.
  tasksDue = false;
}

/** The user's cases, the newest first. */
export async function loadCaseList() {
  state.cases = await api("/cases");
}

/** The user's cases. `selected` is the one shown if it is among them, or else the newest. */
export async function loadCases(selected = state.selectedCaseId) {
  await loadCaseList();
  const found = state.cases.some((c) => c.case_id === selected);
  await selectCase(found ? selected : (state.cases[0]?.case_id ?? null));
}

/**
 * Selects a case and loads its tasks. If they do not come, the case whose tasks the page has
 * is the selected one again, unless the user has chosen yet another meanwhile.
 */
export async function selectCase(caseId) {
  state.selectedCaseId = caseId;
  try {
    await loadTasks();
  } catch (err) {
    if (state.selectedCaseId === caseId) state.selectedCaseId = state.tasksCaseId;
    throw err;
  }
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

/**
 * Takes a task's comments as they arrived. Reading them marked them read, and they tell how many
 * there are now. They become the open thread only if it is still the one asked for last: the
 * user may have closed it, or asked for another, while they were on their way.
 */
export function keepComments(taskId, comments) {
  const comment_count = comments.reduce((n, c) => n + 1 + c.replies.length, 0);
  changeTasks((tasks) =>
    tasks.map((t) => (t.task_id === taskId ? { ...t, comment_count, unread_comment_count: 0 } : t))
  );
  if (state.commentWantedId !== taskId) return;
  // A reply being written belongs to the thread it is in.
  if (state.commentTaskId !== taskId) state.replyingToId = null;
  Object.assign(state, { commentTaskId: taskId, comments });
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
  Object.assign(state, { tasks, moods, tasksCaseId: caseId });
}

/**
 * Counts the unread notifications, and returns whether their number changed.
 * It grows when someone assigns or finishes a task, and shrinks when that is taken back.
 */
export async function refreshUnread() {
  const { token } = state;
  try {
    const { count } = await api("/notifications/unread-count");
    // A count asked for before the user signed out is nobody's.
    if (token !== state.token) return false;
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
 * Loads the tasks because something says they changed. What comes to be owed while they are on
 * their way is owed to the next load, and so are they if this one fails: `loadNews` then brings
 * them.
 */
export async function loadDueTasks() {
  tasksDue = false;
  try {
    await loadTasks();
  } catch (err) {
    tasksDue = true;
    throw err;
  }
}

/**
 * Brings what others did meanwhile, and returns whether there was any. When the notifications
 * changed, so did the tasks, and they are loaded again. `afterAbsence` loads them whatever the
 * notifications say. It fails when the tasks could not be loaded.
 */
export async function loadNews(afterAbsence = false) {
  const early = tasksDue || afterAbsence;
  // Tasks already known to be due do not wait for the count: both are asked for at once.
  const [changed] = await Promise.all([refreshUnread(), early && loadDueTasks()]);
  if (changed && !early) await loadDueTasks();
  return early || changed;
}

/**
 * Marks every notification read. One that arrived since the last count is read with the rest,
 * and the count can no longer tell of it, so the tasks are owed to the next `loadNews`.
 */
export async function readAllNotifications() {
  await api("/notifications/read", { method: "POST", body: {} });
  tasksDue = true;
}

/**
 * Counts the notifications again after a change here took some away with it. The count also
 * changes when someone else did something, so the tasks are then loaded again. If that fails,
 * the page stays as the change left it, and the tasks are owed to the next `loadNews`.
 */
export async function recountUnread() {
  if (await refreshUnread()) await loadDueTasks().catch(() => {});
}
