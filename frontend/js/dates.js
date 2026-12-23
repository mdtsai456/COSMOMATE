/** Dates are compared as local "YYYY-MM-DD" keys. */

const pad = (n) => String(n).padStart(2, "0");

export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayKey() {
  return dateKey(new Date());
}

/** The `days` days that end with `end`, oldest first. */
export function daysEnding(end, days) {
  const [y, m, d] = end.split("-").map(Number);
  return Array.from({ length: days }, (_, i) => dateKey(new Date(y, m - 1, d - days + 1 + i)));
}

export function shortDay(key) {
  const [, m, d] = key.split("-").map(Number);
  return `${m}/${d}`;
}

/** Deadlines are free text; null when no date can be read from one. */
export function deadlineKey(deadline) {
  const m = deadline?.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
}

/** The server stores timestamps as UTC without a zone, e.g. "2026-12-23 11:27:38". */
export function formatTime(utc) {
  return new Date(`${utc.replace(" ", "T")}Z`).toLocaleString("zh-TW", {
    dateStyle: "short",
    timeStyle: "short",
    hourCycle: "h23",
  });
}
