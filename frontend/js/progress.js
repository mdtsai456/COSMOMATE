/** Task completion, and the student level it earns. */

export const MAX_LEVEL = 30;
const TASKS_PER_LEVEL = 5;

export const isDone = (task) => Boolean(task.is_done);

export function completion(tasks) {
  const total = tasks.length;
  const done = tasks.filter(isDone).length;
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
}

export function studentLevel(doneCount) {
  return Math.min(MAX_LEVEL, Math.floor(doneCount / TASKS_PER_LEVEL) + 1);
}
