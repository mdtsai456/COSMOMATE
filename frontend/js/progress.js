/** Task completion, and the student level it earns. */

import { deadlineKey, todayKey } from "./dates.js";

export const MAX_LEVEL = 30;
export const TASKS_PER_LEVEL = 5;

export const isDone = (task) => Boolean(task.is_done);

/**
 * How far along the tasks are by `today`. What is due on a later day is counted apart: a plan
 * for the next months is nothing left undone.
 */
export function completion(tasks, today = todayKey()) {
  const done = tasks.filter(isDone).length;
  const later = tasks.filter((t) => !isDone(t) && deadlineKey(t.deadline) > today).length;
  const open = tasks.length - done - later;
  const due = done + open;
  return { total: tasks.length, due, done, open, later, pct: due && Math.round((done / due) * 100) };
}

export function studentLevel(doneCount) {
  return Math.min(MAX_LEVEL, Math.floor(doneCount / TASKS_PER_LEVEL) + 1);
}

/** How many more finished tasks reach the next level; null at the highest one. */
export function tasksToNextLevel(doneCount) {
  if (studentLevel(doneCount) === MAX_LEVEL) return null;
  return TASKS_PER_LEVEL - (doneCount % TASKS_PER_LEVEL);
}
