/** What a day asks for and how much of it is done, and the level a student earns. */

import { deadlineKey, dueLabel, taiwanDay, todayKey } from "./dates.js";

export const MAX_LEVEL = 30;
export const TASKS_PER_LEVEL = 5;

export const isDone = (task) => Boolean(task.is_done);

export const finishedOn = (task) => task.completed_at && taiwanDay(task.completed_at);

/** For tasks that all have a deadline. */
const soonestFirst = (a, b) =>
  (a.deadline ?? "").localeCompare(b.deadline ?? "") || a.task_id - b.task_id;

/**
 * The tasks by when they matter. Today's are those due today, done or not, and whatever else was
 * finished today: what is done stays where it was done. The rest is what is still open.
 */
export function sortTasks(tasks, now = new Date()) {
  const today = todayKey(now);
  const sorted = { today: [], overdue: [], undated: [], later: [] };
  for (const task of tasks) {
    if (isDone(task)) {
      if (deadlineKey(task.deadline) === today || finishedOn(task) === today) sorted.today.push(task);
    } else if (!task.deadline) {
      sorted.undated.push(task);
    } else if (deadlineKey(task.deadline) === today) {
      sorted.today.push(task);
    } else {
      sorted[dueLabel(task.deadline, now).state || "later"].push(task);
    }
  }
  for (const name of ["today", "overdue", "later"]) sorted[name].sort(soonestFirst);
  return sorted;
}

export function studentLevel(doneCount) {
  return Math.min(MAX_LEVEL, Math.floor(doneCount / TASKS_PER_LEVEL) + 1);
}

/** How many more finished tasks reach the next level; null at the highest one. */
export function tasksToNextLevel(doneCount) {
  if (studentLevel(doneCount) === MAX_LEVEL) return null;
  return TASKS_PER_LEVEL - (doneCount % TASKS_PER_LEVEL);
}

export const levelImage = (level) => `/img/level${level}.webp`;
