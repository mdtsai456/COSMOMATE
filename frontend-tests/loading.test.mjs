/** How the page and its data are fetched. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

const stored = new Map();
globalThis.localStorage = {
  getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: (key) => stored.delete(key),
};

const { api } = await import("../frontend/js/api.js");
const {
  changeMoods,
  changeTasks,
  keepComments,
  keepPage,
  loadCases,
  loadNews,
  loadSession,
  recallPage,
  refreshThread,
  loadTasks,
  selectCase,
} = await import("../frontend/js/data.js");
const { clearSession, closeComments, earnedCount, saveToken, state } = await import("../frontend/js/state.js");

const frontend = new URL("../frontend/", import.meta.url);
const read = (path) => readFileSync(new URL(path, frontend), "utf8");

test("the page is built into one file, whose first screen asks for nothing but pictures", () => {
  execFileSync(process.execPath, ["tools/build.mjs"], { cwd: new URL("../", import.meta.url) });
  const page = read("dist/index.html");

  assert.doesNotMatch(page, /<script[^>]+src=|rel="(stylesheet|modulepreload|preload)"/);
  assert.doesNotMatch(page, /\/\* (early|styles|script) \*\/|<!--/, "every slot is filled");
  assert.match(page, /id="intro-login"/, "the opening scene needs no script to show");
  assert.equal(page.match(/<script>/g).length, 2);
  assert.equal(page.match(/<\/script>/g).length, 2, "no script ends itself early");

  const [folder] = page.match(/img\/[0-9a-f]{8}\//);
  assert.doesNotMatch(page, /\/img\/(?![0-9a-f]{8}\/)/, "every picture is asked for by its lasting name");
  assert.deepEqual(readdirSync(new URL(`dist/${folder}`, frontend)), readdirSync(new URL("img/", frontend)));
  for (const [copy, unpack] of [["br", brotliDecompressSync], ["gz", gunzipSync]]) {
    assert.equal(unpack(readFileSync(new URL(`dist/index.html.${copy}`, frontend))).toString(), page);
  }
});

test("what the page asked for before its script ran is taken once, and only for the same question", async () => {
  const asked = [];
  globalThis.fetch = async (path) => {
    asked.push(path);
    return new Response(`"asked"`);
  };
  const early = (token = state.token) => ({ token, path: "/session?case=1", answer: Promise.resolve(new Response(`"early"`)) });

  globalThis.early = early();
  assert.equal(await api("/session?case=1"), "early");
  assert.equal(await api("/session?case=1"), "asked");
  globalThis.early = early();
  assert.equal(await api("/session?case=2"), "asked");
  assert.deepEqual(asked, ["/session?case=1", "/session?case=2"]);
  globalThis.early = early("someone else's");
  assert.equal(await api("/session?case=1"), "asked");
  clearSession();
  assert.equal(globalThis.early, undefined, "signing out drops it");
  delete globalThis.early;
});

const SESSION = {
  user: { user_id: 1, role: "Parent" },
  cases: [{ case_id: 7, revision: 3 }],
  tasks: [{ task_id: 70 }],
  moods: [],
  unread_count: 2,
  case_id: 7,
};

async function openedAndKept() {
  clearSession();
  saveToken("mine");
  globalThis.fetch = async () => new Response(JSON.stringify(SESSION));
  assert.equal(await loadSession(7), true);
  keepPage();
  Object.assign(state, { user: null, cases: [], tasks: [], selectedCaseId: null, tasksCaseId: null });
}

test("the page opens with what was kept, and learns whether the server knows better", async () => {
  await openedAndKept();
  assert.equal(recallPage(7), true);
  assert.deepEqual(state.tasks, SESSION.tasks);
  assert.equal(state.tasksCaseId, 7);
  assert.equal(state.unreadCount, 2);

  const { user } = state;
  assert.equal(await loadSession(7), false, "nothing changed, so nothing is drawn again");
  globalThis.fetch = async () => new Response(JSON.stringify({ ...SESSION, tasks: [] }));
  assert.equal(await loadSession(7), true);
  assert.deepEqual(state.tasks, []);
  assert.equal(state.user, user);
});

test("what was kept is shown only to its own login, and for its own case", async () => {
  await openedAndKept();
  assert.equal(recallPage(8), false);
  saveToken("someone else's");
  assert.equal(recallPage(7), false);

  await openedAndKept();
  clearSession();
  assert.equal([...stored.keys()].includes("pcp_page"), false, "signing out leaves nothing behind");

  await openedAndKept();
  recallPage(7);
  stored.set("pcp_token", "of another tab");
  stored.delete("pcp_page");
  keepPage();
  assert.equal(stored.has("pcp_page"), false, "a tab of the login before writes nothing");
  clearSession();
});

test("what was kept is not shown once it is old or its login has ended", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1e12 });
  const day = 24 * 60 * 60 * 1000;
  await openedAndKept();
  t.mock.timers.tick(2 * day);
  assert.equal(recallPage(7), true);
  keepPage();
  t.mock.timers.tick(2 * day);
  assert.equal(recallPage(7), false, "keeping it again without the server makes it no newer");
  assert.equal(stored.has("pcp_page"), false);

  await openedAndKept();
  const token = `x.${btoa(JSON.stringify({ exp: Date.now() / 1000 + 60 }))}.x`;
  saveToken(token);
  keepPage();
  await loadSession(7);
  keepPage();
  assert.equal(recallPage(7), true);
  t.mock.timers.tick(61_000);
  assert.equal(recallPage(7), false);
  assert.equal(stored.has("pcp_page"), false);
  clearSession();
});

test("what the user did on a recalled page is not undone by the answer that was on its way", async () => {
  await openedAndKept();
  recallPage(7);
  let answer;
  globalThis.fetch = async (path) => {
    if (path.startsWith("/session")) return new Promise((resolve) => (answer = resolve));
    if (path === "/cases") return new Response(JSON.stringify(SESSION.cases));
    return new Response(JSON.stringify({ count: 2 }));
  };
  const loading = loadSession(7);
  changeTasks(() => [{ task_id: 70, is_done: 1 }]);
  answer(new Response(JSON.stringify(SESSION)));
  assert.equal(await loading, false);
  assert.deepEqual(state.tasks, [{ task_id: 70, is_done: 1 }]);
  clearSession();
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

/**
 * A server with one case at `revision`, whose lists fail while `down` is set. `asked` lists what
 * it was asked for, in order.
 */
function server(there) {
  Object.assign(there, { asked: [], down: false });
  globalThis.fetch = async (path) => {
    const what = path.split("/").at(-1);
    there.asked.push(what);
    const answers = {
      "unread-count": { count: there.count ?? 0 },
      cases: there.cases ?? [{ case_id: 1, revision: there.revision }],
      tasks: there.tasks ?? [],
      moods: there.moods ?? [],
      comments: there.comments,
    };
    if (there.down && ["tasks", "moods"].includes(what)) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answers[what]));
  };
  return there;
}

/** The page shows case 1 as it was at revision 4. */
function atRevision4() {
  clearSession();
  const here = { selectedCaseId: 1, tasksCaseId: 1, tasksRevision: 4, cases: [{ case_id: 1, revision: 4 }] };
  Object.assign(state, here);
}

test("the tasks are asked for only when their case changed", async () => {
  atRevision4();
  const there = server({ revision: 4, count: 2, tasks: [{ task_id: 7 }], moods: [{ mood: "sad" }] });

  assert.equal(await loadNews(), false);
  assert.deepEqual(there.asked, ["cases", "unread-count"]);
  assert.equal(state.unreadCount, 2, "the count is taken all the same");

  there.revision = 5;
  assert.equal(await loadNews(), true);
  assert.deepEqual(there.asked.slice(2), ["cases", "unread-count", "tasks", "moods"]);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
  assert.deepEqual(state.moods, [{ mood: "sad" }]);
  assert.equal(await loadNews(), false);
});

test("a change to another case does not load the tasks of this one", async () => {
  atRevision4();
  const there = server({ cases: [{ case_id: 2, revision: 0 }, { case_id: 1, revision: 4 }] });

  assert.equal(await loadNews(), true, "the page lists the new case");
  assert.deepEqual(there.asked, ["cases", "unread-count"]);
  assert.equal(state.cases.length, 2);
});

test("a change that could not be loaded is found again the next time", async () => {
  atRevision4();
  const there = server({ revision: 5, tasks: [{ task_id: 7 }] });

  there.down = true;
  await assert.rejects(loadNews(), /無法連線/);
  there.down = false;
  assert.equal(await loadNews(), true);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("an answer that a later one has overtaken is dropped", async () => {
  atRevision4();
  server({ revision: 6, tasks: [{ task_id: 6 }] });
  const quick = globalThis.fetch;
  const waiting = [];
  globalThis.fetch = (path) => {
    const old = path.endsWith("tasks") ? [{ task_id: 5 }] : [];
    const answer = new Response(JSON.stringify(old));
    return new Promise((resolve) => waiting.push(() => resolve(answer)));
  };

  const slow = selectCase(1);
  globalThis.fetch = quick;
  await loadNews();
  waiting.forEach((answer) => answer());
  await slow;

  assert.deepEqual(state.tasks, [{ task_id: 6 }]);
});

test("a case that changed while another was asked for in vain is loaded again", async () => {
  atRevision4();
  state.cases.push({ case_id: 2, revision: 0 });
  const there = server({ cases: [{ case_id: 1, revision: 5 }, { case_id: 2, revision: 0 }] });
  state.selectedCaseId = 2;
  await loadNews(); // Case 2 comes with the news, and case 1 is known to have changed.
  assert.equal(state.tasksCaseId, 2);

  // As it was before: the page has case 1, and only its revision is known to be a later one.
  Object.assign(state, { selectedCaseId: 1, tasksCaseId: 1, tasksRevision: 4 });
  there.tasks = [{ task_id: 7 }];
  assert.equal(await loadNews(), true);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("a first case shows up by itself", async () => {
  clearSession();
  server({ revision: 0, tasks: [{ task_id: 7 }] });

  assert.equal(await loadNews(), true);
  assert.equal(state.selectedCaseId, 1);
  assert.deepEqual(state.tasks, [{ task_id: 7 }]);
});

test("a case created while the list was on its way stays listed", async () => {
  atRevision4();
  server({ revision: 5 });

  const news = loadNews();
  state.cases = [{ case_id: 9, revision: 0 }, ...state.cases];
  await news;
  assert.deepEqual(state.cases.map((c) => c.case_id), [9, 1]);
});

test("new comments come into the thread that is open", async () => {
  const thread = [{ comment_id: 1, replies: [{ comment_id: 2, replies: [] }] }];
  atRevision4();
  Object.assign(state, { commentWantedId: 7, commentTaskId: 7, comments: [], replyingToId: null });
  const task = { task_id: 7, comment_count: 2, unread_comment_count: 2 };
  const there = server({ revision: 5, tasks: [task], comments: thread });

  // The news alone leaves them unread: the page may be unable to show them yet.
  await loadNews();
  assert.equal(there.asked.includes("comments"), false);
  assert.equal(state.tasks[0].unread_comment_count, 2);

  assert.equal(await refreshThread(), true);
  assert.deepEqual(state.comments, thread);
  assert.equal(state.tasks[0].unread_comment_count, 0);

  // Another change leaves the thread as it is: it has the comments already.
  Object.assign(there, { revision: 6, asked: [] });
  await loadNews();
  assert.equal(await refreshThread(), false);
  assert.equal(there.asked.includes("comments"), false);
});

test("news that arrives after the user signed out is nobody's", async () => {
  atRevision4();
  state.token = "theirs";
  const there = server({ revision: 5, count: 3 });

  const news = loadNews();
  clearSession();

  assert.equal(await news, false);
  assert.equal(state.unreadCount, 0);
  assert.deepEqual(state.cases, []);
  assert.deepEqual(there.asked, ["cases", "unread-count"]);
});

test("finished tasks that were deleted still count towards the level", () => {
  atRevision4();
  state.cases[0].removed_done_count = 4;
  state.tasks = [{ is_done: 1 }, { is_done: 0 }];
  assert.equal(earnedCount(), 5);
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
