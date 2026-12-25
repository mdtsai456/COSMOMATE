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
  querySelector: () => null,
});

/**
 * The page. Drawing it puts a new body, menu of cases and panel of notifications in the place
 * of the ones before, as a browser does. `html` is what was drawn last.
 */
const toast = {
  textContent: "",
  replaceChildren() {
    this.textContent = "";
  },
};
const there = { toast, heard: {} };
const app = {
  set innerHTML(html) {
    Object.assign(there, { html, body: element(), menu: element(), panel: element() });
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
      "notif-btn": element(),
    })[id] ?? null,
  querySelector: (asked) => (asked === ".dash-body" ? there.body : null),
  querySelectorAll: () => [],
};

const { renderApp } = await import("../frontend/js/dashboard.js");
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

// The tests say when a case has been on its way for long. The clock is one for all of them: the
// page keeps the timer of a message it showed, and stopping that on a clock set up anew would
// stop another.
mock.timers.enable({ apis: ["setTimeout"] });
beforeEach(() => mock.timers.runAll());

test("a case that comes is shown in the view that was asked for", async () => {
  lookAt("history");
  const tasks = server(TASKS_OF_1);

  goBackTo({ view: "open", caseId: 1 });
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

test("nothing is done for a user who signed out while a notification was marked read", async () => {
  lookAt("history");
  const read = server(READ);

  openNotificationOf(1);
  clearSession();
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
  clearSession();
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
