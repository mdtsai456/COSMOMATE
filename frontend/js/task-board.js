import { api, setError, submitOnce } from "./api.js";
import { commentPanel } from "./comments.js";
import { loadTasks, refreshUnread } from "./data.js";
import { escapeHtml } from "./html.js";
import { isDone } from "./progress.js";
import { closeComments, closeTaskPanels, state } from "./state.js";

const STACKS = {
  open: { title: "未完成", holds: (t) => !isDone(t) },
  done: { title: "已完成", holds: isDone, hideWhenEmpty: true },
  expert: { title: "專家指派", holds: (t) => t.assigned_by_role === "Expert" },
  parent: { title: "家長指派", holds: (t) => t.assigned_by_role === "Parent" },
};

const STACKS_BY_VIEW = { open: ["open", "done"], history: ["expert", "parent"] };

const AVATAR_COUNT = 9;

/** Spreads consecutive tasks over the pictures, and always gives a task the same one. */
const avatar = (taskId) => `/img/task${((taskId * 17 + 31) % AVATAR_COUNT) + 1}.jpg`;

function taskRow(t, index) {
  const done = isDone(t);
  const isStudent = state.user.role === "Student";
  const isMine = t.assigned_by === state.user.user_id;
  const commentsOpen = state.commentTaskId === t.task_id;
  const unread = t.unread_comment_count;
  return `
    <li class="task-row${done ? " done" : ""}${commentsOpen ? " comments-open" : ""}"
      data-task-id="${t.task_id}" style="--stack-i: ${index}">
      <div class="task-row-main">
        <button type="button" class="task-dot ${t.assigned_by_role.toLowerCase()}" data-action="comments"
          aria-label="留言 ${t.comment_count} 則" aria-expanded="${commentsOpen}">
          <img src="${avatar(t.task_id)}" alt="" />
          ${unread ? `<span class="task-comment-badge">${unread > 99 ? "99+" : unread}</span>` : ""}
        </button>
        <div class="task-main">
          <h3>${escapeHtml(t.title)}</h3>
          ${t.content ? `<p>${escapeHtml(t.content)}</p>` : ""}
          <div class="task-meta">
            ${isStudent ? "" : `<span class="task-tag task-assigner">${t.assigned_by_role}</span>`}
            ${t.is_periodic ? `<span class="task-tag periodic">週期</span>` : ""}
            <span>${done ? "已完成" : "未完成"}</span>
            ${t.deadline ? `<span class="task-deadline">截止 ${escapeHtml(t.deadline)}</span>` : ""}
            ${isStudent ? "" : `<span class="task-assigner">${escapeHtml(t.assigned_by_name)}</span>`}
          </div>
          ${state.editingTaskId === t.task_id ? editForm(t) : ""}
        </div>
        <div class="task-side">
          <button type="button" class="task-comment-icon" data-action="comments" title="留言"
            aria-label="${t.comment_count ? `查看留言 ${t.comment_count} 則` : "留言"}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <path d="M21 12a8.5 8.5 0 0 1-8.5 8.5H8l-4 3v-3.5A8.5 8.5 0 1 1 21 12Z"/>
            </svg>
          </button>
          <div class="task-actions">
            ${
              isStudent && !done
                ? `<button type="button" class="dash-btn small" data-action="complete">完成</button>`
                : ""
            }
            ${
              isMine && !done
                ? `<button type="button" class="dash-ghost small" data-action="edit">編輯</button>
                   <button type="button" class="dash-btn danger small" data-action="delete">刪除</button>`
                : ""
            }
          </div>
        </div>
      </div>
      ${commentsOpen ? commentPanel() : ""}
    </li>`;
}

function editForm(t) {
  return `
    <form class="edit-form">
      <input name="title" value="${escapeHtml(t.title)}" required />
      <textarea name="content">${escapeHtml(t.content)}</textarea>
      <input name="deadline" value="${escapeHtml(t.deadline)}" placeholder="deadline" />
      <div class="task-actions">
        <button type="submit" class="dash-btn small">儲存</button>
        <button type="button" class="dash-ghost small" data-action="cancel-edit">取消</button>
      </div>
    </form>`;
}

function board(name) {
  const { title, holds, hideWhenEmpty } = STACKS[name];
  const tasks = state.tasks.filter(holds);
  if (!tasks.length && hideWhenEmpty) return "";
  if (tasks.some((t) => [state.commentTaskId, state.editingTaskId].includes(t.task_id))) {
    state.expandedStacks.add(name);
  }
  const list =
    tasks.length > 1
      ? `<ul class="task-list is-stack" data-stack="${name}" data-stack-count="${tasks.length}">
          <li class="task-stack-bar">
            <button type="button" class="dash-ghost small" data-action="collapse">收起任務</button>
          </li>
          ${tasks.map(taskRow).join("")}
        </ul>`
      : `<ul class="task-list">${
          tasks.map(taskRow).join("") || `<li class="empty">目前沒有${title}任務</li>`
        }</ul>`;
  return `
    <div class="task-board">
      <h3 class="task-board-title">${title}（${tasks.length}）</h3>
      ${list}
    </div>`;
}

export function renderTaskBoards() {
  const boards = document.getElementById("task-boards");
  boards.innerHTML = state.selectedCaseId
    ? STACKS_BY_VIEW[state.view].map(board).join("")
    : `<ul class="task-list"><li class="empty">請選擇 Case</li></ul>`;
  boards.querySelectorAll(".is-stack").forEach((list) => {
    setCollapsed(list, !state.expandedStacks.has(list.dataset.stack));
  });
}

/** A collapsed stack is one big button; an expanded one is an ordinary list. */
function setCollapsed(list, collapsed) {
  const { stack, stackCount } = list.dataset;
  const label = `${STACKS[stack].title}任務`;
  list.classList.toggle("is-collapsed", collapsed);
  list.setAttribute("aria-expanded", !collapsed);
  if (collapsed) {
    list.setAttribute("role", "button");
    list.setAttribute("tabindex", "0");
    list.setAttribute("aria-label", `${label}，點一下展開 ${stackCount} 筆`);
  } else {
    list.removeAttribute("role");
    list.removeAttribute("tabindex");
    list.setAttribute("aria-label", `${label}已展開，點任務空白處可收起`);
  }
}

function expand(list) {
  state.expandedStacks.add(list.dataset.stack);
  setCollapsed(list, false);
}

function collapse(list) {
  closeTaskPanels();
  state.expandedStacks.delete(list.dataset.stack);
  const boards = document.getElementById("task-boards");
  boards.querySelectorAll(".task-comments, .edit-form").forEach((el) => el.remove());
  boards.querySelectorAll(".comments-open").forEach((row) => row.classList.remove("comments-open"));
  setCollapsed(list, true);
}

/** What each button in the boards does, by its data-action. `onSaved` renders the page again. */
const ACTIONS = {
  collapse: (_taskId, button) => collapse(button.closest(".is-stack")),
  comments: toggleComments,
  complete: (taskId, button, onSaved) =>
    submitOnce(button, async () => {
      await api(`/tasks/${taskId}/complete`, { method: "POST" });
      await loadTasks();
      await refreshUnread();
      onSaved();
    }),
  delete: (taskId, button, onSaved) => {
    if (!confirm("確定刪除此任務？")) return;
    submitOnce(button, async () => {
      await api(`/tasks/${taskId}`, { method: "DELETE" });
      await loadTasks();
      onSaved();
    });
  },
  edit: (taskId) => {
    state.editingTaskId = taskId;
    renderTaskBoards();
  },
  "cancel-edit": () => {
    state.editingTaskId = null;
    setError("");
    renderTaskBoards();
  },
  reply: (_taskId, button) => {
    state.replyingToId = Number(button.dataset.commentId);
    renderTaskBoards();
  },
  "cancel-reply": () => {
    state.replyingToId = null;
    renderTaskBoards();
  },
};

async function toggleComments(taskId) {
  if (state.commentTaskId === taskId) {
    closeComments();
    renderTaskBoards();
    return;
  }
  setError("");
  try {
    state.comments = await api(`/tasks/${taskId}/comments`);
    state.commentTaskId = taskId;
    state.replyingToId = null;
    state.tasks.find((t) => t.task_id === taskId).unread_comment_count = 0;
    renderTaskBoards();
  } catch (err) {
    setError(err.message);
  }
}

function saveEdit(taskId, form, onSaved) {
  const text = (name) => form.elements[name].value.trim();
  submitOnce(form.querySelector("[type=submit]"), async () => {
    await api(`/tasks/${taskId}`, {
      method: "PATCH",
      body: {
        title: text("title"),
        content: text("content") || null,
        deadline: text("deadline") || null,
      },
    });
    state.editingTaskId = null;
    await loadTasks();
    onSaved();
  });
}

function postComment(taskId, form) {
  const content = form.elements.content.value.trim();
  if (!content) return;
  submitOnce(form.querySelector("[type=submit]"), async () => {
    await api(`/tasks/${taskId}/comments`, {
      method: "POST",
      body: { content, parent_comment_id: Number(form.dataset.parentId) || null },
    });
    closeComments();
    await loadTasks();
    renderTaskBoards();
  });
}

const taskIdOf = (el) => Number(el.closest("[data-task-id]")?.dataset.taskId);

export function bindTaskBoards(onSaved) {
  const boards = document.getElementById("task-boards");

  boards.addEventListener("click", (e) => {
    const stack = e.target.closest(".is-stack");
    const button = e.target.closest("[data-action]");
    if (stack?.classList.contains("is-collapsed")) expand(stack);
    else if (button) ACTIONS[button.dataset.action](taskIdOf(button), button, onSaved);
    else if (stack && !e.target.closest("button, .task-comments, .edit-form")) collapse(stack);
  });

  boards.addEventListener("keydown", (e) => {
    if (e.target.matches(".is-collapsed") && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      expand(e.target);
    }
  });

  boards.addEventListener("submit", (e) => {
    e.preventDefault();
    const send = e.target.matches(".edit-form") ? saveEdit : postComment;
    send(taskIdOf(e.target), e.target, onSaved);
  });
}
