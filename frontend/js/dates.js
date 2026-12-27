/**
 * Dates are compared as "YYYY-MM-DD" keys. The people using the app live in Taiwan and the server
 * keeps deadlines in Taiwan's time, so that is what "now" means, wherever the device thinks it is.
 */

const pad = (n) => String(n).padStart(2, "0");

export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const TAIWAN_AHEAD_MS = 8 * 3_600_000;

/** What a clock in Taiwan shows, as the server writes a deadline: "2026-12-26 18:00". */
const taiwanClock = (now) =>
  new Date(now.getTime() + TAIWAN_AHEAD_MS).toISOString().slice(0, 16).replace("T", " ");

export const todayKey = (now = new Date()) => taiwanClock(now).slice(0, 10);

/** The server stores timestamps as UTC without a zone, e.g. "2026-12-23 11:27:38". */
const fromUtc = (utc) => new Date(`${utc.replace(" ", "T")}Z`);

/** The day it was in Taiwan at a timestamp, and the time of that day. */
export const taiwanDay = (utc) => taiwanClock(fromUtc(utc)).slice(0, 10);
export const taiwanTime = (utc) => taiwanClock(fromUtc(utc)).slice(11);

/** The start of a day, for counting days and naming them. */
export const fromKey = (key) => {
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

/** A day by its name, as "12/26（六）", with its year unless that is this one. */
export function dayLabel(key, today = todayKey()) {
  const year = key.slice(0, 4);
  return `${year === today.slice(0, 4) ? "" : `${year}/`}${shortDay(key)}（${WEEKDAYS[fromKey(key).getDay()]}）`;
}

/** The server keeps deadlines as "2026-12-26 18:00". A task without one has null. */
export const deadlineKey = (deadline) => deadline?.slice(0, 10) ?? null;

/** Whether that time is over, given as the server or a datetime-local input writes it. */
export const hasPassed = (deadline, now = new Date()) => deadline.replace("T", " ") < taiwanClock(now);

const NEARBY = { "-1": "昨天", 0: "今天", 1: "明天" };

/**
 * How a deadline reads next to a task: "今天 18:00", "12/26（六）18:00".
 * `state` is "overdue" once it has passed, "today" for the rest of its day, and "" otherwise.
 */
export function dueLabel(deadline, now = new Date()) {
  const [day, time] = deadline.split(" ");
  const today = todayKey(now);
  const nearby = NEARBY[Math.round((fromKey(day) - fromKey(today)) / 86_400_000)];
  return {
    text: `${nearby ? `${nearby} ` : dayLabel(day, today)}${time}`,
    state: hasPassed(deadline, now) ? "overdue" : day === today ? "today" : "",
  };
}

/** A deadline as a datetime-local input takes it. */
export const deadlineInputValue = (deadline) => deadline?.replace(" ", "T") ?? "";

/** A timestamp in few words: "今天 19:27", "12/23（三）19:27". */
export const formatTime = (utc, now) => dueLabel(taiwanClock(fromUtc(utc)), now).text;

/** The days of a plan: each of the weekdays, 1 for Monday, in the weeks that begin with `start`. */
export function planDays(start, weekdays, weeks) {
  const first = fromKey(start);
  return Array.from({ length: weeks * 7 }, (_, i) =>
    dateKey(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i))
  ).filter((key) => weekdays.includes(fromKey(key).getDay() || 7));
}
