import assert from "node:assert/strict";
import test from "node:test";

import { completion, studentLevel, tasksToNextLevel } from "../frontend/js/progress.js";

test("completion is a rounded percentage", () => {
  const tasks = [{ is_done: 1 }, { is_done: 1 }, { is_done: 0 }];
  assert.deepEqual(completion(tasks), { total: 3, done: 2, open: 1, pct: 67 });
  assert.deepEqual(completion([]), { total: 0, done: 0, open: 0, pct: 0 });
});

test("every five finished tasks earn a level, up to thirty", () => {
  assert.deepEqual([0, 4, 5, 144, 145, 900].map(studentLevel), [1, 1, 2, 29, 30, 30]);
});

test("the next level is told in tasks still to finish, until the last level", () => {
  assert.deepEqual([0, 3, 4, 5].map(tasksToNextLevel), [5, 2, 1, 5]);
  assert.equal(tasksToNextLevel(145), null);
});
