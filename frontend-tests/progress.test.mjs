import assert from "node:assert/strict";
import test from "node:test";

import { sortTasks, studentLevel, tasksToNextLevel } from "../frontend/js/progress.js";

const noon = new Date("2026-12-24T12:00+08:00");
const task = (task_id, deadline, completed_at = null) => ({
  task_id,
  deadline,
  completed_at,
  is_done: Number(Boolean(completed_at)),
});
const ids = (sorted) =>
  Object.fromEntries(Object.entries(sorted).map(([name, list]) => [name, list.map((t) => t.task_id)]));

test("a day's tasks are those due on it, done or not, and whatever was finished on it", () => {
  const tasks = [
    task(1, "2026-12-24 18:00"),
    task(2, "2026-12-24 09:00"), // Its time has passed, and the day has not.
    task(3, "2026-12-24 17:00", "2026-12-23 02:00:00"),
    task(4, "2026-12-20 18:00", "2026-12-23 17:00:00"), // The 24th in Taiwan.
    task(5, null, "2026-12-24 01:00:00"),
    task(6, "2026-12-20 18:00", "2026-12-20 01:00:00"),
  ];
  assert.deepEqual(ids(sortTasks(tasks, noon)), {
    today: [5, 4, 2, 3, 1],
    overdue: [],
    undated: [],
    later: [],
  });
});

test("the rest is what is still open, soonest first", () => {
  const tasks = [
    task(1, "2026-12-26 18:00"),
    task(2, "2026-12-25 18:00"),
    task(3, null),
    task(4, "2026-12-23 18:00"),
    task(5, "2026-12-01 18:00"),
  ];
  assert.deepEqual(ids(sortTasks(tasks, noon)), {
    today: [],
    overdue: [5, 4],
    undated: [3],
    later: [2, 1],
  });
});

test("every five finished tasks earn a level, up to thirty", () => {
  assert.deepEqual([0, 4, 5, 144, 145, 900].map(studentLevel), [1, 1, 2, 29, 30, 30]);
});

test("the next level is told in tasks still to finish, until the last level", () => {
  assert.deepEqual([0, 3, 4, 5].map(tasksToNextLevel), [5, 2, 1, 5]);
  assert.equal(tasksToNextLevel(145), null);
});
