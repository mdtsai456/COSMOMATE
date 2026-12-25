/** How the page and its data are fetched. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { api } = await import("../frontend/js/api.js");
const {
  changeMoods,
  changeTasks,
  keepComments,
  loadCases,
  loadDueTasks,
  loadNews,
  loadSession,
  loadTasks,
  readAllNotifications,
  recountUnread,
  refreshUnread,
  selectCase,
} = await import("../frontend/js/data.js");
const { clearSession, closeComments, state } = await import("../frontend/js/state.js");

const frontend = new URL("../frontend/", import.meta.url);
const backend = new URL("../backend/app/", import.meta.url);
const read = (path, base = frontend) => readFileSync(new URL(path, base), "utf8");

test("the page announces every module, so none waits to be discovered", () => {
  const page = read("index.html");
  const announced = [...page.matchAll(/rel="modulepreload" href="\/js\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(announced, readdirSync(new URL("js/", frontend)).sort());
});

test("every font slice is compressed, as its name says", () => {
  const fonts = new URL("fonts/", frontend);
  const slices = readdirSync(fonts).filter((name) => name.endsWith(".woff2"));
  const kind = (name) => readFileSync(new URL(name, fonts)).subarray(0, 4).toString("latin1");

  assert.ok(slices.length > 100);
  assert.deepEqual(slices.filter((name) => kind(name) !== "wOF2"), []);
});

test("the app's own wording is in the one font slice the page asks for at once", () => {
  const [, preloaded] = read("index.html").match(/rel="preload" href="\/fonts\/([^"]+)"/);
  const styles = read("fonts/swei-gothic.css");
  const lastRule = styles.slice(styles.lastIndexOf("@font-face"));
  assert.ok(lastRule.includes(`/fonts/${preloaded}`), "the slice listed last is the one preloaded");
  assert.ok(existsSync(new URL(`fonts/${preloaded}`, frontend)));

  const held = new Set(lastRule.match(/unicode-range: ([^;]+)/)[1].split(", "));
  // A line that is all comment shows nothing, as tools/slice_font.py reads it too.
  const comment = {
    py: /^[ \t]*#.*$/gm,
    js: /^[ \t]*(\/\/|\/\*|\*([ */]|$)).*$/gm,
    html: /^[ \t]*<!--.*$/gm,
  };
  const wording = (path, base) => read(path, base).replace(comment[path.split(".").at(-1)], "");
  const shown = [
    wording("index.html"),
    wording("app.js"),
    ...readdirSync(new URL("js/", frontend)).map((name) => wording(`js/${name}`)),
    ...readdirSync(backend, { recursive: true })
      .filter((name) => name.endsWith(".py"))
      .map((name) => wording(name, backend)),
  ].join("\n");
  // Latin letters, digits and punctuation are always in it.
  const missing = new Set(
    [...shown].filter(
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

/** A server with three cases, each with one task. The tasks of the cases in `down` fail. */
function threeCases(...down) {
  const there = { down: new Set(down) };
  globalThis.fetch = async (path) => {
    const [caseId, what] = path.split("/").slice(2);
    if (!what) return new Response(JSON.stringify([1, 2, 3].map((case_id) => ({ case_id }))));
    if (there.down.has(Number(caseId))) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(what === "tasks" ? [{ task_id: caseId * 10 }] : []));
  };
  return there;
}

test("a case whose tasks do not come leaves the one before selected, with its tasks", async () => {
  clearSession();
  const there = threeCases(2);
  await selectCase(1);

  await assert.rejects(selectCase(2));
  assert.equal(state.selectedCaseId, 1);
  assert.deepEqual(state.tasks, [{ task_id: 10 }]);

  there.down.clear();
  await selectCase(2);
  assert.equal(state.selectedCaseId, 2);
  assert.deepEqual(state.tasks, [{ task_id: 20 }]);
});

test("two cases chosen in a row that both fail leave the case whose tasks are here", async () => {
  clearSession();
  threeCases(2, 3);
  await selectCase(1);

  const answers = await Promise.allSettled([selectCase(2), selectCase(3)]);

  assert.deepEqual(answers.map((answer) => answer.status), ["rejected", "rejected"]);
  assert.equal(state.selectedCaseId, 1);
  assert.deepEqual(state.tasks, [{ task_id: 10 }]);
});

test("a case that fails to come leaves a case chosen after it alone", async () => {
  clearSession();
  threeCases(2);
  await selectCase(1);

  const [first] = await Promise.allSettled([selectCase(2), selectCase(3)]);

  assert.equal(first.status, "rejected");
  assert.equal(state.selectedCaseId, 3);
  assert.deepEqual(state.tasks, [{ task_id: 30 }]);
});

test("a case that is new among the cases is not selected until its tasks come", async () => {
  clearSession();
  const there = threeCases(3);
  await selectCase(1);

  await assert.rejects(loadCases(3));
  assert.equal(state.cases.length, 3, "the case is listed all the same");
  assert.equal(state.selectedCaseId, 1);

  there.down.clear();
  await loadCases(3);
  assert.equal(state.selectedCaseId, 3);
  assert.deepEqual(state.tasks, [{ task_id: 30 }]);
});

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

/**
 * A server with one case. `asked` lists what it was asked for, in order. The count is answered
 * when `letCountGo` is called, if `holdCount` is set; the tasks fail while `down` is set.
 */
function server({ count, tasks = [], holdCount = false }) {
  const there = { asked: [], count, tasks, down: false, letCountGo: () => {} };
  globalThis.fetch = (path) => {
    const what = path.split("/").at(-1);
    there.asked.push(what);
    if (what === "unread-count") {
      const answer = () => new Response(JSON.stringify({ count: there.count }));
      if (!holdCount) return Promise.resolve(answer());
      return new Promise((resolve) => (there.letCountGo = () => resolve(answer())));
    }
    if (there.down) return Promise.reject(new TypeError("Failed to fetch"));
    return Promise.resolve(new Response(JSON.stringify(what === "tasks" ? there.tasks : [])));
  };
  return there;
}

test("the tasks are asked for only when the notifications changed", async () => {
  const there = server({ count: 2, tasks: [{ task_id: 7 }] });
  Object.assign(state, { selectedCaseId: 1, unreadCount: 2, tasks: [] });

  assert.equal(await loadNews(), false);
  assert.deepEqual(there.asked, ["unread-count"]);

  there.count = 3;
  assert.equal(await loadNews(), true);
  assert.deepEqual(there.asked.slice(1), ["unread-count", "tasks", "moods"]);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("after an absence the tasks are asked for at once with the count", async () => {
  const there = server({ count: 2, tasks: [{ task_id: 7 }], holdCount: true });
  Object.assign(state, { selectedCaseId: 1, unreadCount: 2, tasks: [] });

  const news = loadNews(true);
  assert.deepEqual(there.asked, ["unread-count", "tasks", "moods"], "all before any answer");
  there.letCountGo();

  assert.equal(await news, true, "the page is drawn again though the count is the same");
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("tasks that could not be loaded are asked for again the next time", async () => {
  const there = server({ count: 3, tasks: [{ task_id: 7 }] });
  Object.assign(state, { selectedCaseId: 1, unreadCount: 2, tasks: [] });

  there.down = true;
  await assert.rejects(loadNews(), /無法連線/);
  assert.equal(state.unreadCount, 3, "the count is already known");

  // By now the count is no news, but the tasks it announced are still missing.
  there.down = false;
  assert.equal(await loadNews(), true);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);

  there.asked.length = 0;
  assert.equal(await loadNews(), false);
  assert.deepEqual(there.asked, ["unread-count"], "nothing is owed any more");
});

test("after everything was marked read, the tasks are owed whatever the count says", async () => {
  // A notification that arrived just before was read with the rest: the count is 0 either way.
  const there = server({ count: 0, tasks: [{ task_id: 7 }] });
  Object.assign(state, { selectedCaseId: 1, unreadCount: 2, tasks: [] });

  await readAllNotifications();
  await refreshUnread();
  assert.deepEqual(there.asked, ["read", "unread-count"]);

  assert.equal(await loadNews(), true);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("tasks that come to be owed while a count is on its way stay owed", async () => {
  const there = server({ count: 0, tasks: [{ task_id: 7 }], holdCount: true });
  Object.assign(state, { selectedCaseId: 1, unreadCount: 0, tasks: [] });

  // A poll asks for the count. Before the answer, everything is marked read.
  const poll = loadNews();
  await readAllNotifications();
  there.letCountGo();
  assert.equal(await poll, false, "the count is the same");

  const next = loadNews();
  there.letCountGo();
  assert.equal(await next, true);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("tasks that could not be loaded after a change here are owed to the next news", async () => {
  // Deleting a task took a notification with it, and someone else added a task meanwhile.
  const there = server({ count: 1, tasks: [{ task_id: 7 }] });
  Object.assign(state, { selectedCaseId: 1, unreadCount: 2, tasks: [] });

  there.down = true;
  await recountUnread();
  assert.deepEqual(state.tasks, [], "the page stays as the change left it");

  there.down = false;
  assert.equal(await loadNews(), true);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("tasks that could not be loaded after the server refused are owed as well", async () => {
  const there = server({ count: 2, tasks: [{ task_id: 7 }] });
  Object.assign(state, { selectedCaseId: 1, unreadCount: 2, tasks: [] });

  there.down = true;
  await assert.rejects(loadDueTasks(), /無法連線/);

  // The count says nothing new, and still the tasks are asked for.
  there.down = false;
  assert.equal(await loadNews(), true);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("a count that arrives after the user signed out is nobody's news", async () => {
  const there = server({ count: 3, holdCount: true });
  Object.assign(state, { token: "theirs", selectedCaseId: 1, unreadCount: 1 });

  const news = loadNews();
  clearSession();
  there.letCountGo();

  assert.equal(await news, false);
  assert.equal(state.unreadCount, 0);
  assert.deepEqual(there.asked, ["unread-count"]);
});

test("what one session still owed is not loaded for the next", async () => {
  const there = server({ count: 3 });
  Object.assign(state, { selectedCaseId: 1, unreadCount: 2 });
  there.down = true;
  await assert.rejects(loadNews());

  // Someone else signs in, and is given everything.
  clearSession();
  there.down = false;
  await loadSession(null);
  there.asked.length = 0;

  assert.equal(await loadNews(), false);
  assert.deepEqual(there.asked, ["unread-count"]);
  clearSession();
});

test("a refusal carries the server's status with its words", async () => {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ detail: "找不到這個任務" }), { status: 404 });

  await assert.rejects(api("/tasks/7/complete", { method: "POST" }), {
    message: "找不到這個任務",
    status: 404,
  });
});

test("comments become the open thread only if theirs was asked for last", () => {
  const task = (id) => ({ task_id: id, comment_count: 0, unread_comment_count: 2 });
  const thread = (id) => [{ comment_id: id, replies: [{ comment_id: id + 1, replies: [] }] }];
  clearSession();
  state.tasks = [task(1), task(2)];

  // Task 1 was asked for, then task 2. The comments of task 2 arrive first.
  state.commentWantedId = 2;
  keepComments(2, thread(20));
  keepComments(1, thread(10));
  assert.equal(state.commentTaskId, 2);
  assert.deepEqual(state.comments, thread(20));
  // Reading task 1 marked it read all the same, and told how many comments it has.
  assert.deepEqual(state.tasks[0], { task_id: 1, comment_count: 2, unread_comment_count: 0 });

  // A thread closed while its comments were on their way stays closed.
  closeComments();
  keepComments(2, thread(20));
  assert.equal(state.commentTaskId, null);
});

test("reading the open thread again keeps the reply being written in it", () => {
  clearSession();
  Object.assign(state, { commentWantedId: 1, commentTaskId: 1, replyingToId: 10 });
  keepComments(1, []);
  assert.equal(state.replyingToId, 10);

  state.commentWantedId = 2;
  keepComments(2, []);
  assert.equal(state.replyingToId, null, "another thread has no reply open");
});
