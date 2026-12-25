import assert from "node:assert/strict";
import test from "node:test";

import { buildReport } from "../frontend/js/report.js";

const today = "2026-12-20";
const mood = (entry_date, mood) => ({ entry_date, mood });
const task = (deadline, is_done) => ({ deadline, is_done });
const report = ({ moods = [], tasks = [], days = 7 }) => buildReport({ moods, tasks, days, today });

test("nothing recorded gives no numbers instead of zeros", () => {
  const r = report({});
  assert.equal(r.hasMoods, false);
  for (const name of ["avg7", "ewmaLast", "trend", "negRatio", "recovery", "volIndex", "taskRate"]) {
    assert.equal(r[name], null, name);
  }
});

test("the average covers the last seven days and compares with the seven before", () => {
  const r = report({
    days: 30,
    moods: [mood("2026-12-20", "happy"), mood("2026-12-14", "okay"), mood("2026-12-13", "sad")],
  });
  assert.equal(r.avg7, 1);
  assert.equal(r.avg7Delta, 2);
});

test("the trend follows the whole period, not its last day", () => {
  const improving = ["angry", "sad", "okay", "calm", "happy", "happy", "okay"];
  const r = report({ moods: improving.map((m, i) => mood(`2026-12-${14 + i}`, m)) });
  assert.ok(r.trend > 0);
});

test("one entry is not a trend and has no volatility", () => {
  const r = report({ moods: [mood(today, "sad")] });
  assert.equal(r.trend, null);
  assert.equal(r.volIndex, null);
  assert.equal(r.negRatio, 1);
});

test("recovery counts the negative entries followed by a better one", () => {
  const r = report({
    moods: [
      mood("2026-12-17", "sad"),
      mood("2026-12-18", "angry"),
      mood("2026-12-19", "calm"),
      mood("2026-12-20", "sad"),
    ],
  });
  assert.equal(r.recovery, 0.5);
  assert.equal(r.negRatio, 0.75);
  assert.equal(r.changes, 3);
});

test("a day reads the same whatever period is shown", () => {
  const moods = [mood("2026-11-25", "angry"), mood("2026-12-19", "calm"), mood(today, "happy")];
  assert.equal(report({ moods, days: 7 }).ewmaLast, report({ moods, days: 30 }).ewmaLast);
});

test("the shares of the moods add up to one", () => {
  const r = report({ moods: [mood(today, "happy"), mood("2026-12-19", "sad")] });
  const shares = Object.fromEntries(r.moodShares.map((m) => [m.id, m.share]));
  assert.deepEqual(shares, { happy: 0.5, calm: 0, okay: 0, sad: 0.5, angry: 0 });
});

test("completion counts the tasks due in the period", () => {
  const r = report({
    tasks: [task("2026-12-20", 1), task("2026-12-19", 0), task("2026-12-10", 1), task("2027-01-05", 0)],
  });
  assert.equal(r.taskRate, 0.5);
  assert.equal(r.taskDelta, -0.5);
  assert.equal(r.dailyTasks.at(-1).pct, 1);
  assert.equal(r.dailyTasks[0].pct, null);
});

test("completion is not known when no task is due in the period", () => {
  assert.equal(report({ tasks: [task(null, 1), task("2026-10-01 18:00", 1)] }).taskRate, null);
});
