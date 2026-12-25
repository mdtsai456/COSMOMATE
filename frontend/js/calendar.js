import { dateKey, deadlineKey, todayKey, WEEKDAYS } from "./dates.js";
import { state } from "./state.js";

/** The month shown, as its first day. */
function shownMonth() {
  const now = new Date();
  return state.calendarMonth ?? new Date(now.getFullYear(), now.getMonth(), 1);
}

export function moveMonth(step) {
  const month = shownMonth();
  state.calendarMonth = new Date(month.getFullYear(), month.getMonth() + step, 1);
}

export function calendarCard() {
  const first = shownMonth();
  const [y, m] = [first.getFullYear(), first.getMonth()];
  const today = todayKey();
  const dueDays = (periodic) =>
    new Set(
      state.tasks
        .filter((t) => Boolean(t.is_periodic) === periodic)
        .map((t) => deadlineKey(t.deadline))
    );
  const regular = dueDays(false);
  const periodic = dueDays(true);

  const blanks = `<div class="cal-blank"></div>`.repeat(first.getDay());
  const days = Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => {
    const key = dateKey(new Date(y, m, i + 1));
    const classes = [
      "cal-day",
      regular.has(key) && "has-deadline",
      periodic.has(key) && "has-periodic",
      key === today && "today",
    ].filter(Boolean);
    // The dots are drawn by the classes; a screen reader is told what they stand for.
    const due = [regular.has(key) && "任務截止", periodic.has(key) && "週期任務"].filter(Boolean);
    const current = key === today ? ' aria-current="date"' : "";
    if (!due.length) return `<div class="${classes.join(" ")}"${current}>${i + 1}</div>`;
    return `<button type="button" class="${classes.join(" ")}"${current} data-day="${key}"
      aria-pressed="${key === state.calendarDay}">${i + 1}<span class="sr-only">：${due.join("、")}</span></button>`;
  });

  return `
    <article class="card calendar-card">
      <div class="cal-head">
        <h3 class="card-title">${y}年 ${m + 1}月</h3>
        <div class="cal-nav">
          <button type="button" class="icon-btn icon-btn--small" id="cal-prev" aria-label="上一月">‹</button>
          <button type="button" class="icon-btn icon-btn--small" id="cal-next" aria-label="下一月">›</button>
        </div>
      </div>
      <div class="cal-grid">
        ${WEEKDAYS.map((d) => `<div class="cal-dow">${d}</div>`).join("")}
        ${blanks}${days.join("")}
      </div>
      <p class="cal-legend">
        <span class="has-deadline">任務截止</span>
        <span class="has-periodic">週期任務</span>
      </p>
    </article>`;
}
