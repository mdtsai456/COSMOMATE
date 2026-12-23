import assert from "node:assert/strict";
import test from "node:test";

import { daysEnding, deadlineKey, formatTime, shortDay } from "../frontend/js/dates.js";

test("a deadline is read from the ways people write dates", () => {
  assert.equal(deadlineKey("2026-08-20 18:00:00"), "2026-08-20");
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
