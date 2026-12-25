import { isDone } from "./progress.js";

const TOKEN_KEY = "pcp_token";

const signedOut = () => ({
  token: "",
  user: null,
  cases: [],
  selectedCaseId: null,
  tasks: [],
  moods: [],
  /** The case the tasks and the moods are of. The selected one's may still be on their way. */
  tasksCaseId: null,
  moodPick: null,
  moodNote: "",
  moodDraftKey: null,
  view: "open",
  /** The task whose thread was asked for last. It is open once its comments have arrived. */
  commentWantedId: null,
  commentTaskId: null,
  comments: [],
  replyingToId: null,
  editingTaskId: null,
  unreadCount: 0,
  calendarMonth: null,
  /** Boards the user opened or closed, by name; the others keep their usual state. */
  boardsOpen: {},
  statusRangeDays: 14,
  appEntered: false,
});

export const state = { ...signedOut(), token: localStorage.getItem(TOKEN_KEY) || "" };

export function saveToken(token) {
  state.token = token;
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearSession() {
  Object.assign(state, signedOut());
  localStorage.removeItem(TOKEN_KEY);
}

export function selectedCase() {
  return state.cases.find((c) => c.case_id === state.selectedCaseId);
}

/** The finished tasks a student's level is made of, those deleted since among them. */
export function earnedCount() {
  return state.tasks.filter(isDone).length + (selectedCase()?.removed_done_count ?? 0);
}

export const caseTitle = (c) => c.case_name || `Case #${c.case_id}`;

export function closeComments() {
  state.commentWantedId = null;
  state.commentTaskId = null;
  state.comments = [];
  state.replyingToId = null;
}

/** Leaves the task list as it is first seen: nothing being edited, read or unfolded. */
export function resetTaskList() {
  closeComments();
  state.editingTaskId = null;
  state.boardsOpen = {};
}
