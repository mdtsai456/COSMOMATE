/** Where a message is shown and which case a dialog is about, with a page that only remembers. */

import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const TOAST_MS = 6000;

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { addEventListener() {} };
globalThis.history = { state: null, pushState() {} };

/** A line of the page that holds a message. */
const line = () => ({
  textContent: "",
  replaceChildren() {
    this.textContent = "";
  },
});

/** A button, on the page or in `within` a dialog. `press` does what a press was bound to. */
function button(within = null) {
  return {
    disabled: false,
    closest: (asked) =>
      asked === "dialog" || (asked === "dialog[open]" && within?.open) ? within : null,
    addEventListener(_type, pressed) {
      this.press = () => pressed({ target: this });
    },
  };
}

/**
 * The form of a dialog. A field is there as soon as it is asked for, empty and not ticked, and
 * `send` does what sending the form was bound to.
 */
function form(within) {
  const part = () => ({ hidden: false, disabled: false, querySelector: line });
  const field = (fields, name) => (fields[name] ??= { value: "", checked: false });
  return {
    elements: new Proxy({}, { get: field }),
    closest: (asked) => (asked === "dialog[open]" && within.open ? within : null),
    querySelector: (asked) => (asked === "[type=submit]" ? within.button : part()),
    addEventListener(type, bound) {
      if (type === "submit") this.send = () => bound({ preventDefault() {} });
    },
  };
}

/** A dialog with its line for errors, a form and one button. Taken away, it leaves `there`. */
function dialog(there) {
  const made = {
    open: false,
    error: line(),
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
    remove() {
      if (there.dialog === this) there.dialog = null;
    },
    addEventListener() {},
    querySelector: (asked) =>
      ({ "[data-error]": made.error, form: made.form })[asked] ?? made.button,
  };
  made.button = button(made);
  made.form = form(made);
  return made;
}

/**
 * The page: the line for messages that float over it, the login form's own line when `login`
 * is set, and the place for one dialog, which holds what was last written into it.
 */
function page({ login = false } = {}) {
  const there = { toast: line(), login: login ? line() : null, dialog: null };
  const root = {
    set innerHTML(_html) {
      there.dialog = dialog(there);
    },
    get firstElementChild() {
      return there.dialog;
    },
  };
  const opened = () => (there.dialog?.open ? there.dialog.error : null);
  globalThis.document = {
    getElementById: (id) => ({ toast: there.toast, "modal-root": root })[id],
    querySelector: (asked) =>
      ({
        "#app [data-error]": there.login,
        "#modal-root dialog": there.dialog,
        "dialog[open] [data-error]": opened(),
        "[data-error]": there.login ?? there.dialog?.error,
      })[asked] ?? null,
  };
  return there;
}

/** The page with a dialog open on it. */
function pageWithDialog() {
  const there = page();
  there.dialog = dialog(there);
  there.dialog.showModal();
  return there;
}

const { setError, submitOnce } = await import("../frontend/js/api.js");
const { closeDialogOfAnotherCase, confirmDelete, openAssign, openClearHistory, openNewCase } =
  await import("../frontend/js/modals.js");
const { clearSession, state } = await import("../frontend/js/state.js");

// A message on the page leaves by itself. The tests say when its time has passed. The clock is
// one for all of them: the page keeps the timer of its last message, and stopping that on a
// clock set up anew would stop another.
mock.timers.enable({ apis: ["setTimeout"] });

beforeEach(() => {
  clearSession();
  mock.timers.runAll();
});

test("a message about the page floats over it, and leaves by itself", () => {
  const there = page();

  setError("無法連線");
  mock.timers.tick(TOAST_MS - 1);
  assert.equal(there.toast.textContent, "無法連線");

  mock.timers.tick(1);
  assert.equal(there.toast.textContent, "");
});

test("a message that takes the place of another stays for its own time", () => {
  const there = page();

  setError("第一則");
  mock.timers.tick(TOAST_MS - 1);
  setError("第二則");
  mock.timers.tick(TOAST_MS - 1);

  assert.equal(there.toast.textContent, "第二則");
});

test("what was asked from within an open dialog is answered in that dialog, and stays", () => {
  const there = pageWithDialog();

  setError("請檢查輸入的內容", there.dialog.button);
  mock.timers.tick(TOAST_MS);

  assert.equal(there.dialog.error.textContent, "請檢查輸入的內容");
  assert.equal(there.toast.textContent, "");
});

test("an open dialog is not told what was asked on the page under it", () => {
  const there = pageWithDialog();

  setError("已完成的任務無法再修改", button());
  assert.equal(there.toast.textContent, "已完成的任務無法再修改");

  setError("找不到這個任務");
  assert.equal(there.toast.textContent, "找不到這個任務");
  assert.equal(there.dialog.error.textContent, "");
});

test("a dialog that closed before its answer came leaves the message to the page", () => {
  const there = pageWithDialog();
  const closed = there.dialog;
  closed.close();
  closed.remove();

  setError("找不到這個任務", closed.button);

  assert.equal(there.toast.textContent, "找不到這個任務");
  assert.equal(closed.error.textContent, "");
});

test("a request that fails after the user signed out is told to nobody", async () => {
  const there = page({ login: true });
  state.user = { role: "Expert" };

  await submitOnce(button(), async () => {
    clearSession();
    throw new Error("無法連線");
  });

  assert.equal(there.login.textContent, "");
  assert.equal(there.toast.textContent, "");
});

test("a login is answered in its form, where the message stays", () => {
  const there = page({ login: true });

  setError("帳號或密碼不正確");
  mock.timers.tick(TOAST_MS);

  assert.equal(there.login.textContent, "帳號或密碼不正確");
  assert.equal(there.toast.textContent, "");
});

test("a request that fails is told where its button is; the next try clears that", async () => {
  const there = pageWithDialog();
  const { button: inDialog, error } = there.dialog;
  setError("頁面上的另一件事");

  // What the request sees is kept for afterwards: failing in it would be taken for its answer.
  let heldBack;
  await submitOnce(inDialog, async () => {
    heldBack = inDialog.disabled;
    throw new Error("無法連線");
  });
  assert.equal(heldBack, true, "a second press waits for the answer");
  assert.equal(inDialog.disabled, false);
  assert.equal(error.textContent, "無法連線");

  let shownMeanwhile;
  await submitOnce(inDialog, async () => {
    shownMeanwhile = error.textContent;
  });
  assert.equal(shownMeanwhile, "");
  assert.equal(there.toast.textContent, "頁面上的另一件事", "what the page said is left alone");
});

/** Opens a dialog that asks before something is deleted. `run` is what confirming does. */
function ask(run = () => {}) {
  confirmDelete({ title: "刪除這個任務？", body: "無法復原。", action: "刪除任務", run });
}

test("a dialog stays while the case it was opened in is the selected one", () => {
  const there = page();
  state.selectedCaseId = 1;
  closeDialogOfAnotherCase(); // Nothing is open, and nothing happens.

  ask();
  closeDialogOfAnotherCase();

  assert.equal(there.dialog?.open, true);
});

test("a dialog about another case than the selected one is closed and taken away", () => {
  const there = page();
  state.selectedCaseId = 1;
  ask();
  const opened = there.dialog;

  state.selectedCaseId = 2;
  closeDialogOfAnotherCase();

  assert.equal(opened.open, false);
  assert.equal(there.dialog, null);
});

test("each dialog is about the case that was selected when it was opened", () => {
  const there = page();
  state.selectedCaseId = 1;
  ask();
  state.selectedCaseId = 2;
  closeDialogOfAnotherCase();

  ask(); // Opened in case 2, which is still the selected one.
  closeDialogOfAnotherCase();

  assert.equal(there.dialog?.open, true);
});

test("a dialog for a new case stays whichever case comes to be selected", async () => {
  const there = page();
  globalThis.fetch = async () => new Response("[]");
  state.selectedCaseId = 1;
  await openNewCase(() => {});
  const opened = there.dialog;
  opened.form.elements.case_name.value = "Case-S004";

  // A case that was on its way arrives under it, and the page is drawn again.
  state.selectedCaseId = 2;
  closeDialogOfAnotherCase();

  assert.equal(there.dialog, opened);
  assert.equal(opened.open, true);
  assert.equal(opened.form.elements.case_name.value, "Case-S004");
});

test("a case that was created is listed and closes its dialog, whatever comes after", async () => {
  const there = page();
  const asked = [];
  // The lists of users come. After the case is created, nothing does.
  globalThis.fetch = async (path, { method }) => {
    asked.push(`${method} ${path}`);
    if (method === "POST") return new Response(JSON.stringify({ case_id: 9 }));
    if (asked.includes("POST /cases")) throw new TypeError("Failed to fetch");
    return new Response("[]");
  };
  let drawn = 0;
  const known = { cases: [{ case_id: 1 }], selectedCaseId: 1, tasksCaseId: 1 };
  Object.assign(state, known, { tasks: [{ task_id: 3 }] });
  await openNewCase(() => (drawn += 1));
  const opened = there.dialog;

  opened.form.send();
  await answered(opened.button);

  assert.equal(asked.includes("POST /cases"), true);
  assert.deepEqual(state.cases, [{ case_id: 9 }, { case_id: 1 }], "the new case is listed first");
  assert.equal(asked.includes("GET /cases"), false, "without asking for the list again");
  assert.equal(state.selectedCaseId, 1, "and still shows the one whose tasks it has");
  assert.deepEqual(state.tasks, [{ task_id: 3 }]);
  assert.equal(there.dialog, null);
  assert.equal(drawn, 1);
  assert.equal(there.toast.textContent, "無法連線，請檢查網路後再試一次");
});

test("a dialog for a new case tells of the lists it did not get, unless cancelled", async () => {
  const there = page();
  let fail;
  globalThis.fetch = () => new Promise((_resolve, reject) => (fail = reject));

  const stayed = openNewCase(() => {});
  const open = there.dialog;
  fail(new TypeError("Failed to fetch"));
  await stayed;
  assert.equal(open.error.textContent, "無法連線，請檢查網路後再試一次");
  open.close();
  open.remove();

  const cancelled = openNewCase(() => {});
  const gone = there.dialog;
  gone.close();
  gone.remove();
  fail(new TypeError("Failed to fetch"));
  await cancelled;
  assert.equal(gone.error.textContent, "");
  assert.equal(there.toast.textContent, "");
});

test("clearing the records asks for the case the dialog was opened in", async () => {
  const there = page();
  const asked = [];
  globalThis.fetch = async (path, { method }) => {
    asked.push(`${method} ${path}`);
    return new Response(null, { status: 204 });
  };
  let drawn = 0;
  Object.assign(state, { selectedCaseId: 1, tasks: [{ task_id: 7 }] });
  openClearHistory(() => (drawn += 1));
  const opened = there.dialog;

  // A switch of case that failed puts the selection back under the open dialog.
  state.selectedCaseId = 2;
  await opened.button.press();

  assert.deepEqual(asked, ["DELETE /cases/1/tasks"]);
  assert.deepEqual(state.tasks, [{ task_id: 7 }], "the tasks on screen are another case's");
  assert.equal(drawn, 0);
  assert.equal(there.dialog, null);
});

/**
 * A server that answers an assignment with `tasks`, for the case the request names. What it was
 * asked is listed in what this returns.
 */
function assigning(tasks) {
  const asked = [];
  globalThis.fetch = async (path, { method, body }) => {
    asked.push({ sent: `${method} ${path}`, body: JSON.parse(body) });
    const case_id = Number(path.split("/")[2]);
    return new Response(JSON.stringify({ assignment_id: 1, case_id, tasks }));
  };
  return asked;
}

/** Waits until the request that a button started has been answered. */
async function answered(pressed) {
  for (let turn = 0; pressed.disabled; turn += 1) {
    assert.ok(turn < 100, "the request was never answered");
    await new Promise(setImmediate);
  }
}

test("an assignment is sent to the case its dialog was opened in", async () => {
  const there = page();
  const asked = assigning([{ task_id: 9 }]);
  const handedOn = [];
  Object.assign(state, { selectedCaseId: 1, tasks: [{ task_id: 3 }] });
  openAssign("Assign", (task) => handedOn.push(task));
  const opened = there.dialog;
  opened.form.elements.title.value = " 專注力訓練 ";

  // The selection changes under the open dialog, as when a switch of case fails.
  state.selectedCaseId = 2;
  opened.form.send();
  await answered(opened.button);

  assert.deepEqual(asked, [
    {
      sent: "POST /cases/1/assignments",
      body: { tasks: [{ title: "專注力訓練", content: null, deadline: null }], recurring: null },
    },
  ]);
  assert.deepEqual(state.tasks, [{ task_id: 3 }], "the tasks on screen are another case's");
  assert.deepEqual(handedOn, []);
  assert.equal(there.dialog, null);
});

test("what was assigned comes first on the page; the task to do first is handed on", async () => {
  const there = page();
  // Newest first, as every list of tasks. One of them arrived with a list meanwhile.
  assigning([{ task_id: 9 }, { task_id: 8 }]);
  const handedOn = [];
  Object.assign(state, { selectedCaseId: 1, tasks: [{ task_id: 8 }, { task_id: 3 }] });
  openAssign("Assign", (task) => handedOn.push(task));
  const opened = there.dialog;
  opened.form.elements.title.value = "專注力訓練";

  opened.form.send();
  await answered(opened.button);

  assert.deepEqual(state.tasks, [{ task_id: 9 }, { task_id: 8 }, { task_id: 3 }]);
  assert.deepEqual(handedOn, [{ task_id: 8 }]);
  assert.equal(there.dialog, null);
  assert.equal(there.toast.textContent, "");
});
