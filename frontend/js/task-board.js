import { api, setError, submitOnce } from "./api.js";
import { commentPanel } from "./comments.js";
import { changeTasks, keepComments, loadNews, loadTasks, refreshUnread } from "./data.js";
import { dayLabel, deadlineInputValue, deadlineKey, dueLabel, todayKey } from "./dates.js";
import { escapeHtml } from "./html.js";
import { confirmDelete } from "./modals.js";
import { keepingInput } from "./page.js";
import { isDone } from "./progress.js";
import { closeComments, ROLE_NAMES, state } from "./state.js";
import { offerUndo } from "./undo.js";

/** For tasks that all have a deadline. */
const soonestFirst = (a, b) => a.deadline.localeCompare(b.deadline) || a.task_id - b.task_id;

/** Where an open task stands in time. One without a deadline can be done at any time. */
function timing(t) {
  if (isDone(t)) return "done";
  return t.deadline ? dueLabel(t.deadline).state || "later" : "undated";
}
const during = (when) => (t) => timing(t) === when;
const lastFinishedFirst = (a, b) => b.completed_at.localeCompare(a.completed_at);

/**
 * The lists tasks are sorted into. Without `order`, the newest task comes first. A board with more
 * tasks than `opensUpTo` starts closed: what is long overdue must not bury the rest.
 */
const BOARDS = {
  today: { title: "今天", holds: during("today"), order: soonestFirst, opensUpTo: Infinity },
  overdue: { title: "逾期", holds: during("overdue"), order: soonestFirst, opensUpTo: 3, hideWhenEmpty: true },
  undated: { title: "沒有期限", holds: during("undated"), opensUpTo: Infinity, hideWhenEmpty: true },
  later: { title: "之後", holds: during("later"), order: soonestFirst, hideWhenEmpty: true },
  done: { title: "已完成", holds: isDone, order: lastFinishedFirst, hideWhenEmpty: true },
  /** What is due on the day chosen on the calendar, finished or not. */
  day: {
    get title() {
      return dayLabel(state.calendarDay);
    },
    holds: (t) => deadlineKey(t.deadline) === state.calendarDay,
    order: soonestFirst,
    opensUpTo: Infinity,
  },
  expert: { title: "專家指派", holds: (t) => t.assigned_by_role === "Expert" },
  parent: { title: "家長指派", holds: (t) => t.assigned_by_role === "Parent" },
};

/** The boards of the view on screen; none in a view without tasks. */
function boardNames() {
  if (state.view === "history") return ["expert", "parent"];
  if (state.view !== "open") return [];
  return state.calendarDay ? ["day"] : ["today", "overdue", "undated", "later", "done"];
}

const EMPTY = {
  today: "今天沒有要完成的任務",
  day: "這一天沒有任務",
  expert: "專家還沒有指派任務",
  parent: "家長還沒有指派任務",
};

/** A closed board shows its first task on top of a small pile. */
const PILE = 3;
const AVATAR_COUNT = 9;

/** Spreads consecutive tasks over the pictures, and always gives a task the same one. */
const avatar = (taskId) => `/img/task${((taskId * 17 + 31) % AVATAR_COUNT) + 1}.webp`;

function dueTag(t) {
  if (!t.deadline) return "";
  const { text, state: due } = dueLabel(t.deadline);
  const urgency = isDone(t) ? "" : due;
  const tone = urgency ? ` is-${urgency}` : "";
  return `<span class="task-due${tone}">${urgency === "overdue" ? "已逾期" : "截止"} ${escapeHtml(text)}</span>`;
}

function taskActions(t) {
  const done = isDone(t);
  const { role, user_id } = state.user;
  const mine = t.assigned_by === user_id && !done;
  const unread = t.unread_comment_count;
  return `
    <div class="task-actions">
      <button type="button" class="comment-btn" data-action="comments"
        aria-expanded="${state.commentTaskId === t.task_id}"
        aria-busy="${state.commentWantedId === t.task_id && state.commentTaskId !== t.task_id}"
        aria-label="留言 ${t.comment_count} 則${unread ? `，${unread} 則未讀` : ""}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path d="M21 12a8.5 8.5 0 0 1-8.5 8.5H8l-4 3v-3.5A8.5 8.5 0 1 1 21 12Z"/>
        </svg>
        ${t.comment_count ? `<span>${t.comment_count}</span>` : ""}
        ${unread ? `<span class="badge">${unread > 99 ? "99+" : unread}</span>` : ""}
      </button>
      ${mine ? `<button type="button" class="btn btn--quiet btn--small" data-action="edit">編輯</button>` : ""}
      ${mine ? `<button type="button" class="btn btn--quiet btn--small is-danger" data-action="delete">刪除</button>` : ""}
      ${role === "Student" && !done ? `<button type="button" class="btn btn--small" data-action="complete">完成</button>` : ""}
    </div>`;
}

/** A task as a card. In a pile it is only looked at, so it has nothing to press. */
function taskRow(t, index, inPile = false) {
  const done = isDone(t);
  const isStudent = state.user.role === "Student";
  const commentsOpen = state.commentTaskId === t.task_id;
  return `
    <li class="task-row${done ? " is-done" : ""}" data-task-id="${t.task_id}" style="--i:${index}">
      <div class="task-row-main">
        <img class="task-avatar" src="${avatar(t.task_id)}" alt="" width="44" height="44" />
        <div class="task-main">
          <h4>${escapeHtml(t.title)}</h4>
          ${t.content ? `<p>${escapeHtml(t.content)}</p>` : ""}
          <div class="task-meta">
            ${state.view === "history" || state.calendarDay ? `<span class="tag${done ? " tag--done" : ""}">${done ? "已完成" : "未完成"}</span>` : ""}
            ${t.is_periodic ? `<span class="tag tag--periodic">週期</span>` : ""}
            ${dueTag(t)}
            ${isStudent ? "" : `<span>${escapeHtml(t.assigned_by_name)}（${ROLE_NAMES[t.assigned_by_role]}）指派</span>`}
          </div>
        </div>
        ${inPile ? "" : taskActions(t)}
      </div>
      ${!inPile && state.editingTaskId === t.task_id ? editForm(t) : ""}
      ${!inPile && commentsOpen ? commentPanel() : ""}
    </li>`;
}

function editForm(t) {
  return `
    <form class="form edit-form" data-form="edit">
      <label>標題
        <input name="title" value="${escapeHtml(t.title)}" required maxlength="200" />
      </label>
      <label>內容
        <textarea name="content" rows="2" maxlength="2000">${escapeHtml(t.content)}</textarea>
      </label>
      <label>截止時間
        <input name="deadline" type="datetime-local" value="${deadlineInputValue(t.deadline)}" />
      </label>
      <div class="form-actions">
        <button type="button" class="btn btn--quiet btn--small" data-action="cancel-edit">取消</button>
        <button type="submit" class="btn btn--small">儲存</button>
      </div>
    </form>`;
}

/** A board with a task being read or edited is open, whatever the user last chose. */
function isOpen(name, tasks) {
  if (tasks.some((t) => [state.commentTaskId, state.editingTaskId].includes(t.task_id))) return true;
  return state.boardsOpen[name] ?? tasks.length <= (BOARDS[name].opensUpTo ?? 0);
}

function board(name) {
  const { title, holds, order, hideWhenEmpty } = BOARDS[name];
  const tasks = state.tasks.filter(holds);
  if (order) tasks.sort(order);
  if (!tasks.length && hideWhenEmpty) return "";

  const folds = tasks.length > 1;
  const open = !folds || isOpen(name, tasks);
  // Closed, the board hides the marks on its tasks that tell of comments nobody read yet.
  const unread = open ? 0 : tasks.reduce((n, t) => n + t.unread_comment_count, 0);
  const toggle = folds
    ? `<button type="button" class="btn btn--quiet btn--small" data-action="toggle-board"
        aria-expanded="${open}">${open ? "收起" : `展開 ${tasks.length} 筆`}</button>`
    : "";
  const list = open
    ? `<ul class="task-list">${
        tasks.map((t, i) => taskRow(t, i)).join("") || `<li class="empty">${EMPTY[name]}</li>`
      }</ul>`
    : `<div class="task-pile" data-action="toggle-board">
        <ul class="task-list">
          ${taskRow(tasks[0], 0, true)}
          ${`<li class="task-row" aria-hidden="true"></li>`.repeat(Math.min(tasks.length, PILE) - 1)}
        </ul>
        <p>點一下展開 ${tasks.length} 筆任務</p>
      </div>`;
  return `
    <section class="task-board" data-board="${name}">
      <header class="task-board-head">
        <h3>${title}<span>${tasks.length}</span>${
          unread ? `<em>${unread} 則未讀留言</em>` : ""
        }</h3>
        ${toggle}
      </header>
      ${list}
    </section>`;
}

/** Changes when time alone, without any news, makes the page read differently. */
export const timeOnPage = () => `${todayKey()} ${state.tasks.filter(during("overdue")).length}`;

/**
 * What the task list holds. The page is drawn with it at once: without it, the page would be too
 * short for a moment to stay scrolled where it was.
 */
export const taskBoards = () => boardNames().map(board).join("");

/**
 * Does nothing unless the page on screen is that of the view in the state. An answer may find
 * the user in a view without boards, or on the old page while another case and view load.
 */
function renderTaskBoards() {
  const boards = document.getElementById("task-boards");
  if (boards?.dataset.drawnFor !== state.view) return;
  keepingInput(() => {
    boards.innerHTML = taskBoards();
  });
}

/** Whether the keyboard is free: on an element drawn over, or a button waiting for its answer. */
function keyboardIsFree() {
  const held = document.activeElement;
  return !held || held === document.body || held.disabled;
}

/**
 * Gives the keyboard to a task's button, or to the heading over the tasks when it is not there.
 * It stays where it is when the user took it somewhere else while a request was on its way,
 * and a view without tasks has neither.
 */
function focusButton(taskId, action) {
  if (!keyboardIsFree()) return;
  const button = document.querySelector(`[data-task-id="${taskId}"] [data-action="${action}"]`);
  (button ?? document.getElementById("tasks-title"))?.focus();
}

/** The task whose button takes the keyboard when this one's goes away: the one below, or else above. */
function neighbour(button) {
  const alike = [...document.querySelectorAll(`#task-boards [data-action="${button.dataset.action}"]`)];
  const at = alike.indexOf(button);
  const near = alike[at + 1] ?? alike[at - 1];
  return near ? taskIdOf(near) : null;
}

function toggleBoard(element) {
  const { board: name } = element.closest("[data-board]").dataset;
  const opening = element.getAttribute("aria-expanded") !== "true";
  if (!opening) {
    closeComments();
    state.editingTaskId = null;
  }
  state.boardsOpen[name] = opening;
  renderTaskBoards();

  const board = document.querySelector(`[data-board="${name}"]`);
  if (opening) board.querySelector(".task-list").classList.add("is-unfolding");
  board.querySelector("[data-action=toggle-board]").focus({ preventScroll: true });
}

/**
 * Opens the board a task lies in and brings the task into view. The user may have gone on to
 * a view without boards while the task was on its way. Tells whether the task is there.
 */
export function revealTask(taskId) {
  const task = state.tasks.find((t) => t.task_id === taskId);
  const name = task && boardNames().find((board) => BOARDS[board].holds(task));
  if (!name) return false;
  state.boardsOpen[name] = true;
  renderTaskBoards();

  const row = document.querySelector(`#task-boards [data-task-id="${taskId}"]`);
  row.classList.add("is-revealed");
  row.scrollIntoView({ block: "center" });
  return true;
}

/** Brings a task into view with its comments open. */
export function revealThread(taskId, onSaved) {
  if (revealTask(taskId) && state.commentTaskId !== taskId) {
    toggleComments(taskId, null, inThisCase(onSaved));
  }
}

/**
 * The server answers a change to a task with the task as it is now, which takes the place of
 * what was known of it. `onSaved` renders the whole page, whose numbers changed too.
 */
function keep(task, onSaved) {
  changeTasks((tasks) => tasks.map((t) => (t.task_id === task.task_id ? task : t)));
  onSaved();
}

/** The server's answers when a task is gone, or is no longer in the state the page shows. */
const BEHIND = [404, 409];

/**
 * Asks the server about a task. Others change tasks without this page hearing of it, and the
 * server then refuses what the page asks: the tasks are loaded again, and `onSaved` draws them.
 */
async function ask(onSaved, path, options) {
  try {
    return await api(path, options);
  } catch (err) {
    if (BEHIND.includes(err.status)) {
      await loadTasks().catch(() => {});
      onSaved();
    }
    throw err;
  }
}

/** What each button in the boards does, by its data-action. */
const ACTIONS = {
  "toggle-board": (_taskId, element) => toggleBoard(element),
  comments: toggleComments,
  // One press finishes a task, so one press takes it back.
  complete: (taskId, button, onSaved) => {
    const next = neighbour(button);
    submitOnce(button, async () => {
      const done = await ask(onSaved, `/tasks/${taskId}/complete`, { method: "POST" });
      // Signed out meanwhile: the page the offer to take it back belongs to is gone.
      if (!state.user) return;
      keep(done, onSaved);
      focusButton(next, "complete");
      offerUndo(`已完成「${done.title}」`, async () => {
        keep(await ask(onSaved, `/tasks/${taskId}/complete`, { method: "DELETE" }), onSaved);
        focusButton(taskId, "complete");
      });
    });
  },
  delete: (taskId, button, onSaved) => {
    const task = state.tasks.find((t) => t.task_id === taskId);
    // Someone else deleted it, and the page has not been drawn since. Now it is.
    if (!task) return onSaved();
    const next = neighbour(button);
    /** Deletes the tasks in `going`, which is what the server does when asked at `path`. */
    const remove = (path, going) => async (close) => {
      // The dialog goes before the page is drawn, also when the task turns out to be gone.
      const drawn = () => {
        close();
        onSaved();
      };
      await ask(drawn, path, { method: "DELETE" });
      changeTasks((tasks) => tasks.filter((t) => !going.includes(t.task_id)));
      // Their notifications went with them.
      await loadNews().catch(() => {});
      drawn();
      focusButton(next, "delete");
    };
    const one = remove(`/tasks/${taskId}`, [taskId]);
    const rest = state.tasks.filter((t) => t.assignment_id === task.assignment_id && !isDone(t));
    if (!task.is_periodic || isDone(task) || rest.length < 2) {
      confirmDelete({
        title: "刪除這個任務？",
        body: `「${task.title}」和它的留言會一併刪除，無法復原。`,
        action: "刪除任務",
        run: one,
      });
      return;
    }
    const plan = `/cases/${state.selectedCaseId}/assignments/${task.assignment_id}`;
    confirmDelete({
      title: "刪除這一次，還是整個計畫？",
      body: `「${task.title}」還有 ${rest.length} 次沒有完成。任務和留言刪除後無法復原，已經完成的會保留。`,
      action: "只刪這一次",
      run: one,
      more: { action: `刪除剩下的 ${rest.length} 次`, run: remove(plan, rest.map((t) => t.task_id)) },
    });
  },
  edit: (taskId) => {
    state.editingTaskId = taskId;
    renderTaskBoards();
    document.querySelector(".edit-form input")?.focus();
  },
  "cancel-edit": (taskId) => {
    state.editingTaskId = null;
    setError("");
    renderTaskBoards();
    focusButton(taskId, "edit");
  },
  reply: (_taskId, button) => {
    state.replyingToId = Number(button.dataset.commentId);
    renderTaskBoards();
    document.querySelector(".comment-form[data-parent-id] textarea")?.focus();
  },
  "cancel-reply": () => {
    const commentId = state.replyingToId;
    state.replyingToId = null;
    renderTaskBoards();
    document.querySelector(`[data-comment-id="${commentId}"]`)?.focus();
  },
};

async function loadComments(taskId, onSaved) {
  keepComments(taskId, await ask(onSaved, `/tasks/${taskId}/comments`));
}

/**
 * Opens a task's thread, or closes it when it is open. While its comments are on their way the
 * button shows it, and pressing it again asks for nothing more.
 */
async function toggleComments(taskId, _button, onSaved) {
  const { user, commentWantedId: wanted } = state;
  if (state.commentTaskId === taskId) {
    closeComments();
    // Closing the open thread leaves another one that is on its way wanted.
    if (wanted !== taskId) state.commentWantedId = wanted;
    renderTaskBoards();
    return;
  }
  if (wanted === taskId) return;
  setError("");
  const unread = state.tasks.find((t) => t.task_id === taskId)?.unread_comment_count;
  state.commentWantedId = taskId;
  renderTaskBoards();
  try {
    await loadComments(taskId, onSaved);
    renderTaskBoards();
    if (!unread) return;
    // Reading them also read the notification that told of them.
    await refreshUnread();
    onSaved();
  } catch (err) {
    // The thread that is open, if any, is the one wanted again.
    if (state.commentWantedId === taskId) state.commentWantedId = state.commentTaskId;
    renderTaskBoards();
    // Signed out meanwhile, there is nobody to tell.
    if (state.user === user) setError(err.message);
  }
}

function saveEdit(taskId, form, onSaved) {
  submitOnce(form.querySelector("[type=submit]"), async () => {
    const { title, content, deadline } = form.elements;
    const changed = [title, content, deadline].filter((f) => f.value !== f.defaultValue);
    const body = Object.fromEntries(changed.map((f) => [f.name, f.value]));
    const edited = changed.length
      ? await ask(onSaved, `/tasks/${taskId}`, { method: "PATCH", body })
      : state.tasks.find((t) => t.task_id === taskId);
    state.editingTaskId = null;
    keep(edited, onSaved);
    focusButton(taskId, "edit");
  });
}

/** The thread stays open, now with the new comment in it. */
function postComment(taskId, form, onSaved) {
  const content = form.elements.content.value.trim();
  const parentId = Number(form.dataset.parentId) || null;
  if (!content) return;
  submitOnce(form.querySelector("[type=submit]"), async () => {
    await ask(onSaved, `/tasks/${taskId}/comments`, {
      method: "POST",
      body: { content, parent_comment_id: parentId },
    });
    // Sent: a reply's form goes, and the box for a new comment is empty again, wherever drawing
    // the boards meanwhile has put it. What is being written in the other one stays.
    const box = `[data-task-id="${taskId}"] [data-form="comment"]`;
    if (!parentId) document.querySelector(box)?.reset();
    else if (state.replyingToId === parentId) state.replyingToId = null;
    await loadComments(taskId, onSaved);
    renderTaskBoards();
    // The button that sent it was drawn over. The keyboard goes back to the comment that was
    // answered, or to the box for the next comment.
    const next = parentId ? `[data-comment-id="${parentId}"]` : `${box} textarea`;
    if (keyboardIsFree()) document.querySelector(`#task-boards ${next}`)?.focus();
  });
}

const taskIdOf = (el) => Number(el.closest("[data-task-id]")?.dataset.taskId);

/**
 * `onSaved` for something pressed now. Its answer may arrive after the user has gone on to
 * another case, whose tasks are still on their way; the page is not drawn for the old one then.
 */
function inThisCase(onSaved) {
  const caseId = state.selectedCaseId;
  return (...args) => {
    if (caseId === state.selectedCaseId) onSaved(...args);
  };
}

export function bindTaskBoards(onSaved) {
  const boards = document.getElementById("task-boards");

  boards.addEventListener("click", (e) => {
    const element = e.target.closest("[data-action]");
    if (element) ACTIONS[element.dataset.action](taskIdOf(element), element, inThisCase(onSaved));
  });

  // Enter held down presses a button once. Without this, holding it on 完成 would go on to
  // finish the next task, which the keyboard moves to, and the one after it.
  boards.addEventListener("keydown", (e) => {
    if (e.repeat && e.key === "Enter" && e.target.closest("button")) e.preventDefault();
  });

  boards.addEventListener("submit", (e) => {
    e.preventDefault();
    const send = e.target.matches(".edit-form") ? saveEdit : postComment;
    send(taskIdOf(e.target), e.target, inThisCase(onSaved));
  });
}
