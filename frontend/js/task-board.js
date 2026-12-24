import { api, setError, submitOnce } from "./api.js";
import { commentPanel } from "./comments.js";
import { loadTasks, refreshUnread } from "./data.js";
import { deadlineInputValue, deadlineOrder, dueLabel } from "./dates.js";
import { escapeHtml } from "./html.js";
import { confirmDelete } from "./modals.js";
import { isDone } from "./progress.js";
import { closeComments, state } from "./state.js";
import { offerUndo } from "./undo.js";

const soonestFirst = (a, b) =>
  deadlineOrder(a.deadline).localeCompare(deadlineOrder(b.deadline)) || a.task_id - b.task_id;
const lastFinishedFirst = (a, b) => b.completed_at.localeCompare(a.completed_at);

/** The lists tasks are sorted into. Without `order`, the newest task comes first. */
const BOARDS = {
  open: { title: "未完成", holds: (t) => !isDone(t), order: soonestFirst, startsOpen: true },
  done: { title: "已完成", holds: isDone, order: lastFinishedFirst, hideWhenEmpty: true },
  expert: { title: "專家指派", holds: (t) => t.assigned_by_role === "Expert" },
  parent: { title: "家長指派", holds: (t) => t.assigned_by_role === "Parent" },
};

const BOARDS_BY_VIEW = { open: ["open", "done"], history: ["expert", "parent"] };

const EMPTY = {
  open: "沒有未完成的任務",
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
            ${state.view === "history" ? `<span class="tag${done ? " tag--done" : ""}">${done ? "已完成" : "未完成"}</span>` : ""}
            ${t.is_periodic ? `<span class="tag tag--periodic">週期</span>` : ""}
            ${dueTag(t)}
            ${isStudent ? "" : `<span>${escapeHtml(t.assigned_by_name)}（${t.assigned_by_role}）指派</span>`}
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
    <form class="form edit-form">
      <label>標題
        <input name="title" value="${escapeHtml(t.title)}" required />
      </label>
      <label>內容
        <textarea name="content" rows="2">${escapeHtml(t.content)}</textarea>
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
  return state.boardsOpen[name] ?? Boolean(BOARDS[name].startsOpen);
}

function board(name) {
  const { title, holds, order, hideWhenEmpty } = BOARDS[name];
  const tasks = state.tasks.filter(holds);
  if (order) tasks.sort(order);
  if (!tasks.length && hideWhenEmpty) return "";

  const folds = tasks.length > 1;
  const open = !folds || isOpen(name, tasks);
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
        <h3>${title}<span>${tasks.length}</span></h3>
        ${toggle}
      </header>
      ${list}
    </section>`;
}

export function renderTaskBoards() {
  document.getElementById("task-boards").innerHTML = BOARDS_BY_VIEW[state.view].map(board).join("");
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

/** Opens the board a task lies in and brings the task into view. */
export function revealTask(taskId) {
  const task = state.tasks.find((t) => t.task_id === taskId);
  if (!task) return;
  const name = BOARDS_BY_VIEW[state.view].find((board) => BOARDS[board].holds(task));
  state.boardsOpen[name] = true;
  renderTaskBoards();

  const row = document.querySelector(`#task-boards [data-task-id="${taskId}"]`);
  row.classList.add("is-revealed");
  row.scrollIntoView({ block: "center" });
}

/** Reloads after a change. `onSaved` renders the whole page, whose numbers changed too. */
async function saved(onSaved) {
  await Promise.all([loadTasks(), refreshUnread()]);
  onSaved();
}

/** What each button in the boards does, by its data-action. */
const ACTIONS = {
  "toggle-board": (_taskId, element) => toggleBoard(element),
  comments: toggleComments,
  // One press finishes a task, so one press takes it back.
  complete: (taskId, button, onSaved) =>
    submitOnce(button, async () => {
      const { title } = state.tasks.find((t) => t.task_id === taskId);
      await api(`/tasks/${taskId}/complete`, { method: "POST" });
      offerUndo(`已完成「${title}」`, async () => {
        await api(`/tasks/${taskId}/complete`, { method: "DELETE" });
        await saved(onSaved);
      });
      await saved(onSaved);
    }),
  delete: (taskId, _button, onSaved) => {
    const { title } = state.tasks.find((t) => t.task_id === taskId);
    confirmDelete({
      title: "刪除這個任務？",
      body: `「${title}」和它的留言會一併刪除，無法復原。`,
      action: "刪除任務",
      run: async () => {
        await api(`/tasks/${taskId}`, { method: "DELETE" });
        await saved(onSaved);
      },
    });
  },
  edit: (taskId) => {
    state.editingTaskId = taskId;
    renderTaskBoards();
    document.querySelector(".edit-form input").focus();
  },
  "cancel-edit": () => {
    state.editingTaskId = null;
    setError("");
    renderTaskBoards();
  },
  reply: (_taskId, button) => {
    state.replyingToId = Number(button.dataset.commentId);
    renderTaskBoards();
    document.querySelector(".comment-form[data-parent-id] textarea").focus();
  },
  "cancel-reply": () => {
    state.replyingToId = null;
    renderTaskBoards();
  },
};

async function loadComments(taskId) {
  state.comments = await api(`/tasks/${taskId}/comments`);
  state.commentTaskId = taskId;
  state.replyingToId = null;
}

async function toggleComments(taskId) {
  if (state.commentTaskId === taskId) {
    closeComments();
    renderTaskBoards();
    return;
  }
  setError("");
  try {
    await loadComments(taskId);
    // Reading the comments marked them as read.
    state.tasks.find((t) => t.task_id === taskId).unread_comment_count = 0;
    renderTaskBoards();
  } catch (err) {
    setError(err.message);
  }
}

function saveEdit(taskId, form, onSaved) {
  const { title, content, deadline } = form.elements;
  submitOnce(form.querySelector("[type=submit]"), async () => {
    const body = { title: title.value.trim(), content: content.value.trim() || null };
    // A deadline the form could not show is kept unless it was given a new one.
    if (deadline.value !== deadline.defaultValue) {
      body.deadline = deadline.value.replace("T", " ") || null;
    }
    await api(`/tasks/${taskId}`, { method: "PATCH", body });
    state.editingTaskId = null;
    await saved(onSaved);
  });
}

/** The thread stays open, now with the new comment in it. */
function postComment(taskId, form) {
  const content = form.elements.content.value.trim();
  if (!content) return;
  submitOnce(form.querySelector("[type=submit]"), async () => {
    await api(`/tasks/${taskId}/comments`, {
      method: "POST",
      body: { content, parent_comment_id: Number(form.dataset.parentId) || null },
    });
    await Promise.all([loadComments(taskId), loadTasks()]);
    renderTaskBoards();
  });
}

const taskIdOf = (el) => Number(el.closest("[data-task-id]")?.dataset.taskId);

export function bindTaskBoards(onSaved) {
  const boards = document.getElementById("task-boards");

  boards.addEventListener("click", (e) => {
    const element = e.target.closest("[data-action]");
    if (element) ACTIONS[element.dataset.action](taskIdOf(element), element, onSaved);
  });

  boards.addEventListener("submit", (e) => {
    e.preventDefault();
    const send = e.target.matches(".edit-form") ? saveEdit : postComment;
    send(taskIdOf(e.target), e.target, onSaved);
  });
}
