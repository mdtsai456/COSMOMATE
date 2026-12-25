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

/**
 * Deadlines are free text. Reads the day, and the time when there is one; null without a day.
 * A day or a time that does not exist, like 2/30 or 24:00, is not read.
 */
export function parseDeadline(deadline) {
  const m = deadline?.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const day = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  if (dateKey(fromKey(day)) !== day) return null;
  return { day, time: m[4] < 24 && m[5] < 60 ? `${pad(m[4])}:${m[5]}` : null };
}

export function deadlineKey(deadline) {
  return parseDeadline(deadline)?.day ?? null;
}

/** Orders deadlines soonest first, and those without a day last. */
export function deadlineOrder(deadline) {
  const due = parseDeadline(deadline);
  return due ? `${due.day} ${due.time ?? "24:00"}` : "9999";
}

const NEARBY = { "-1": "昨天", 0: "今天", 1: "明天" };

/**
 * How a deadline reads next to a task: "今天 18:00", "12/26（六）18:00".
 * `state` is "overdue" once it has passed, "today" for the rest of its day, and "" otherwise.
 * A deadline without a time lasts the whole day.
 * Text no day can be read from is shown as it was written.
 */
export function dueLabel(deadline, now = new Date()) {
  const due = parseDeadline(deadline);
  if (!due) return { text: deadline ?? "", state: "" };

  const date = fromKey(due.day);
  const daysAway = Math.round((date - fromKey(dateKey(now))) / 86_400_000);
  const year = date.getFullYear() === now.getFullYear() ? "" : `${date.getFullYear()}/`;
  const day = NEARBY[daysAway]
    ? `${NEARBY[daysAway]} `
    : `${year}${dayLabel(due.day)}`;
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const passed = daysAway < 0 || (daysAway === 0 && due.time !== null && due.time < clock);
  return {
    text: `${day}${due.time ?? ""}`.trim(),
    state: passed ? "overdue" : daysAway === 0 ? "today" : "",
  };
}

/** A deadline as a datetime-local input takes it. One without a time is due at 18:00. */
export function deadlineInputValue(deadline) {
  const due = parseDeadline(deadline);
  return due ? `${due.day}T${due.time ?? "18:00"}` : "";
}

/** The server stores timestamps as UTC without a zone, e.g. "2026-12-23 11:27:38". */
export function formatTime(utc) {
  return new Date(`${utc.replace(" ", "T")}Z`).toLocaleString("zh-TW", {
    dateStyle: "short",
    timeStyle: "short",
    hourCycle: "h23",
  });
}
