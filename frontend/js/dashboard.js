import { achievementsSection, levelImage } from "./achievements.js";
import { api, endSession, setError, submitOnce } from "./api.js";
import { calendarCard, moveMonth } from "./calendar.js";
import { loadNews, refreshUnread, selectCase } from "./data.js";
import { formatTime } from "./dates.js";
import { escapeHtml } from "./html.js";
import {
  closeDialogOfAnotherCase,
  openAssign,
  openClearHistory,
  openNewCase,
} from "./modals.js";
import { bindMoodCard, moodCard } from "./mood-card.js";
import { keepingInput, showPage } from "./page.js";
import { enterOverlay, isHere, recordPlace } from "./place.js";
import { moonPhase } from "./moon.js";
import { completion, studentLevel, TASKS_PER_LEVEL, tasksToNextLevel } from "./progress.js";
import {
  caseTitle,
  earnedCount,
  resetTaskList,
  ROLE_NAMES,
  selectedCase,
  state,
} from "./state.js";
import { statusSection } from "./status.js";
import { bindTaskBoards, revealTask, revealThread, taskBoards, timeOnPage } from "./task-board.js";

/** The pages of the dashboard. `count` is the number shown beside the name, if any. */
const VIEWS = {
  open: {
    label: "任務清單",
    icon: `<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>`,
    count: (stats) => stats.open,
  },
  history: {
    label: "歷史紀錄",
    icon: `<path d="M4 12a8 8 0 1 0 2.3-5.7"/><polyline points="4 5 4 9 8 9"/><path d="M12 8v5l3 2"/>`,
    count: (stats) => stats.total,
  },
  status: {
    label: "狀態追蹤",
    icon: `<path d="M3 12h4l2.5-6 5 12 2.5-6H21"/>`,
  },
  achievements: {
    label: "達成成就",
    icon: `<path d="M8 5h8v5a4 4 0 0 1-8 0V5Z"/><path d="M8 7H5a2 2 0 0 0 2 4"/><path d="M16 7h3a2 2 0 0 1-2 4"/><path d="M12 14v3"/><path d="M9 20h6"/>`,
    count: () => studentLevel(earnedCount()),
  },
};

const VIEWS_BY_ROLE = {
  Student: ["open", "achievements"],
  Parent: ["open", "history"],
  Expert: ["open", "history", "status"],
};

/** What someone with no case is told. Only an Expert can do something about it. */
const NO_CASE = {
  Student: { title: "還沒有任務", body: "專家為你建立 Case 之後，任務會出現在這裡。" },
  Parent: { title: "還沒有 Case", body: "專家為你和孩子建立 Case 之後，任務會出現在這裡。" },
  Expert: { title: "建立第一個 Case", body: "選好學生與家長，就能開始指派任務。" },
  Admin: {
    title: "管理者帳號",
    body: `管理者不屬於任何 Case，帳號管理請使用 <a href="/docs">API 文件</a>。`,
  },
};

const icon = (paths) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

/**
 * The asking for a case that the page waits for: the one made last, until it ends. Meanwhile
 * the page still shows the case before, and takes no press: its buttons would act on the case
 * that is selected already. One made before it keeps nobody waiting, however long it takes.
 */
let awaited = null;

/**
 * Whether the page still lacks the case it waits for. That case's tasks may come another way
 * than by its asking, with the news, and the page that shows them has nothing left to wait for.
 */
function lacksAwaited() {
  const caseId = awaited?.caseId;
  return Boolean(awaited) && (state.selectedCaseId !== caseId || state.tasksCaseId !== caseId);
}

/** How long a case may take before the page shows that it waits for one. */
const SLOW_MS = 150;
let slow = false;
let slowTimer;

/** The case stops being awaited: it came, it failed to come, or the user left. */
function waitNoMore() {
  awaited = null;
  clearTimeout(slowTimer);
  slow = false;
}

/** Whoever signs in next asked for nothing yet. */
window.addEventListener("session-end", waitNoMore);

/** Marks the page that is on screen as waiting for a case, or as waiting no more. */
function markWaiting() {
  const body = document.querySelector(".dash-body");
  const waits = lacksAwaited();
  body?.toggleAttribute("inert", waits);
  body?.classList.toggle("is-slow", waits && slow);
}

/** When the page was drawn, as far as it shows. */
let drawnAt;

/** Whether a deadline or midnight has passed since the page was drawn. */
export const isOutdated = () => drawnAt !== timeOnPage();

export function renderApp() {
  // A request can end after the login did. The login page is on screen then, and stays.
  if (!state.user) return;
  drawnAt = timeOnPage();
  closeDialogOfAnotherCase();
  recordPlace(overlaid());
  // Open notifications stay open, with what they list, when an answer draws the page again.
  const listed = document.querySelector("#notif-panel:not([hidden]) .notif-list")?.innerHTML;
  const stats = completion(state.tasks);
  const hasCase = Boolean(selectedCase());
  keepingInput(() => {
    showPage("app", `
      <div class="dash${state.appEntered ? "" : " fade-in"}" data-role="${state.user.role}">
        ${topBar(hasCase ? navigation(stats) : "")}
        <main class="dash-body">${hasCase ? currentView(stats) : noCase()}</main>
      </div>
      <div class="notif-panel" id="notif-panel" tabindex="-1"${listed ? "" : " hidden"}>
        <div class="notif-head">
          <h2>通知</h2>
          <button type="button" class="btn btn--quiet btn--small" id="mark-all-read" hidden>全部已讀</button>
        </div>
        <ul class="notif-list">${listed ?? `<li class="empty">載入中…</li>`}</ul>
      </div>
    `);
    markWaiting();
  });
  state.appEntered = true;
  bindShell();
  if (listed) {
    document.getElementById("notif-btn").setAttribute("aria-expanded", true);
    fillNotifications();
  }
  if (document.getElementById("task-boards")) bindTaskBoards(renderApp);
  bindMoodCard();
}

/**
 * Whether the user is in the middle of something that rendering the page again would discard.
 * A page that waits for another case takes no press, so nothing on it is being filled in.
 */
export function isBusy() {
  // The box for a new comment is there as long as a thread is open. Only typing in it counts,
  // and what was typed and left is kept when the page is drawn again.
  const filling = `.dash-body:not([inert]) form:not([data-form="comment"]), textarea:focus`;
  return Boolean(
    document.querySelector(`${filling}, dialog[open], #notif-panel:not([hidden])`)
  );
}

function currentView(stats) {
  switch (state.view) {
    case "achievements":
      return achievementsSection(studentLevel(earnedCount()));
    case "status":
      return statusSection();
    case "history":
      return taskSection(stats);
    default: {
      // In the order they are read: a student notes the day's mood first, the others see to the tasks.
      const parts = [taskSection(stats), calendarCard(), moodCard()];
      if (state.user.role === "Student") parts.unshift(parts.pop());
      return `${hero(stats)}<div class="overview">${parts.join("")}</div>`;
    }
  }
}

function noCase() {
  const { role } = state.user;
  const { title, body } = NO_CASE[role];
  return `
    <section class="no-case">
      <h2>${title}</h2>
      <p>${body}</p>
      ${role === "Expert" ? `<button type="button" class="btn" data-new-case>新增 Case</button>` : ""}
    </section>`;
}

function navigation(stats) {
  const buttons = VIEWS_BY_ROLE[state.user.role].map((id) => {
    const view = VIEWS[id];
    const count = view.count?.(stats);
    return `
      <button type="button" class="nav-btn" data-view="${id}"${
        state.view === id ? ' aria-current="page"' : ""
      }>
        ${icon(view.icon)}
        <span class="nav-label">${view.label}</span>
        ${count ? `<span class="nav-count">${count}</span>` : ""}
      </button>`;
  });
  return `<nav class="dash-nav" aria-label="檢視">${buttons.join("")}</nav>`;
}

function topBar(navigation) {
  return `
    <header class="dash-top">
      <svg class="logo" role="img" aria-label="COSMOMATE"><use href="#logo" /></svg>
      ${navigation}
      ${casePicker()}
      <div class="dash-user">
        <span class="dash-user-name">${escapeHtml(state.user.display_name)}</span>
        <span class="role-pill">${ROLE_NAMES[state.user.role]}</span>
        <button type="button" class="icon-btn" id="notif-btn" aria-expanded="false"
          aria-controls="notif-panel" aria-label="${bellLabel()}">
          ${icon(`<path d="M6 9a6 6 0 1 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9"/><path d="M10 20a2 2 0 0 0 4 0"/>`)}
          ${unreadBadge()}
        </button>
        <button type="button" class="icon-btn" id="logout-btn" aria-label="登出" title="登出">
          ${icon(`<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>`)}
        </button>
      </div>
    </header>`;
}

function casePicker() {
  const { role } = state.user;
  const isStudent = role === "Student";
  // A student usually has one case, and then there is nothing to choose.
  if (state.cases.length < (isStudent ? 2 : 1)) return "";

  const options = state.cases.map(
    (c) => `
      <option value="${c.case_id}"${c.case_id === state.selectedCaseId ? " selected" : ""}>
        ${escapeHtml(caseTitle(c))}（${escapeHtml(isStudent ? c.parent_name : c.student_name)}）
      </option>`
  );
  return `
    <div class="case-picker">
      <select class="select" id="case-select" aria-label="選擇 Case">${options.join("")}</select>
      ${
        role === "Expert"
          ? `<button type="button" class="icon-btn" data-new-case aria-label="新增 Case" title="新增 Case">
              ${icon(`<path d="M12 5v14M5 12h14"/>`)}
            </button>`
          : ""
      }
    </div>`;
}

const bellLabel = () => (state.unreadCount ? `通知，${state.unreadCount} 則未讀` : "通知");

function unreadBadge() {
  if (!state.unreadCount) return "";
  return `<span class="badge">${state.unreadCount > 99 ? "99+" : state.unreadCount}</span>`;
}

/** Updates the bell alone, for when the rest of the page must stay as it is. */
export function paintUnreadBadge() {
  const bell = document.getElementById("notif-btn");
  if (!bell) return;
  bell.querySelector(".badge")?.remove();
  bell.insertAdjacentHTML("beforeend", unreadBadge());
  bell.setAttribute("aria-label", bellLabel());
}

const NEWS = { task_assigned: "新任務指派", task_completed: "任務已完成", task_commented: "新留言" };

function notificationItem(n) {
  return `
    <li>
      <button type="button" class="notif-item${n.is_read ? "" : " unread"}"
        data-notif-id="${n.notification_id}" data-case-id="${n.case_id}" data-task="${n.task_id}"
        data-type="${n.type}">
        <span>${NEWS[n.type]}：${escapeHtml(n.task_title)}${
          n.task_count > 1 ? `（共 ${n.task_count} 個）` : ""
        }</span>
        <small>${escapeHtml(n.actor_name)}（${ROLE_NAMES[n.actor_role]}）${formatTime(n.created_at)}</small>
      </button>
    </li>`;
}

/** Lists the notifications in the panel that is on the page when they arrive, if one is. */
async function fillNotifications() {
  const { user } = state;
  try {
    const items = await api("/notifications");
    const panel = document.getElementById("notif-panel");
    if (!panel) return;
    keepingInput(() => {
      panel.querySelector(".notif-list").innerHTML =
        items.map(notificationItem).join("") || `<li class="empty">目前沒有通知</li>`;
    });
    panel.querySelector("#mark-all-read").hidden = items.every((n) => n.is_read);
  } catch (err) {
    // Signed out meanwhile, there is nobody to tell.
    if (state.user === user) setError(err.message);
  }
}

/** The student's level, on their own page. */
function levelLine(done) {
  const level = studentLevel(done);
  const left = tasksToNextLevel(done);
  const earned = left == null ? TASKS_PER_LEVEL : TASKS_PER_LEVEL - left;
  const steps = Array.from(
    { length: TASKS_PER_LEVEL },
    (_, i) => `<span${i < earned ? ' class="is-earned"' : ""}></span>`
  );
  return `
    <section class="level" aria-label="目前等級">
      <span class="portrait"><img src="${levelImage(level)}" alt="" width="72" height="72" /></span>
      <div>
        <h2>Level ${level}</h2>
        <p>${left == null ? "已經升到最高等級" : `再完成 ${left} 個任務就升上 Level ${level + 1}`}</p>
        <div class="level-steps" aria-hidden="true">${steps.join("")}</div>
      </div>
    </section>`;
}

/** What is left to do, in words a person would say. */
function headline({ total, open, later }) {
  const isStudent = state.user.role === "Student";
  if (!total) return isStudent ? "目前沒有任務" : "還沒有任務";
  if (open) {
    const who = isStudent ? "" : escapeHtml(selectedCase().student_name);
    return `${who}<span>還有 ${open} 個任務${isStudent ? "等你" : "待"}完成</span>`;
  }
  return later ? "到今天為止的任務都完成了" : "任務全部完成了";
}

/** The night above the day's work: the moon is as full as the tasks are done. */
function hero(stats) {
  const { total, due, done, pct } = stats;
  const none = total ? "還沒有到期的任務" : "還沒有任務";
  return `
    <section class="hero" aria-label="總覽">
      <div class="sky" aria-hidden="true"></div>
      <div class="hero-words">
        <h1>${headline(stats)}</h1>
        <p>${due ? `到今天為止 ${due} 個任務，完成了 ${done} 個` : none}</p>
        ${state.user.role === "Student" ? levelLine(earnedCount()) : ""}
      </div>
      <div class="hero-moon" role="progressbar" aria-label="任務完成度"
        aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
        <p>${pct}<small>%</small><span>任務完成度</span></p>
        ${moonPhase(pct / 100)}
      </div>
    </section>`;
}

/** For those who follow a case. A student reads it as the headline of the page. */
function taskSummary({ total, done, open, later }) {
  const name = escapeHtml(caseTitle(selectedCase()));
  return state.view === "history"
    ? `${name}：共 ${total} 筆，依指派人分組`
    : `${name}：${open} 個待完成，${done} 個已完成${later ? `，${later} 個之後才到期` : ""}`;
}

function taskSection(stats) {
  return `
    <section class="task-section">
      <header class="section-head">
        <div>
          <h2 id="tasks-title" tabindex="-1">${VIEWS[state.view].label}</h2>
          ${state.user.role === "Student" ? "" : `<p>${taskSummary(stats)}</p>`}
        </div>
        <div class="section-actions">${taskSectionButtons()}</div>
      </header>
      <div id="task-boards" data-drawn-for="${state.view}">${taskBoards()}</div>
    </section>`;
}

function taskSectionButtons() {
  const { role } = state.user;
  if (state.view === "history") {
    return role === "Expert" && state.tasks.length
      ? `<button type="button" class="btn btn--quiet is-danger" id="clear-history-btn">清空紀錄</button>`
      : "";
  }
  const allDays = `<button type="button" class="btn btn--quiet" id="all-days-btn">看全部任務</button>`;
  const assign = `<button type="button" class="btn" id="assign-btn">指派任務</button>`;
  return (state.calendarDay ? allDays : "") + (role === "Student" ? "" : assign);
}

function bindShell() {
  const on = (id, type, handler) => document.getElementById(id)?.addEventListener(type, handler);
  const rerender = (change) => () => {
    change();
    renderApp();
  };

  on("logout-btn", "click", () => endSession());
  on("case-select", "change", (e) => showCase(Number(e.target.value)));
  document.querySelectorAll("[data-new-case]").forEach((button) => {
    button.addEventListener("click", () => openNewCase(renderApp));
  });
  on("assign-btn", "click", () =>
    openAssign((task) => {
      // The new task may be due on another day than the one that is shown.
      state.calendarDay = null;
      renderApp();
      revealTask(task.task_id);
    })
  );
  on("clear-history-btn", "click", () =>
    openClearHistory(() => {
      renderApp();
      // The button went with the tasks, so the keyboard goes to the heading it stood beside.
      document.getElementById("tasks-title")?.focus();
    })
  );
  on("cal-prev", "click", rerender(() => moveMonth(-1)));
  on("cal-next", "click", rerender(() => moveMonth(1)));
  document.querySelectorAll(".cal-day[data-day]").forEach((button) => {
    button.addEventListener("click", () => showDay(button.dataset.day));
  });
  on("all-days-btn", "click", () => {
    showDay(null);
    // The button went with the choice, so the keyboard goes to the heading it stood beside.
    document.getElementById("tasks-title")?.focus();
  });
  on("status-range", "change", (e) => {
    state.statusRangeDays = Number(e.target.value);
    renderApp();
  });

  const panel = document.getElementById("notif-panel");
  on("notif-btn", "click", () => {
    showNotifications(panel.hidden);
    if (!panel.hidden) fillNotifications();
  });
  panel.addEventListener("click", (e) => {
    const item = e.target.closest("[data-notif-id]");
    if (item) openNotification(item.dataset);
  });
  on("mark-all-read", "click", (e) => {
    submitOnce(e.target, async () => {
      await api("/notifications/read", { method: "POST", body: {} });
      await Promise.all([refreshUnread(), fillNotifications()]);
      paintUnreadBadge();
    });
  });

  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      setError("");
      resetTaskList();
      renderApp();
      scrollTo(0, 0);
    });
  });
}

/** Shows the tasks due on a day of the calendar. The day that is shown already is let go. */
function showDay(day) {
  const chosen = day === state.calendarDay ? null : day;
  resetTaskList();
  state.calendarDay = chosen;
  renderApp();
  if (chosen) document.getElementById("tasks-title").scrollIntoView({ block: "start" });
}

/** Opens or closes the notification panel. The keyboard goes in with it, and back to the bell. */
function showNotifications(open) {
  const panel = document.getElementById("notif-panel");
  const bell = document.getElementById("notif-btn");
  if (!panel || panel.hidden === !open) return;
  const wasInside = panel.contains(document.activeElement);
  panel.hidden = !open;
  bell.setAttribute("aria-expanded", open);
  if (open) {
    panel.focus();
    enterOverlay();
  } else if (wasInside) {
    bell.focus();
  }
}

/** Pressing anywhere outside the panel closes it, with the keyboard too, and so does Escape. */
for (const press of ["pointerdown", "click"]) {
  document.addEventListener(press, (e) => {
    if (!e.target.closest("#notif-panel, #notif-btn")) showNotifications(false);
  });
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") showNotifications(false);
});

/** Whether something is open over the page: a dialog or the notifications. */
const overlaid = () => Boolean(document.querySelector("dialog[open], #notif-panel:not([hidden])"));

/** Closes what is open over the page. Tells whether anything was. */
function closeOverlays() {
  const wasOpen = overlaid();
  document.querySelector("dialog[open]")?.close();
  showNotifications(false);
  return wasOpen;
}

/** Whether a place the browser remembers is one this user can be at. */
export function canShow({ view, caseId }) {
  return (
    Boolean(VIEWS_BY_ROLE[state.user.role]?.includes(view)) &&
    state.cases.some((c) => c.case_id === caseId)
  );
}

/**
 * Back closes what is open over the page, and the page stays.
 * Otherwise Back and Forward return to a place the user was at.
 */
window.addEventListener("popstate", ({ state: place }) => {
  if (closeOverlays() || !state.user || !place || place.overlay || !canShow(place)) return;
  if (isHere(place)) {
    // Back from the step an overlay left behind changes nothing, so it goes on to the place before.
    history.back();
    return;
  }
  setError("");
  if (place.caseId === state.selectedCaseId) {
    state.view = place.view;
    resetTaskList();
    renderApp();
  } else {
    showCase(place.caseId, { view: place.view });
  }
});

/**
 * Shows another case, in `view` if one is given, after `markRead` if there is something to mark.
 * Until the case has come the page stays as it is, case and view, and a failure leaves it so,
 * with the reason on it. An asking that is awaited no more ends without a word, whatever became
 * of it: the user asked for another case since, or left.
 */
async function showCase(caseId, { view = state.view, markRead } = {}) {
  const viewNow = state.view;
  setError("");
  // A page that waits already has been waiting since the case before this one was asked for.
  if (!lacksAwaited()) {
    waitNoMore();
    slowTimer = setTimeout(() => {
      slow = true;
      markWaiting();
    }, SLOW_MS);
  }
  const asking = { caseId };
  awaited = asking;
  // A case that is on the page already is asked for again. Only another one can come by itself.
  const lacked = lacksAwaited();
  markWaiting();
  try {
    await markRead?.();
    // A case created since the page was loaded is not among the cases yet.
    const known = state.cases.some((c) => c.case_id === caseId);
    if (awaited === asking && !known) await loadNews();
    if (awaited !== asking) return;
    resetTaskList();
    await Promise.all([selectCase(caseId), refreshUnread()]);
    if (awaited !== asking) return;
    // The case came, and its view with it, unless the user chose another view meanwhile.
    if (state.view === viewNow) state.view = view;
  } catch (err) {
    if (awaited !== asking) return;
    // Its tasks may have come all the same, with the news. Then the case is here.
    if (!lacked || lacksAwaited()) setError(err.message);
  } finally {
    if (awaited === asking) waitNoMore();
  }
  renderApp();
}

/** Opening a notification marks it read and shows the task it is about, or its comments. */
async function openNotification({ notifId, caseId, task, type }) {
  showNotifications(false);
  const read = { method: "POST", body: { ids: [Number(notifId)] } };
  await showCase(Number(caseId), { view: "open", markRead: () => api("/notifications/read", read) });
  // The user may have gone on to another case, while the tasks here are still those of this one.
  if (state.selectedCaseId !== Number(caseId)) return;
  if (type === "task_commented") revealThread(Number(task), renderApp);
  else revealTask(Number(task));
}
