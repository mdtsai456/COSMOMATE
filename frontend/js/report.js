/** The numbers behind the status report. Everything is null when there is nothing to measure. */

import { daysEnding, deadlineKey } from "./dates.js";
import { MOODS } from "./moods.js";
import { isDone } from "./progress.js";

const MOOD_SCORES = Object.fromEntries(MOODS.map((m) => [m.id, m.score]));

function average(nums) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

/** Sample standard deviation. */
function deviation(nums) {
  const mean = average(nums);
  return Math.sqrt(nums.reduce((sum, n) => sum + (n - mean) ** 2, 0) / (nums.length - 1));
}

function difference(now, before) {
  return now == null || before == null ? null : now - before;
}

/** Share of tasks done, among those due on the given days or among all tasks. */
function completionRate(tasks, days) {
  const due = days ? tasks.filter((t) => days.includes(deadlineKey(t.deadline))) : tasks;
  return due.length ? due.filter(isDone).length / due.length : null;
}

function negativeRatio(scores) {
  return scores.length ? scores.filter((n) => n < 0).length / scores.length : null;
}

/** How often a negative entry is followed by a non-negative one. */
function recoveryRate(scores) {
  const next = scores.slice(1).filter((_, i) => scores[i] < 0);
  return next.length ? next.filter((n) => n >= 0).length / next.length : null;
}

/** Change across the window along the least-squares line, so no single day decides the trend. */
function fittedChange(points, span) {
  if (points.length < 2) return null;
  const mx = average(points.map((p) => p.x));
  const my = average(points.map((p) => p.y));
  const cov = points.reduce((sum, p) => sum + (p.x - mx) * (p.y - my), 0);
  const varX = points.reduce((sum, p) => sum + (p.x - mx) ** 2, 0);
  return (cov / varX) * span;
}

/** Smoothed score per day over all history, so a day reads the same in every range. */
function ewmaByDay(moods) {
  const alpha = 0.45;
  const byDay = new Map();
  let ewma = null;
  [...moods]
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date))
    .forEach((m) => {
      const score = MOOD_SCORES[m.mood];
      ewma = ewma == null ? score : alpha * score + (1 - alpha) * ewma;
      byDay.set(m.entry_date, ewma);
    });
  return byDay;
}

export function buildReport({ tasks, moods, days, today }) {
  const keys = daysEnding(today, days);
  const prevKeys = daysEnding(today, days * 2).slice(0, days);
  const scoreByDay = new Map(moods.map((m) => [m.entry_date, MOOD_SCORES[m.mood]]));
  const scoresOn = (dayKeys) => dayKeys.map((k) => scoreByDay.get(k)).filter((n) => n != null);

  const ewmaMap = ewmaByDay(moods);
  const series = keys.map((key) => ({ key, ewma: ewmaMap.get(key) ?? null }));
  const scores = scoresOn(keys);
  const prevScores = scoresOn(prevKeys);
  const points = keys
    .map((key, x) => ({ x, y: scoreByDay.get(key) }))
    .filter((p) => p.y != null);

  const avg7 = average(scoresOn(daysEnding(today, 7)));
  const negRatio = negativeRatio(scores);
  const recovery = recoveryRate(scores);
  const taskNow = completionRate(tasks, keys);
  const volIndex = scores.length > 1 ? Math.min(1, deviation(scores) / 2) : null;

  return {
    series,
    hasMoods: scores.length > 0,
    avg7,
    avg7Delta: difference(avg7, average(scoresOn(daysEnding(today, 14).slice(0, 7)))),
    ewmaLast: series.filter((d) => d.ewma != null).at(-1)?.ewma ?? null,
    trend: fittedChange(points, days - 1),
    negRatio,
    negRatioDelta: difference(negRatio, negativeRatio(prevScores)),
    recovery,
    recoveryDelta: difference(recovery, recoveryRate(prevScores)),
    changes: scores.filter((n, i) => i > 0 && n !== scores[i - 1]).length,
    volIndex,
    moodShares: MOODS.map((m) => ({
      ...m,
      share: scores.length ? scores.filter((n) => n === m.score).length / scores.length : 0,
    })),
    taskRate: taskNow ?? completionRate(tasks),
    taskDelta: difference(taskNow, completionRate(tasks, prevKeys)),
    dailyTasks: keys.map((key) => ({ key, pct: completionRate(tasks, [key]) })),
  };
}
