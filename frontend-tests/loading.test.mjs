/** How the page and its data are fetched. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { changeMoods, changeTasks, loadTasks, refreshUnread } = await import(
  "../frontend/js/data.js"
);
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

/** The first time the tasks and moods are asked for, the answers wait to be let go. */
function holdFirstAnswers(lists) {
  const held = [];
  let asked = 0;
  globalThis.fetch = (path) => {
    if (path.endsWith("/tasks")) asked += 1;
    const answer = new Response(JSON.stringify(lists[path.split("/").at(-1)]?.[asked - 1] ?? []));
    if (asked > 1) return Promise.resolve(answer);
    return new Promise((resolve) => held.push(() => resolve(answer)));
  };
  return () => held.forEach((letGo) => letGo());
}

test("a task list asked for before a change made here is asked for again", async () => {
  // The first list was read before the change, the second after it.
  const letGo = holdFirstAnswers({
    tasks: [[{ task_id: 1, done: false }], [{ task_id: 1, done: true, read: "after" }]],
  });

  state.selectedCaseId = 1;
  state.tasks = [{ task_id: 1, done: false }];
  const loading = loadTasks();
  changeTasks((tasks) => tasks.map((t) => ({ ...t, done: true })));
  letGo();
  await loading;

  assert.deepEqual(state.tasks, [{ task_id: 1, done: true, read: "after" }]);
});

test("so is a list of moods asked for before one was saved here", async () => {
  const letGo = holdFirstAnswers({ moods: [[], [{ entry_date: "2026-12-25", mood: "calm" }]] });

  state.selectedCaseId = 1;
  state.moods = [];
  const loading = loadTasks();
  changeMoods(() => [{ entry_date: "2026-12-25", mood: "calm" }]);
  letGo();
  await loading;

  assert.deepEqual(state.moods, [{ entry_date: "2026-12-25", mood: "calm" }]);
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
