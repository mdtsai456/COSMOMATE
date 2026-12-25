import { isDone } from "./progress.js";

const TOKEN_KEY = "pcp_token";
/** What was loaded last. This browser keeps it as long as it keeps the login. */
export const KEPT_KEY = "pcp_page";

const signedOut = () => ({
  token: "",
  user: null,
  cases: [],
  selectedCaseId: null,
  tasks: [],
  moods: [],
  /** The case the tasks and the moods are of. The selected one's may still be on their way. */
  tasksCaseId: null,
  /** The revision of that case the tasks and the moods are at least as new as. */
  tasksRevision: null,
  /** The mood of a day as the student changed it and has not saved it, or null. */
  moodDraft: null,
  view: "open",
  /** The task whose thread was asked for last. It is open once its comments have arrived. */
  commentWantedId: null,
  commentTaskId: null,
  comments: [],
  replyingToId: null,
  editingTaskId: null,
  unreadCount: 0,
  calendarMonth: null,
  /** The day chosen on the calendar. The task list then shows only what is due on it. */
  calendarDay: null,
  /** Boards the user opened or closed, by name; the others keep their usual state. */
  boardsOpen: {},
  statusRangeDays: 14,
  appEntered: false,
});

/** The login this browser holds, which another tab may have changed. */
export const savedToken = () => localStorage.getItem(TOKEN_KEY) || "";

export const state = { ...signedOut(), token: savedToken() };

export function saveToken(token) {
  state.token = token;
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearSession() {
  Object.assign(state, signedOut());
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(KEPT_KEY);
  delete globalThis.early;
}

export function selectedCase() {
  return state.cases.find((c) => c.case_id === state.selectedCaseId);
}

/** The finished tasks a student's level is made of, those deleted since among them. */
export function earnedCount() {
  return state.tasks.filter(isDone).length + (selectedCase()?.removed_done_count ?? 0);
}

export const ROLE_NAMES = { Student: "學生", Parent: "家長", Expert: "專家", Admin: "管理者" };

export const caseTitle = (c) => c.case_name || `Case #${c.case_id}`;

export function closeComments() {
  state.commentWantedId = null;
  state.commentTaskId = null;
  state.comments = [];
  state.replyingToId = null;
}

/**
 * Leaves the task list as it is first seen: nothing being edited, read, unfolded or picked
 * by its day.
 */
export function resetTaskList() {
  closeComments();
  state.editingTaskId = null;
  state.boardsOpen = {};
  state.calendarDay = null;
}
