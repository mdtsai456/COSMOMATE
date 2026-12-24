import assert from "node:assert/strict";
import test from "node:test";

import {
  daysEnding,
  deadlineInputValue,
  deadlineKey,
  deadlineOrder,
  dueLabel,
  formatTime,
  shortDay,
} from "../frontend/js/dates.js";

test("a deadline is read from the ways people write dates", () => {
  assert.equal(deadlineKey("2026-08-20 18:00:00"), "2026-08-20");
  assert.equal(deadlineKey("2026-02-30"), null);
  assert.equal(deadlineKey("2026/8/5"), "2026-08-05");
  assert.equal(deadlineKey("2026.8.5 前"), "2026-08-05");
});

test("a deadline without a date has no day", () => {
  assert.equal(deadlineKey("下週三"), null);
  assert.equal(deadlineKey(null), null);
});

test("the days before a date cross months and leap days", () => {
  assert.deepEqual(daysEnding("2028-03-01", 3), ["2028-02-28", "2028-02-29", "2028-03-01"]);
  assert.deepEqual(daysEnding("2027-01-01", 2), ["2026-12-31", "2027-01-01"]);
});

test("a day is shown without leading zeros", () => {
  assert.equal(shortDay("2026-08-05"), "8/5");
});

test("server times are read as UTC", () => {
  const local = new Date(Date.UTC(2026, 11, 23, 11, 27, 38));
  const time = `${String(local.getHours()).padStart(2, "0")}:27`;
  assert.ok(formatTime("2026-12-23 11:27:38").includes(time));
});

test("a deadline reads as a person would say it", () => {
  const noon = new Date(2026, 11, 24, 12, 0);
  assert.deepEqual(dueLabel("2026-12-24 18:00:00", noon), { text: "今天 18:00", state: "today" });
  assert.deepEqual(dueLabel("2026-12-25T09:30", noon), { text: "明天 09:30", state: "" });
  assert.deepEqual(dueLabel("2026-12-23", noon), { text: "昨天", state: "overdue" });
  assert.deepEqual(dueLabel("2026/12/5 8:05", noon), { text: "12/5（六）08:05", state: "overdue" });
  assert.deepEqual(dueLabel("2027-01-02 18:00", noon), { text: "2027/1/2（六）18:00", state: "" });
});

test("a deadline is overdue from the minute after its time, and a day without a time lasts all day", () => {
  const noon = new Date(2026, 11, 24, 12, 0);
  assert.equal(dueLabel("2026-12-24 09:00", noon).state, "overdue");
  assert.equal(dueLabel("2026-12-24 12:00", noon).state, "today");
  assert.equal(dueLabel("2026-12-24", new Date(2026, 11, 24, 23, 59)).state, "today");
});

test("a deadline no day can be read from is shown as written", () => {
  const now = new Date(2026, 11, 24, 12, 0);
  assert.deepEqual(dueLabel("下週三", now), { text: "下週三", state: "" });
  assert.deepEqual(dueLabel("2026/11/31 18:00", now), { text: "2026/11/31 18:00", state: "" });
});

test("tasks are ordered by day and time, and those without a day come last", () => {
  const deadlines = [null, "2026-12-25", "下週三", "2026-12-24 18:00", "2026-12-24 09:00", "2026-12-24"];
  const sorted = [...deadlines].sort((a, b) => deadlineOrder(a).localeCompare(deadlineOrder(b)));
  assert.deepEqual(sorted.slice(0, 4), ["2026-12-24 09:00", "2026-12-24 18:00", "2026-12-24", "2026-12-25"]);
});

test("a deadline fills a date-and-time field, at 18:00 when it has no time", () => {
  assert.equal(deadlineInputValue("2026-12-24 09:05:00"), "2026-12-24T09:05");
  assert.equal(deadlineInputValue("2026/8/5"), "2026-08-05T18:00");
  assert.equal(deadlineInputValue("下週三"), "");
  // A field given a day that does not exist would read as emptied, and saving would erase the deadline.
  assert.equal(deadlineInputValue("2026/11/31 18:00"), "");
  assert.equal(deadlineInputValue("2026-12-24 24:00"), "2026-12-24T18:00");
});
