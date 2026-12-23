const TOKEN_KEY = "pcp_token";

const signedOut = () => ({
  token: "",
  user: null,
  cases: [],
  selectedCaseId: null,
  tasks: [],
  moods: [],
  moodPick: null,
  moodNote: "",
  moodDraftKey: null,
  view: "open",
  error: "",
  commentTaskId: null,
  comments: [],
  replyingToId: null,
  editingTaskId: null,
  unreadCount: 0,
  notifications: [],
  showNotifPanel: false,
  calendarMonth: null,
  expandedStacks: new Set(),
  statusRangeDays: 14,
  appEntered: false,
  sidebarOpen: false,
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

export const caseTitle = (c) => c.case_name || `Case #${c.case_id}`;

export function closeComments() {
  state.commentTaskId = null;
  state.comments = [];
  state.replyingToId = null;
}

export function closeTaskPanels() {
  closeComments();
  state.editingTaskId = null;
}
