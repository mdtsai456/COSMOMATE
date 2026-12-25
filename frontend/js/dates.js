/** Dates are compared as local "YYYY-MM-DD" keys. */

const pad = (n) => String(n).padStart(2, "0");

export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayKey() {
  return dateKey(new Date());
}

const fromKey = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** The `days` days that end with `end`, oldest first. */
export function daysEnding(end, days) {
  const last = fromKey(end);
  return Array.from({ length: days }, (_, i) =>
    dateKey(new Date(last.getFullYear(), last.getMonth(), last.getDate() - days + 1 + i))
  );
}

export function shortDay(key) {
  const [, m, d] = key.split("-").map(Number);
  return `${m}/${d}`;
}

/** A day by its name, as "12/26（六）". */
export const dayLabel = (key) => `${shortDay(key)}（${WEEKDAYS[fromKey(key).getDay()]}）`;

/** The server keeps deadlines as "2026-12-26 18:00". A task without one has null. */
export const deadlineKey = (deadline) => deadline?.slice(0, 10) ?? null;

const NEARBY = { "-1": "昨天", 0: "今天", 1: "明天" };

/**
 * How a deadline reads next to a task: "今天 18:00", "12/26（六）18:00".
 * `state` is "overdue" once it has passed, "today" for the rest of its day, and "" otherwise.
 */
export function dueLabel(deadline, now = new Date()) {
  const [day, time] = deadline.split(" ");
  const today = dateKey(now);
  const date = fromKey(day);
  const nearby = NEARBY[Math.round((date - fromKey(today)) / 86_400_000)];
  const year = date.getFullYear() === now.getFullYear() ? "" : `${date.getFullYear()}/`;
  const passed = deadline < `${today} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return {
    text: `${nearby ? `${nearby} ` : `${year}${dayLabel(day)}`}${time}`,
    state: passed ? "overdue" : day === today ? "today" : "",
  };
}

/** A deadline as a datetime-local input takes it. */
export const deadlineInputValue = (deadline) => deadline?.replace(" ", "T") ?? "";

/** The server stores timestamps as UTC without a zone, e.g. "2026-12-23 11:27:38". */
export function formatTime(utc) {
  return new Date(`${utc.replace(" ", "T")}Z`).toLocaleString("zh-TW", {
    dateStyle: "short",
    timeStyle: "short",
    hourCycle: "h23",
  });
}
