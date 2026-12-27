/** The numbers behind the status report. Everything is null when there is nothing to measure. */

import { daysEnding, deadlineKey } from "./dates.js";
import { moodScore } from "./moods.js";
import { isDone } from "./progress.js";

const average = (nums) => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null);
const difference = (now, before) => (now == null || before == null ? null : now - before);

/** A mood that differs by less than this on average is the same mood. */
const NOTICEABLE = 0.4;
/** With fewer entries than this, a single day would decide. */
const ENOUGH = 3;

/** The last `days` days, and as many before them. */
const windows = (days, today) => {
  const all = daysEnding(today, days * 2);
  return [all.slice(days), all.slice(0, days)];
};

/** How the moods of the last days compare with those before: "down", "up", "same", or null. */
export function moodTrend(moods, days, today) {
  const byDay = new Map(moods.map((m) => [m.entry_date, moodScore(m.mood)]));
  const [now, before] = windows(days, today).map((keys) =>
    keys.map((key) => byDay.get(key)).filter((score) => score != null)
  );
  if (now.length < ENOUGH || before.length < ENOUGH) return null;
  const change = average(now) - average(before);
  if (Math.abs(change) < NOTICEABLE) return "same";
  return change < 0 ? "down" : "up";
}

/** Each day's score eased by those before it, over all history, so a day reads the same in every range. */
function smoothed(moods) {
  const byDay = new Map();
  let level = null;
  for (const m of [...moods].sort((a, b) => a.entry_date.localeCompare(b.entry_date))) {
    level = level == null ? moodScore(m.mood) : 0.45 * moodScore(m.mood) + 0.55 * level;
    byDay.set(m.entry_date, level);
  }
  return byDay;
}

export function buildReport({ tasks, moods, days, today }) {
  const [keys, keysBefore] = windows(days, today);
  const moodOn = new Map(moods.map((m) => [m.entry_date, m]));
  const levelOn = smoothed(moods);
  const dueOn = new Map();
  for (const task of tasks) {
    const day = deadlineKey(task.deadline);
    // What is still to do today says nothing yet.
    if (!isDone(task) && day >= today) continue;
    if (!dueOn.has(day)) dueOn.set(day, []);
    dueOn.get(day).push(task);
  }

  const dayOf = (key) => {
    const due = dueOn.get(key) ?? [];
    return {
      key,
      mood: moodOn.get(key) ?? null,
      level: levelOn.get(key) ?? null,
      due: due.length,
      done: due.filter(isDone).length,
    };
  };
  const summary = (list) => {
    const [due, done] = ["due", "done"].map((name) => list.reduce((n, d) => n + d[name], 0));
    const noted = list.filter((d) => d.mood);
    const low = noted.filter((d) => moodScore(d.mood.mood) < 0).length;
    return { due, done, rate: due ? done / due : null, noted: noted.length, low };
  };

  const series = keys.map(dayOf);
  const now = summary(series);
  const before = summary(keysBefore.map(dayOf));
  return {
    series,
    ...now,
    trend: moodTrend(moods, days, today),
    rateChange: difference(now.rate, before.rate),
    // Days without a word are not good days.
    lowChange: now.noted >= ENOUGH && before.noted >= ENOUGH ? now.low - before.low : null,
    /** Days to ask about, latest first: a low mood, or not one of several tasks done. */
    notable: series
      .filter((d) => (d.mood && moodScore(d.mood.mood) < 0) || (d.due > 1 && !d.done && d.key < today))
      .reverse(),
  };
}
