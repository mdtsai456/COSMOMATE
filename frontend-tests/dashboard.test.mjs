/** How another case comes to be shown, with a page that only remembers. */

import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const SLOW_MS = 150;
const OFFLINE = "無法連線，請檢查網路後再試一次";

/** Something on the page: it keeps what was bound to it, and how it was marked. */
const element = () => ({
  hidden: true,
  bound: {},
  marks: new Set(),
  addEventListener(type, heard) {
    this.bound[type] = heard;
  },
  toggleAttribute(name, on) {
    this.marks[on ? "add" : "delete"](name);
  },
  classList: {
    toggle(name, on) {
      there.body.marks[on ? "add" : "delete"](`.${name}`);
    },
  },
  setAttribute() {},
  replaceChildren() {},
  focus() {},
  contains: () => false,
  querySelector: () => null,
});

/**
 * The page. Drawing it puts a new body, menu of cases, bell and panel of notifications in the
 * place of the ones before, as a browser does, and boards for the tasks if the view has them.
 * `html` is what was drawn last, and `drawn` how often the page was.
 */
const toast = {
  textContent: "",
  replaceChildren() {
    this.textContent = "";
  },
};
const there = { toast, heard: {}, drawn: 0 };
const app = {
  set innerHTML(html) {
    const drawnFor = /data-drawn-for="(\w+)"/.exec(html)?.[1];
    const boards = drawnFor ? Object.assign(element(), { dataset: { drawnFor } }) : null;
    const days = [...html.matchAll(/data-day="([\d-]+)"/g)].map(([, day]) =>
      Object.assign(element(), { dataset: { day } })
    );
    const fresh = { days, body: element(), menu: element(), bell: element(), panel: element(), boards };
    Object.assign(there, fresh, { html, drawn: there.drawn + 1 });
  },
};

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.history = {
  state: null,
  pushState(place) {
    this.state = place;
  },
  replaceState(place) {
    this.state = place;
  },
};
globalThis.window = {
  addEventListener(type, heard) {
    (there.heard[type] ??= []).push(heard);
  },
};
globalThis.document = {
  body: { classList: { toggle() {} } },
  activeElement: null,
  addEventListener() {},
  getElementById: (id) =>
    ({
      app,
      toast: there.toast,
      notice: element(),
      "modal-root": element(),
      "case-select": there.menu,
      "notif-panel": there.panel,
      "notif-btn": there.bell,
      "task-boards": there.boards,
      "tasks-title": { scrollIntoView() {} },
    })[id] ?? null,
  querySelector: (asked) => (asked === ".dash-body" ? there.body : null),
  querySelectorAll: (asked) => (asked === ".cal-day[data-day]" ? there.days : []),
};

const { isOutdated, renderApp } = await import("../frontend/js/dashboard.js");
const { loadTasks } = await import("../frontend/js/data.js");
const { clearSession, state } = await import("../frontend/js/state.js");

/** Waits until what was asked for, let go or failed has been heard of, and the page is drawn. */
async function settled() {
  for (let turn = 0; turn < 10; turn += 1) await new Promise(setImmediate);
}

/**
 * A server that answers at once, but for the paths in `held`: those wait until they are let go,
 * or are failed, which in turn waits until they were asked for. `asked` lists what it was
 * asked for.
 */
function server(...held) {
  const waiting = new Map();
  const answer = (path) => new Response(JSON.stringify(path.endsWith("count") ? { count: 0 } : []));
  const asked = [];
  globalThis.fetch = (path) => {
    asked.push(path);
    if (!held.includes(path)) return Promise.resolve(answer(path));
    return new Promise((resolve, reject) => waiting.set(path, { resolve, reject }));
  };
  const end = (how) => async (path) => {
    await settled();
    how(waiting.get(path), path);
    await settled();
  };
  return {
    asked,
    letGo: end((request, path) => request.resolve(answer(path))),
    fail: end((request) => request.reject(new TypeError("Failed to fetch"))),
  };
}

/** The ways to another case: the menu, Back, and a notification. */
const choose = (caseId) => there.menu.bound.change({ target: { value: String(caseId) } });
const goBackTo = (place) => there.heard.popstate.forEach((heard) => heard({ state: place }));
const openNotificationOf = (caseId) => {
  const item = { dataset: { notifId: "5", caseId: String(caseId), task: "9" } };
  there.panel.bound.click({ target: { closest: () => item } });
};

const TASKS_OF_1 = "/cases/1/tasks";
const TASKS_OF_3 = "/cases/3/tasks";
const READ = "/notifications/read";
const NOTIFICATIONS = "/notifications";

/** An expert with three cases looks at the second one, in `view`. */
function lookAt(view) {
  clearSession();
  Object.assign(state, {
    token: "theirs",
    user: { role: "Expert", display_name: "專家 A" },
    cases: [1, 2, 3].map((id) => ({ case_id: id, case_name: `Case ${id}`, student_name: "學生" })),
    selectedCaseId: 2,
    tasksCaseId: 2,
    view,
  });
  there.toast.textContent = "";
  history.state = null;
  renderApp();
}

/** Signing out is announced to everything that keeps something for the user, as app.js does. */
function signOut() {
  there.heard["session-end"].forEach((heard) => heard({ detail: "" }));
  clearSession();
}

const shown = () => ({ view: state.view, caseId: state.selectedCaseId });
const marks = () => [...there.body.marks];

/** The news brings the tasks of the selected case, as when the tab is looked at again. */
async function bringNews() {
  server();
  await loadTasks();
  renderApp();
}

// The tests say when a case has been on its way for long. The clock is one for all of them: the
// page keeps the timer of a message it showed, and stopping that on a clock set up anew would
// stop another.
mock.timers.enable({ apis: ["setTimeout", "Date"], now: new Date("2026-02-02T12:00+08:00") });
beforeEach(() => mock.timers.runAll());

test("a case that comes is shown in the view that was asked for", async () => {
  lookAt("history");
  const tasks = server(TASKS_OF_1);

  goBackTo({ view: "open", caseId: 1 });
  await settled();
  assert.equal(state.view, "history", "until then the page is in the view it shows");
  await tasks.letGo(TASKS_OF_1);

  assert.deepEqual(shown(), { view: "open", caseId: 1 });
  assert.match(there.html, /data-drawn-for="open"/);
});

test("a notification shows its case in the view of the tasks", async () => {
  lookAt("history");
  const read = server(READ);

  openNotificationOf(1);
  await read.letGo(READ);

  assert.deepEqual(shown(), { view: "open", caseId: 1 });
});

test("a case that fails to come leaves the page in the view it was in", async () => {
  lookAt("history");
  const tasks = server(TASKS_OF_1);

  goBackTo({ view: "open", caseId: 1 });
  await tasks.fail(TASKS_OF_1);

  assert.deepEqual(shown(), { view: "history", caseId: 2 });
  assert.match(there.html, /data-drawn-for="history"/);
  assert.equal(there.toast.textContent, OFFLINE);
});

test("so does a notification that could not be marked read", async () => {
  lookAt("history");
  const read = server(READ);

  openNotificationOf(1);
  await read.fail(READ);

  assert.deepEqual(shown(), { view: "history", caseId: 2 });
  assert.equal(read.asked.includes(TASKS_OF_1), false, "the case was not asked for");
  assert.equal(there.toast.textContent, OFFLINE);
});

test("a view chosen while the case was on its way stays when the case fails to come", async () => {
  lookAt("history");
  const tasks = server(TASKS_OF_1);

  goBackTo({ view: "open", caseId: 1 });
  state.view = "status";
  await tasks.fail(TASKS_OF_1);

  assert.deepEqual(shown(), { view: "status", caseId: 2 });
});

test("a view chosen while the case was on its way stays when the case comes, too", async () => {
  lookAt("history");
  const tasks = server(TASKS_OF_1);

  goBackTo({ view: "open", caseId: 1 });
  state.view = "status";
  await tasks.letGo(TASKS_OF_1);

  assert.deepEqual(shown(), { view: "status", caseId: 1 });
});

test("nothing is done for a user who signed out while a notification was marked read", async () => {
  lookAt("history");
  const read = server(READ);

  openNotificationOf(1);
  signOut();
  await read.letGo(READ);

  assert.equal(read.asked.includes(TASKS_OF_1), false, "no case is asked for as nobody");
  assert.equal(state.selectedCaseId, null);
  assert.equal(there.toast.textContent, "");
});

test("a case that fails to come for a user who signed out is told to nobody", async () => {
  lookAt("history");
  const tasks = server(TASKS_OF_1);
  const drawn = there.html;

  goBackTo({ view: "open", caseId: 1 });
  await settled();
  signOut();
  await tasks.fail(TASKS_OF_1);

  assert.equal(there.toast.textContent, "");
  assert.equal(state.view, "open", "the view is that of a page nobody is signed in to");
  assert.equal(there.html, drawn, "and nothing was drawn");
});

test("the page takes no press while a case is on its way, and dims if that is long", async () => {
  lookAt("open");
  const tasks = server(TASKS_OF_1);

  choose(1);
  assert.deepEqual([...there.body.marks], ["inert"]);

  // Drawn again before long, the page is not dim at once.
  mock.timers.tick(SLOW_MS - 1);
  renderApp();
  assert.deepEqual([...there.body.marks], ["inert"]);

  mock.timers.tick(1);
  assert.deepEqual([...there.body.marks], ["inert", ".is-slow"]);

  // Drawn again after that, it is.
  renderApp();
  assert.deepEqual([...there.body.marks], ["inert", ".is-slow"]);

  await tasks.letGo(TASKS_OF_1);
  assert.deepEqual([...there.body.marks], []);
  assert.equal(state.selectedCaseId, 1);
});

test("a case that comes before long never dims the page", async () => {
  lookAt("open");
  const tasks = server(TASKS_OF_1);

  choose(1);
  mock.timers.tick(SLOW_MS - 1);
  await tasks.letGo(TASKS_OF_1);
  mock.timers.tick(SLOW_MS);

  assert.deepEqual([...there.body.marks], []);

  // The next case has as long again before the page dims.
  const again = server("/cases/2/tasks");
  choose(2);
  mock.timers.tick(SLOW_MS - 1);
  assert.deepEqual([...there.body.marks], ["inert"]);
  await again.letGo("/cases/2/tasks");
});

test("a case that came is not kept waiting by one that was asked for before it", async () => {
  lookAt("open");
  const tasks = server(TASKS_OF_1);

  choose(1);
  await settled();
  mock.timers.tick(SLOW_MS);
  choose(3);
  await settled();

  assert.equal(state.selectedCaseId, 3);
  assert.deepEqual([...there.body.marks], [], "the third case is here, whatever the first does");

  await tasks.fail(TASKS_OF_1);
  assert.equal(state.selectedCaseId, 3);
  assert.deepEqual([...there.body.marks], []);
});

test("the page waits for the case asked for last when one before it ends first", async () => {
  lookAt("open");
  const tasks = server(TASKS_OF_1, TASKS_OF_3);

  // The page has been waiting since the first was asked for, and dims by that.
  choose(1);
  await settled();
  mock.timers.tick(SLOW_MS - 1);
  choose(3);
  mock.timers.tick(1);
  await tasks.letGo(TASKS_OF_1);
  assert.deepEqual([...there.body.marks], ["inert", ".is-slow"]);

  await tasks.letGo(TASKS_OF_3);
  assert.equal(state.selectedCaseId, 3);
  assert.deepEqual([...there.body.marks], []);
});

test("a user who signs in does not wait for a case the one before asked for", async () => {
  lookAt("open");
  const tasks = server(TASKS_OF_1);

  choose(1);
  await settled();
  mock.timers.tick(SLOW_MS);
  signOut();
  lookAt("open");

  assert.deepEqual([...there.body.marks], []);

  await tasks.fail(TASKS_OF_1);
  assert.deepEqual([...there.body.marks], []);
  assert.equal(there.toast.textContent, "");
});

test("a case asked for after another comes in the view the page was in", async () => {
  lookAt("history");
  const tasks = server(TASKS_OF_1);

  goBackTo({ view: "open", caseId: 1 });
  await settled();
  choose(3);
  await settled();
  assert.deepEqual(shown(), { view: "history", caseId: 3 });

  // The one before it ends without a word, whatever became of it.
  await tasks.fail(TASKS_OF_1);
  assert.deepEqual(shown(), { view: "history", caseId: 3 });
  assert.match(there.html, /data-drawn-for="history"/);
  assert.equal(there.toast.textContent, "");
});

test("a case asked for after another, and failing, leaves the page as it was", async () => {
  lookAt("history");
  const tasks = server(TASKS_OF_1, TASKS_OF_3);

  goBackTo({ view: "open", caseId: 1 });
  await settled();
  choose(3);
  await tasks.fail(TASKS_OF_3);

  assert.deepEqual(shown(), { view: "history", caseId: 2 });
  assert.equal(there.toast.textContent, OFFLINE);
  await tasks.letGo(TASKS_OF_1);
  assert.deepEqual(shown(), { view: "history", caseId: 2 });
});

test("a notification does not take the user from a case chosen after it", async () => {
  lookAt("open");
  const read = server(READ);

  openNotificationOf(1);
  await settled();
  choose(3);
  await read.letGo(READ);

  assert.equal(state.selectedCaseId, 3);
  assert.equal(read.asked.includes(TASKS_OF_1), false, "its case is not asked for");
});

test("a case that is not among the cases yet is looked up, and then shown", async () => {
  lookAt("history");
  const cases = [...state.cases, { case_id: 4, revision: 0, case_name: "Case 4", student_name: "學生" }];
  const asked = [];
  globalThis.fetch = async (path) => {
    asked.push(path);
    const answer = path === "/cases" ? cases : path.endsWith("count") ? { count: 0 } : [];
    return new Response(JSON.stringify(answer));
  };

  openNotificationOf(4);
  await settled();

  assert.deepEqual(asked.slice(0, 2), [READ, "/cases"]);
  assert.deepEqual(shown(), { view: "open", caseId: 4 });
  assert.equal(state.cases.length, 4);
});

test("a student chooses among cases only when there is more than one", () => {
  lookAt("open");
  Object.assign(state, { user: { role: "Student", display_name: "學生 A" } });
  renderApp();
  assert.match(there.html, /id="case-select"/);
  assert.doesNotMatch(there.html, /data-new-case/);

  state.cases = state.cases.slice(1, 2);
  renderApp();
  assert.doesNotMatch(there.html, /id="case-select"/);
});

test("a case the user turns out not to have leaves the page as it was", async () => {
  lookAt("history");
  globalThis.fetch = async (path) => {
    if (path === "/cases/4/tasks") {
      return new Response(JSON.stringify({ detail: "找不到這個 Case" }), { status: 404 });
    }
    return new Response(JSON.stringify(path.endsWith("count") ? { count: 0 } : state.cases));
  };

  openNotificationOf(4);
  await settled();

  assert.deepEqual(shown(), { view: "history", caseId: 2 });
  assert.equal(there.toast.textContent, "找不到這個 Case");
});

test("notifications that fail to come after the user signed out are told to nobody", async () => {
  lookAt("open");
  const list = server(NOTIFICATIONS);

  there.bell.bound.click();
  await settled();
  signOut();
  await list.fail(NOTIFICATIONS);

  assert.equal(there.toast.textContent, "");
});

test("deleting a task that someone else deleted meanwhile draws the page again", () => {
  lookAt("open");
  const drawn = there.drawn;
  // The task is still on the page, which was busy when the tasks without it arrived.
  const button = { dataset: { action: "delete" }, closest: () => ({ dataset: { taskId: "9" } }) };

  there.boards.bound.click({ target: { closest: () => button } });

  assert.equal(there.drawn, drawn + 1);
});

const task = (task_id, deadline, more) => ({
  task_id,
  deadline,
  title: `任務 ${task_id}`,
  is_done: 0,
  assignment_id: task_id,
  assigned_by: 1,
  assigned_by_role: "Expert",
  assigned_by_name: "專家 A",
  created_at: "2026-02-01 00:00:00",
  ...more,
});

test("a comment's notification opens the thread, and draws nothing for a case left meanwhile", async () => {
  const COMMENTS = "/tasks/9/comments";
  const row = { classList: { add() {} }, scrollIntoView() {} };
  const { querySelector } = document;
  document.querySelector = (asked) => (asked.includes("data-task-id") ? row : querySelector(asked));
  const openComment = () => {
    const dataset = { notifId: "5", caseId: "2", task: "9", type: "task_commented" };
    there.panel.bound.click({ target: { closest: () => ({ dataset }) } });
  };
  /** The server, with an unread comment on the task of case 2. */
  const serverWithComment = (...held) => {
    const answers = server(...held);
    const { fetch } = globalThis;
    const tasks = JSON.stringify([{ ...task(9, null), unread_comment_count: 1 }]);
    globalThis.fetch = (path) =>
      path === "/cases/2/tasks" ? Promise.resolve(new Response(tasks)) : fetch(path);
    return answers;
  };

  lookAt("open");
  serverWithComment();
  openComment();
  await settled();
  assert.equal(state.commentTaskId, 9);

  lookAt("open");
  const { letGo } = serverWithComment(COMMENTS, TASKS_OF_1);
  openComment();
  await settled();
  choose(1);
  const { drawn } = there;
  await letGo(COMMENTS);
  assert.equal(there.drawn, drawn, "the tasks of case 1 are still on their way");
  await letGo(TASKS_OF_1);
  assert.deepEqual(shown(), { view: "open", caseId: 1 });

  // Left before its tasks came: the page still has them from before, and opens nothing.
  lookAt("open");
  state.tasks = [task(9, null)];
  const slow = serverWithComment(READ, TASKS_OF_1);
  openComment();
  choose(1);
  await slow.letGo(READ);
  assert.equal(slow.asked.includes(COMMENTS), false);
  await slow.letGo(TASKS_OF_1);
  document.querySelector = querySelector;
});

test("open tasks are sorted by when they are due", () => {
  lookAt("open");
  const finished = { is_done: 1, completed_at: "2026-02-01 00:00:00" };
  state.tasks = [task(1, "2999-01-01 18:00"), task(2, "2000-01-01 18:00"), task(3, null)];
  state.tasks.push(task(4, "2999-01-01 18:00", finished));
  renderApp();

  const boards = [...there.html.matchAll(/data-board="(\w+)"/g)].map(([, name]) => name);
  assert.deepEqual([...new Set(boards)], ["today", "overdue", "undated", "later", "done"]);
});

test("a long list of overdue tasks starts closed, and a short one open", () => {
  lookAt("open");
  const overdue = (count) => {
    state.tasks = Array.from({ length: count }, (_, i) => task(i + 1, "2000-01-01 18:00"));
    renderApp();
    return /data-board="overdue"[^]*?aria-expanded="(\w+)"/.exec(there.html)[1];
  };
  assert.equal(overdue(3), "true");
  assert.equal(overdue(4), "false");
});

test("the page is out of date once a deadline or midnight has passed", () => {
  mock.timers.setTime(new Date("2026-02-03T17:59+08:00").getTime());
  lookAt("open");
  state.tasks = [task(1, "2026-02-03 18:00")];
  renderApp();
  assert.equal(isOutdated(), false);

  mock.timers.setTime(new Date("2026-02-03T18:01+08:00").getTime());
  assert.equal(isOutdated(), true);
  renderApp();
  assert.equal(isOutdated(), false);

  mock.timers.setTime(new Date("2026-02-04T00:01+08:00").getTime());
  assert.equal(isOutdated(), true);
});

test("a day pressed on the calendar shows its tasks; pressed again, all of them", () => {
  lookAt("open");
  state.calendarMonth = new Date(2026, 1, 1);
  const finished = { is_done: 1, completed_at: "2026-02-03 00:00:00" };
  state.tasks = [task(1, "2026-02-03 18:00"), task(2, "2026-02-04 18:00")];
  state.tasks.push(task(3, "2026-02-03 09:00", finished));
  renderApp();
  const press = () => there.days.find((d) => d.dataset.day === "2026-02-03").bound.click();

  press();
  const rows = [...there.html.matchAll(/data-task-id="(\d+)"/g)].map(([, id]) => id);
  assert.deepEqual(rows, ["3", "1"]);
  assert.match(there.html, /id="all-days-btn"/);

  press();
  assert.equal(state.calendarDay, null);
  assert.doesNotMatch(there.html, /id="all-days-btn"/);
});

test("a case whose tasks came with the news is waited for no more", async () => {
  lookAt("history");
  const stuck = server(TASKS_OF_1);

  goBackTo({ view: "open", caseId: 1 });
  await settled();
  mock.timers.tick(SLOW_MS);
  assert.deepEqual(marks(), ["inert", ".is-slow"]);

  await bringNews();
  assert.equal(state.tasksCaseId, 1);
  assert.deepEqual(marks(), [], "the case is on the page, which takes presses again");

  // Its own asking fails at last. The case is here, so nothing is amiss.
  await stuck.fail(TASKS_OF_1);
  assert.equal(state.selectedCaseId, 1);
  assert.equal(there.toast.textContent, "");
  assert.deepEqual(marks(), []);
});

test("its view comes with it when its own asking ends well", async () => {
  lookAt("history");
  const stuck = server(TASKS_OF_1);

  goBackTo({ view: "open", caseId: 1 });
  await settled();
  await bringNews();
  await stuck.letGo(TASKS_OF_1);

  assert.deepEqual(shown(), { view: "open", caseId: 1 });
  assert.deepEqual(marks(), []);
});

test("the case asked for after it is waited for from then on", async () => {
  lookAt("open");
  server(TASKS_OF_1);

  choose(1);
  await settled();
  mock.timers.tick(SLOW_MS);
  await bringNews();
  server(TASKS_OF_3);
  choose(3);
  await settled();

  assert.deepEqual(marks(), ["inert"], "it has not been long for this one");
  mock.timers.tick(SLOW_MS);
  assert.deepEqual(marks(), ["inert", ".is-slow"]);
});

test("a case that is on the page stays in use while it is asked for again", async () => {
  lookAt("history");
  const tasks = server("/cases/2/tasks");

  openNotificationOf(2);
  await settled();
  mock.timers.tick(SLOW_MS);
  assert.deepEqual(marks(), []);

  // It does not come by itself: if the asking fails, that is told.
  await tasks.fail("/cases/2/tasks");
  assert.deepEqual(shown(), { view: "history", caseId: 2 });
  assert.equal(there.toast.textContent, OFFLINE);
});

test("a case on the page is waited for while another one is the selected case", async () => {
  lookAt("open");
  server(TASKS_OF_1, READ);

  choose(1);
  await settled();
  openNotificationOf(2);
  await settled();

  assert.equal(state.selectedCaseId, 1);
  assert.deepEqual(marks(), ["inert"], "a press would act on the case that is selected");
});
