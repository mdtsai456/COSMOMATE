import assert from "node:assert/strict";
import test from "node:test";

import {
  dayLabel,
  daysEnding,
  deadlineInputValue,
  deadlineKey,
  dueLabel,
  formatTime,
  hasPassed,
  planDays,
  shortDay,
  todayKey,
} from "../frontend/js/dates.js";

test("a deadline is due on its day, and a task without one on none", () => {
  assert.equal(deadlineKey("2026-08-20 18:00"), "2026-08-20");
  assert.equal(deadlineKey(null), null);
});

test("the days before a date cross months and leap days", () => {
  assert.deepEqual(daysEnding("2028-03-01", 3), ["2028-02-28", "2028-02-29", "2028-03-01"]);
  assert.deepEqual(daysEnding("2027-01-01", 2), ["2026-12-31", "2027-01-01"]);
});

test("a day is shown without leading zeros", () => {
  assert.equal(shortDay("2026-08-05"), "8/5");
});

test("a day of another year says which", () => {
  assert.equal(dayLabel("2026-12-27", "2026-12-27"), "12/27（日）");
  assert.equal(dayLabel("2025-12-27", "2026-12-27"), "2025/12/27（六）");
});

test("server times are read as UTC and told in Taiwan's time", () => {
  assert.ok(formatTime("2026-12-23 11:27:38").includes("19:27"));
});

test("a deadline reads as a person would say it", () => {
  const noon = new Date("2026-12-24T12:00+08:00");
  assert.deepEqual(dueLabel("2026-12-24 18:00", noon), { text: "今天 18:00", state: "today" });
  assert.deepEqual(dueLabel("2026-12-25 09:30", noon), { text: "明天 09:30", state: "" });
  assert.deepEqual(dueLabel("2026-12-23 18:00", noon), { text: "昨天 18:00", state: "overdue" });
  assert.deepEqual(dueLabel("2026-12-05 08:05", noon), { text: "12/5（六）08:05", state: "overdue" });
  assert.deepEqual(dueLabel("2027-01-02 18:00", noon), { text: "2027/1/2（六）18:00", state: "" });
});

test("a deadline is overdue from the minute after its time", () => {
  const noon = new Date("2026-12-24T12:00+08:00");
  assert.equal(dueLabel("2026-12-24 11:59", noon).state, "overdue");
  assert.equal(dueLabel("2026-12-24 12:00", noon).state, "today");
});

test("a deadline fills a date-and-time field", () => {
  assert.equal(deadlineInputValue("2026-12-24 09:05"), "2026-12-24T09:05");
  assert.equal(deadlineInputValue(null), "");
});

test("it is the day and the hour it is in Taiwan, wherever the device is", () => {
  const { TZ } = process.env;
  const late = new Date("2026-12-24T23:30+08:00");
  for (const zone of ["Asia/Taipei", "Asia/Tokyo", "America/Los_Angeles", "UTC"]) {
    process.env.TZ = zone;
    assert.equal(todayKey(late), "2026-12-24", zone);
    assert.deepEqual(dueLabel("2026-12-24 23:45", late), { text: "今天 23:45", state: "today" }, zone);
  }
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

test("a plan falls on its weekdays, from its first day on", () => {
  // The 24th is a Thursday. Mondays and Thursdays of two weeks:
  assert.deepEqual(planDays("2026-12-24", [1, 4], 2), [
    "2026-12-24", "2026-12-28", "2026-12-31", "2027-01-04",
  ]);
  assert.deepEqual(planDays("2026-12-24", [], 2), []);
});

test("a time has passed from the minute after it, as either of the two ways writes it", () => {
  const now = new Date("2026-12-24T12:00:30+08:00");
  assert.equal(hasPassed("2026-12-24 11:59", now), true);
  assert.equal(hasPassed("2026-12-24T11:59", now), true);
  assert.equal(hasPassed("2026-12-24T12:00", now), false);
});
