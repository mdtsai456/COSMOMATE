/** How the page and its data are fetched. */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { loadTasks } = await import("../frontend/js/data.js");
const { state } = await import("../frontend/js/state.js");

const frontend = new URL("../frontend/", import.meta.url);

test("the page announces every module, so none waits to be discovered", () => {
  const page = readFileSync(new URL("index.html", frontend), "utf8");
  const announced = [...page.matchAll(/rel="modulepreload" href="\/js\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(announced, readdirSync(new URL("js/", frontend)).sort());
});

test("tasks that arrive after the user moved to another case are dropped", async () => {
  const answers = new Map();
  globalThis.fetch = (path) =>
    new Promise((resolve) => {
      answers.set(path, (body) => resolve(new Response(JSON.stringify(body))));
    });

  state.selectedCaseId = 1;
  const first = loadTasks();
  state.selectedCaseId = 2;
  const second = loadTasks();

  answers.get("/cases/2/tasks")([{ task_id: 20 }]);
  answers.get("/cases/2/moods")([]);
  await second;
  answers.get("/cases/1/tasks")([{ task_id: 10 }]);
  answers.get("/cases/1/moods")([]);
  await first;

  assert.deepEqual(state.tasks, [{ task_id: 20 }]);
});
