import assert from "node:assert/strict";
import test from "node:test";

import { daysEnding } from "../frontend/js/dates.js";
import { buildReport, moodTrend } from "../frontend/js/report.js";

const today = "2026-12-20";
const mood = (entry_date, mood) => ({ entry_date, mood });
/** One mood a day, the last of them today. */
const moodsUntilToday = (...names) =>
  names.map((name, i) => mood(`2026-12-${String(21 - names.length + i).padStart(2, "0")}`, name));
const task = (deadline, is_done) => ({ deadline, is_done });
const report = ({ moods = [], tasks = [], days = 7 }) => buildReport({ moods, tasks, days, today });

test("nothing recorded gives no numbers instead of zeros", () => {
  const { rate, rateChange, trend, lowChange, notable } = report({});
  assert.deepEqual({ rate, rateChange, trend, lowChange, notable }, {
    rate: null, rateChange: null, trend: null, lowChange: null, notable: [],
  });
});

test("the moods of the period are compared with those of as many days before", () => {
  const week = (name) => Array(7).fill(name);
  assert.equal(moodTrend(moodsUntilToday(...week("calm"), ...week("sad")), 7, today), "down");
  assert.equal(moodTrend(moodsUntilToday(...week("sad"), ...week("calm")), 7, today), "up");
  assert.equal(moodTrend(moodsUntilToday(...week("calm"), ...week("calm")), 7, today), "same");
});

test("a few days are not a trend", () => {
  assert.equal(moodTrend([mood("2026-12-10", "happy"), mood(today, "angry")], 7, today), null);
});

test("low days are counted, and compared once there is enough to compare with", () => {
  assert.equal(report({ moods: moodsUntilToday("sad", "calm", "angry") }).low, 2);
  assert.equal(report({ moods: moodsUntilToday("sad", "calm", "angry") }).lowChange, null);
  const both = moodsUntilToday(...Array(7).fill("calm"), "sad", ...Array(6).fill("calm"));
  assert.equal(report({ moods: both }).lowChange, 1);
  // Someone who stopped writing is not doing better.
  assert.equal(report({ moods: both.map((m) => ({ ...m, entry_date: daysEnding(m.entry_date, 8)[0] })) }).lowChange, null);
});

test("a day reads the same whatever period is shown", () => {
  const moods = [mood("2026-11-25", "angry"), mood("2026-12-19", "calm"), mood(today, "happy")];
  const last = (days) => report({ moods, days }).series.at(-1).level;
  assert.equal(last(7), last(30));
});

test("completion counts the tasks due in the period, and not what is still to do today", () => {
  const r = report({
    tasks: [
      task("2026-12-20 18:00", 1),
      task("2026-12-20 21:00", 0),
      task("2026-12-19 18:00", 0),
      task("2026-12-10 18:00", 1),
      task("2027-01-05 18:00", 0),
      task(null, 1),
    ],
  });
  assert.equal(r.rate, 0.5);
  assert.equal(r.rateChange, -0.5);
});

test("days to ask about are low ones, and those on which nothing got done", () => {
  const r = report({
    moods: [mood("2026-12-18", "sad"), mood("2026-12-17", "happy")],
    tasks: [
      task("2026-12-19 18:00", 0),
      task("2026-12-19 19:00", 0),
      task("2026-12-16 18:00", 0), // A single one says little.
    ],
  });
  assert.deepEqual(r.notable.map((d) => d.key), ["2026-12-19", "2026-12-18"]);
});
