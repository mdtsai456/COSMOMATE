/** How the page and its data are fetched. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { changeTasks, loadTasks, refreshUnread } = await import("../frontend/js/data.js");
const { state } = await import("../frontend/js/state.js");

const frontend = new URL("../frontend/", import.meta.url);
const backend = new URL("../backend/app/", import.meta.url);
const read = (path, base = frontend) => readFileSync(new URL(path, base), "utf8");

test("the page announces every module, so none waits to be discovered", () => {
  const page = read("index.html");
  const announced = [...page.matchAll(/rel="modulepreload" href="\/js\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(announced, readdirSync(new URL("js/", frontend)).sort());
});

test("the app's own wording is in the one font slice the page asks for at once", () => {
  const [, preloaded] = read("index.html").match(/rel="preload" href="\/fonts\/([^"]+)"/);
  const styles = read("fonts/swei-gothic.css");
  const lastRule = styles.slice(styles.lastIndexOf("@font-face"));
  assert.ok(lastRule.includes(`/fonts/${preloaded}`), "the slice listed last is the one preloaded");
  assert.ok(existsSync(new URL(`fonts/${preloaded}`, frontend)));

  const held = new Set(lastRule.match(/unicode-range: ([^;]+)/)[1].split(", "));
  const sources = [
    read("index.html"),
    read("app.js"),
    ...readdirSync(new URL("js/", frontend)).map((name) => read(`js/${name}`)),
    ...readdirSync(backend, { recursive: true })
      .filter((name) => name.endsWith(".py"))
      .map((name) => read(name, backend)),
  ];
  // Latin letters, digits and punctuation are always in it.
  const missing = new Set(
    [...sources.join("")].filter(
      (char) => char > "~" && !held.has(`U+${char.codePointAt().toString(16)}`)
    )
  );
  assert.equal([...missing].join(""), "", "wording changed: run `uv run tools/slice_font.py`");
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

test("a task list asked for before a change made here is asked for again", async () => {
  const lists = [[{ task_id: 1, done: false }], [{ task_id: 1, done: true }]];
  const answers = [];
  globalThis.fetch = (path) =>
    new Promise((resolve) => {
      const body = path.endsWith("/tasks") ? lists.shift() : [];
      answers.push(() => resolve(new Response(JSON.stringify(body))));
    });

  state.selectedCaseId = 1;
  state.tasks = [{ task_id: 1, done: false }];
  const loading = loadTasks();
  changeTasks((tasks) => tasks.map((t) => ({ ...t, done: true })));
  // The first answer was read before the change. Answering it brings the second request.
  answers.splice(0).forEach((answer) => answer());
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(state.tasks, [{ task_id: 1, done: true }], "the old list is not shown");
  answers.splice(0).forEach((answer) => answer());
  await loading;

  assert.deepEqual(state.tasks, [{ task_id: 1, done: true }]);
  assert.equal(lists.length, 0, "the list was asked for twice");
});

test("a notification that was taken back is news, like one that arrived", async () => {
  const counts = [2, 1, 1];
  globalThis.fetch = async () => new Response(JSON.stringify({ count: counts.shift() }));

  state.unreadCount = 0;
  assert.equal(await refreshUnread(), true);
  assert.equal(await refreshUnread(), true);
  assert.equal(await refreshUnread(), false);
  assert.equal(state.unreadCount, 1);
});
