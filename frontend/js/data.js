/** Loads what the signed-in user sees into the state. */

import { api } from "./api.js";
import { selectedCase, state } from "./state.js";

/** `caseId` is the case to show, if the user turns out to have it. */
export async function loadSession(caseId) {
  [state.user] = await Promise.all([api("/me"), loadCases(caseId), refreshUnread()]);
}

/** The user's cases, newest first. `selected` is shown if it is among them, or else the newest. */
export async function loadCases(selected = state.selectedCaseId) {
  state.cases = await api("/cases");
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

/** Comments and the replies to them. */
const howMany = (comments) => comments.reduce((n, c) => n + 1 + c.replies.length, 0);

/**
 * Takes a task's comments as they arrived. Reading them marked them read, and they tell how many
 * there are now. They become the open thread only if it is still the one asked for last: the
 * user may have closed it, or asked for another, while they were on their way.
 */
export function keepComments(taskId, comments) {
  const comment_count = howMany(comments);
  changeTasks((tasks) =>
    tasks.map((t) => (t.task_id === taskId ? { ...t, comment_count, unread_comment_count: 0 } : t))
  );
  if (state.commentWantedId !== taskId) return;
  // A reply being written belongs to the thread it is in.
  if (state.commentTaskId !== taskId) state.replyingToId = null;
  Object.assign(state, { commentTaskId: taskId, comments });
}

/** Counts the times the tasks were asked for, and tells which of them was the last to arrive. */
let turns = 0;
let arrived = 0;

/**
 * Tasks and moods of the selected case, which is known to have come to `revision`. An answer for
 * a case the user has left is dropped, and so is one that a later answer has overtaken.
 */
export async function loadTasks(revision = selectedCase()?.revision) {
  const caseId = state.selectedCaseId;
  const asked = changes;
  const turn = (turns += 1);
  const [tasks, moods] = caseId
    ? await Promise.all([
        api(`/cases/${caseId}/tasks`),
        api(`/cases/${caseId}/moods`),
      ])
    : [[], []];
  if (caseId !== state.selectedCaseId || turn < arrived) return;
  if (asked !== changes) return loadTasks(revision);
  arrived = turn;
  Object.assign(state, { tasks, moods, tasksCaseId: caseId, tasksRevision: revision });
}

/** Counts the unread notifications. A count that does not come leaves the last one known. */
export async function refreshUnread() {
  const { token } = state;
  const { count } = await api("/notifications/unread-count").catch(() => ({ count: null }));
  // A count asked for before the user signed out is nobody's.
  if (count !== null && token === state.token) state.unreadCount = count;
}

/**
 * Reads the open thread again if it has other comments by now than the ones shown, and returns
 * whether it did. That marks them read, so it is for when the page can be drawn with them.
 */
export async function refreshThread() {
  const taskId = state.commentTaskId;
  const task = state.tasks.find((t) => t.task_id === taskId);
  if (!task || task.comment_count === howMany(state.comments)) return false;
  keepComments(taskId, await api(`/tasks/${taskId}/comments`));
  // Reading them also read the notification that told of them.
  await refreshUnread();
  return true;
}

/**
 * Brings what changed meanwhile, and returns whether anything did. Every change to a case raises
 * its revision, whoever made it, so the cases tell when to load the tasks and the moods again.
 * The cases are kept only once that is done: if it fails, the next time finds the same change.
 */
export async function loadNews() {
  const { token } = state;
  const [cases] = await Promise.all([api("/cases"), refreshUnread()]);
  // Cases asked for before the user signed out are nobody's.
  if (token !== state.token) return false;

  const known = new Map(state.cases.map((c) => [c.case_id, c.revision]));
  const changed = cases.some((c) => known.get(c.case_id) !== c.revision);
  const shown = cases.find((c) => c.case_id === state.selectedCaseId);
  // The tasks may be older than what is known of their case: it changed while another was shown.
  const isBehind =
    shown && (shown.case_id !== state.tasksCaseId || shown.revision !== state.tasksRevision);
  if (!changed && !isBehind) return false;

  if (isBehind) await loadTasks(shown.revision);
  else if (!state.selectedCaseId) await selectCase(cases[0].case_id);
  if (token !== state.token) return false;
  // A case created here while the list was on its way is not in it.
  const listed = new Set(cases.map((c) => c.case_id));
  state.cases = [...state.cases.filter((c) => !listed.has(c.case_id)), ...cases];
  return true;
}
