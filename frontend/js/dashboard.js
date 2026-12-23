import { achievementsSection, levelImage } from "./achievements.js";
import { api, endSession, setError, submitOnce } from "./api.js";
import { calendarCard, moveMonth } from "./calendar.js";
import { loadNotifications, loadTasks, refreshUnread } from "./data.js";
import { formatTime } from "./dates.js";
import { escapeHtml } from "./html.js";
import { openAssign, openClearHistory, openNewCase } from "./modals.js";
import { bindMoodCard, moodCard } from "./mood-card.js";
import { showPage } from "./page.js";
import { completion, studentLevel } from "./progress.js";
import { caseTitle, closeTaskPanels, selectedCase, state } from "./state.js";
import { statusSection } from "./status.js";
import { bindTaskBoards, renderTaskBoards } from "./task-board.js";

const VIEWS = {
  open: {
    label: "任務清單",
    icon: `<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>`,
    count: (stats) => stats.total,
  },
  history: {
    label: "歷史紀錄",
    icon: `<path d="M4 12a8 8 0 1 0 2.3-5.7"/><polyline points="4 5 4 9 8 9"/><path d="M12 8v5l3 2"/>`,
    count: (stats) => stats.total,
  },
  status: {
    label: "狀態追蹤",
    icon: `<path d="M3 12h4l2.5-6 5 12 2.5-6H21"/>`,
    count: (stats) => stats.total - stats.done,
  },
  achievements: {
    label: "達成成就",
    icon: `<path d="M8 5h8v5a4 4 0 0 1-8 0V5Z"/><path d="M8 7H5a2 2 0 0 0 2 4"/><path d="M16 7h3a2 2 0 0 1-2 4"/><path d="M12 14v3"/><path d="M9 20h6"/>`,
    count: (stats) => studentLevel(stats.done),
  },
};

const VIEWS_BY_ROLE = {
  Student: ["open", "achievements"],
  Parent: ["open", "history"],
  Expert: ["open", "history", "status"],
  Admin: ["open", "history"],
};

/** What assigning a task is called, for the roles that may do it. */
const ASSIGN_LABELS = { Expert: "Assign", Parent: "Contract" };

const NEW_CASE = "new";

export function renderApp() {
  const stats = completion(state.tasks);
  showPage("app", `
    <div class="dash${state.appEntered ? "" : " fade-in"}${state.sidebarOpen ? " sidebar-open" : ""}">
      ${sidebar(stats)}
      <div class="dash-main">
        ${topBar()}
        ${state.showNotifPanel ? notificationPanel() : ""}
        <div class="dash-body">
          <p class="error" role="alert" data-error>${escapeHtml(state.error)}</p>
          ${currentView(stats)}
        </div>
      </div>
    </div>
    <div id="modal-root"></div>
  `);
  state.appEntered = true;
  bindShell();
  if (document.getElementById("task-boards")) {
    renderTaskBoards();
    bindTaskBoards(renderApp);
  }
  bindMoodCard();
}

function currentView(stats) {
  switch (state.view) {
    case "achievements":
      return achievementsSection(studentLevel(stats.done));
    case "status":
      return statusSection();
    case "history":
      return taskSection(stats);
    default:
      return `
        ${state.user.role === "Student" ? levelBadge(studentLevel(stats.done)) : ""}
        <section class="dash-stats">
          ${progressCard(stats)}
          ${calendarCard()}
          ${moodCard()}
        </section>
        ${taskSection(stats)}`;
  }
}

function sidebar(stats) {
  const open = state.sidebarOpen;
  const buttons = VIEWS_BY_ROLE[state.user.role].map((id) => {
    const { label, icon, count } = VIEWS[id];
    return `
      <button type="button" class="dash-nav-btn${state.view === id ? " active" : ""}"
        data-view="${id}" aria-label="${label}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${icon}</svg>
        <span class="dash-nav-label">${label}</span>
        <span class="dash-nav-count">${count(stats)}</span>
      </button>`;
  });
  return `
    <aside class="dash-sidebar${open ? " is-open" : ""}">
      <button type="button" class="dash-sidebar-toggle" id="sidebar-toggle"
        aria-label="${open ? "收起側邊欄" : "展開側邊欄"}" aria-expanded="${open}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="${open ? "15 18 9 12 15 6" : "9 18 15 12 9 6"}" />
        </svg>
      </button>
      <nav class="dash-nav" aria-label="任務篩選">${buttons.join("")}</nav>
    </aside>`;
}

function topBar() {
  return `
    <header class="dash-top">
      <div class="dash-top-left">
        <div class="dash-brand">
          <img class="dash-brand__logo" src="/img/cosmo-logo-dash.png" alt="COSMOMATE" />
        </div>
        ${casePicker()}
      </div>
      <div class="dash-top-right">
        <span>${escapeHtml(state.user.display_name)}</span>
        <span class="role-pill">${state.user.role}</span>
        <button type="button" class="dash-icon-btn" id="notif-btn" aria-label="通知">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M6 9a6 6 0 1 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9"/>
            <path d="M10 20a2 2 0 0 0 4 0"/>
          </svg>
          ${unreadBadge()}
        </button>
        <button type="button" class="dash-icon-btn" id="logout-btn" aria-label="登出" title="登出">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
            <polyline points="16 17 21 12 16 7"/>
            <line x1="21" y1="12" x2="9" y2="12"/>
          </svg>
        </button>
      </div>
    </header>`;
}

function casePicker() {
  const { role } = state.user;
  if (role === "Student") return "";
  if (role === "Admin") return `<span class="stat-sub">Admin 請使用 /docs</span>`;
  if (role === "Parent" && !state.cases.length) return `<span class="stat-sub">尚無 Case</span>`;

  const options = state.cases.map(
    (c) => `
      <option value="${c.case_id}"${c.case_id === state.selectedCaseId ? " selected" : ""}>
        ${escapeHtml(caseTitle(c))} · ${escapeHtml(c.student_name)}
      </option>`
  );
  return `
    <select class="dash-case-select" id="case-select" aria-label="選擇 Case">
      ${options.join("") || `<option value="" disabled selected>尚無 Case</option>`}
      ${role === "Expert" ? `<option value="${NEW_CASE}">＋ 新增 Case</option>` : ""}
    </select>`;
}

function unreadBadge() {
  if (!state.unreadCount) return "";
  return `<span class="dash-badge">${state.unreadCount > 99 ? "99+" : state.unreadCount}</span>`;
}

/** Updates the bell alone, for when the rest of the page must stay as it is. */
export function paintUnreadBadge() {
  const bell = document.getElementById("notif-btn");
  bell?.querySelector(".dash-badge")?.remove();
  bell?.insertAdjacentHTML("beforeend", unreadBadge());
}

function notificationPanel() {
  const items = state.notifications.map(
    (n) => `
      <li class="notif-item${n.is_read ? "" : " unread"}" data-notif-id="${n.notification_id}" data-case-id="${n.case_id}">
        <div>${n.type === "task_completed" ? "任務已完成" : "新任務指派"}：${escapeHtml(n.task_title)}</div>
        <small>${escapeHtml(n.actor_name)}（${n.actor_role}）· ${formatTime(n.created_at)}</small>
      </li>`
  );
  return `
    <div class="notif-panel" id="notif-panel">
      <div class="notif-panel-head">
        <strong>通知</strong>
        <button type="button" class="dash-ghost small" id="mark-all-read">全部已讀</button>
      </div>
      <ul class="notif-list">${items.join("") || `<li class="empty">目前沒有通知</li>`}</ul>
    </div>`;
}

function levelBadge(level) {
  return `
    <div class="level-row">
      <article class="student-profile" aria-label="目前等級 ${level}">
        <div class="stat-card stat-card--level">
          <img src="${levelImage(level)}" alt="" />
        </div>
        <p class="student-level-label">Level ${level}</p>
      </article>
    </div>`;
}

function progressCard({ total, done, pct }) {
  return `
    <article class="stat-card stat-card--progress">
      <p class="stat-label">所有任務完成度</p>
      <p class="stat-value">${pct}%</p>
      <p class="stat-sub">${done} / ${total} 已完成</p>
      <div class="progress-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
    </article>`;
}

function taskSection({ total, done }) {
  const selected = selectedCase();
  return `
    <section class="task-section">
      <div class="task-section-head">
        <div>
          <h2>${VIEWS[state.view].label}（${total}）</h2>
          <p>${
            selected
              ? `${escapeHtml(caseTitle(selected))} · 本案共 ${total} 筆，已完成 ${done}`
              : "請選擇 Case"
          }</p>
        </div>
        ${selected ? taskSectionButton() : ""}
      </div>
      <div id="task-boards"></div>
    </section>`;
}

function taskSectionButton() {
  const { role } = state.user;
  if (state.view === "history") {
    return role === "Expert"
      ? `<button type="button" class="dash-btn danger" id="clear-history-btn">清空</button>`
      : "";
  }
  const label = ASSIGN_LABELS[role];
  return label ? `<button type="button" class="dash-btn" id="assign-btn">${label}</button>` : "";
}

function bindShell() {
  const on = (id, type, handler) => document.getElementById(id)?.addEventListener(type, handler);

  on("sidebar-toggle", "click", () => {
    state.sidebarOpen = !state.sidebarOpen;
    renderApp();
  });
  on("logout-btn", "click", () => endSession());
  on("case-select", "change", changeCase);
  on("notif-btn", "click", toggleNotifications);
  on("mark-all-read", "click", (e) => {
    submitOnce(e.target, async () => {
      await api("/notifications/read", { method: "POST", body: {} });
      await refreshUnread();
      await loadNotifications();
      renderApp();
    });
  });
  on("assign-btn", "click", () => openAssign(ASSIGN_LABELS[state.user.role], renderApp));
  on("clear-history-btn", "click", () => openClearHistory(renderApp));
  on("status-range", "change", (e) => {
    state.statusRangeDays = Number(e.target.value);
    renderApp();
  });
  on("cal-prev", "click", () => {
    moveMonth(-1);
    renderApp();
  });
  on("cal-next", "click", () => {
    moveMonth(1);
    renderApp();
  });

  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      state.error = "";
      closeTaskPanels();
      state.expandedStacks.clear();
      renderApp();
    });
  });
  document.querySelectorAll("[data-notif-id]").forEach((item) => {
    item.addEventListener("click", () => openNotification(item.dataset));
  });
}

async function changeCase({ target }) {
  if (target.value === NEW_CASE) {
    target.value = state.selectedCaseId ?? "";
    openNewCase(renderApp);
    return;
  }
  setError("");
  try {
    await showCase(Number(target.value));
    renderApp();
  } catch (err) {
    setError(err.message);
  }
}

async function showCase(caseId) {
  state.selectedCaseId = caseId;
  closeTaskPanels();
  state.expandedStacks.clear();
  await loadTasks();
}

async function toggleNotifications() {
  state.showNotifPanel = !state.showNotifPanel;
  if (state.showNotifPanel) {
    try {
      await Promise.all([loadNotifications(), loadTasks()]);
      await refreshUnread();
    } catch (err) {
      setError(err.message);
    }
  }
  if (state.user) renderApp();
}

async function openNotification({ notifId, caseId }) {
  try {
    await api("/notifications/read", { method: "POST", body: { ids: [Number(notifId)] } });
    await showCase(Number(caseId));
    await refreshUnread();
    state.showNotifPanel = false;
    renderApp();
  } catch (err) {
    setError(err.message);
  }
}

/** Pressing anywhere but the bell or something to click in the panel closes the panel. */
document.addEventListener("pointerdown", (e) => {
  if (!state.showNotifPanel || e.target.closest("#notif-btn, #mark-all-read, [data-notif-id]")) return;
  state.showNotifPanel = false;
  document.getElementById("notif-panel")?.remove();
});
