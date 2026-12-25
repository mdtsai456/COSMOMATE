import assert from "node:assert/strict";
import test from "node:test";

import { completion, studentLevel, tasksToNextLevel } from "../frontend/js/progress.js";

test("completion is a rounded percentage", () => {
  const tasks = [{ is_done: 1 }, { is_done: 1 }, { is_done: 0 }];
  const some = { total: 3, due: 3, done: 2, open: 1, later: 0, pct: 67 };
  assert.deepEqual(completion(tasks), some);
  assert.deepEqual(completion([]), { total: 0, due: 0, done: 0, open: 0, later: 0, pct: 0 });
});

test("what is due on a later day is not left undone, but counts once it is finished", () => {
  const due = (day, is_done = 0) => ({ is_done, deadline: `2026-12-${day} 18:00` });
  const tasks = [due(24, 1), due(25), due(26), due(27, 1)];
  const by25 = { total: 4, due: 3, done: 2, open: 1, later: 1, pct: 67 };
  assert.deepEqual(completion(tasks, "2026-12-25"), by25);
  assert.equal(completion([due(26)], "2026-12-25").pct, 0);
});

test("every five finished tasks earn a level, up to thirty", () => {
  assert.deepEqual([0, 4, 5, 144, 145, 900].map(studentLevel), [1, 1, 2, 29, 30, 30]);
});

test("the next level is told in tasks still to finish, until the last level", () => {
  assert.deepEqual([0, 3, 4, 5].map(tasksToNextLevel), [5, 2, 1, 5]);
  assert.equal(tasksToNextLevel(145), null);
});
