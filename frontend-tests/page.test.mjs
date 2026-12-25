/** What the user keeps when the page is drawn again, with a page that only remembers. */

import assert from "node:assert/strict";
import { test } from "node:test";

/** One element of the page: where its caret is, and what was asked of it. */
function element(id, caret = {}) {
  return {
    id,
    closest: (selector) => selector === "#app",
    focus() {
      globalThis.document.activeElement = this;
    },
    setSelectionRange(selectionStart, selectionEnd, selectionDirection) {
      Object.assign(this, { selectionStart, selectionEnd, selectionDirection });
    },
    ...caret,
  };
}

/**
 * A button without an id, as the task list has them: `own` are its data- attributes, and
 * `around` the data- attribute of the task or board it lies in.
 */
function button(own, around) {
  const [[kind, which]] = Object.entries(around);
  const outer = { getAttribute: () => which };
  return {
    ...element(""),
    getAttributeNames: () => ["type", "class", ...Object.keys(own)],
    getAttribute: (asked) => own[asked] ?? null,
    closest: (selector) => (selector === `[${kind}]` ? outer : selector === "#app" ? {} : null),
  };
}

/**
 * A page in which `held` has the keyboard. Drawing it again puts `drawn` in its place,
 * where it is found by `address`.
 */
function page(held, drawn, address = `#${held.id}`) {
  let current = held;
  globalThis.document = {
    activeElement: held,
    querySelector: (asked) => (asked === address ? current : null),
    querySelectorAll: () => [],
  };
  return () => {
    current = drawn;
    globalThis.document.activeElement = null;
  };
}

const { keepingInput } = await import("../frontend/js/page.js");

test("a field of text gets the keyboard back with its caret where it was", () => {
  const typedIn = { selectionStart: 4, selectionEnd: 4, selectionDirection: "none", scrollTop: 0 };
  const fresh = element("mood-note", { selectionStart: 0, selectionEnd: 0, scrollTop: 0 });
  const draw = page(element("mood-note", typedIn), fresh);

  keepingInput(draw);

  assert.equal(document.activeElement, fresh);
  assert.deepEqual([fresh.selectionStart, fresh.selectionEnd], [4, 4]);
});

test("a selection keeps its direction, and a long text stays scrolled to where it was", () => {
  const selected = {
    selectionStart: 2,
    selectionEnd: 6,
    selectionDirection: "backward",
    scrollTop: 264,
  };
  const fresh = element("mood-note", { selectionStart: 0, selectionEnd: 0, scrollTop: 0 });
  const draw = page(element("mood-note", selected), fresh);

  keepingInput(draw);

  const { selectionStart, selectionEnd, selectionDirection, scrollTop } = fresh;
  assert.deepEqual({ selectionStart, selectionEnd, selectionDirection, scrollTop }, selected);
});

test("an element without a caret only gets the keyboard back", () => {
  const noCaret = () => assert.fail("a caret was set where there is none");
  // A button has no caret at all; a field for a date answers null for it.
  for (const caret of [{}, { selectionStart: null, selectionEnd: null }]) {
    const fresh = element("assign-btn", { ...caret, setSelectionRange: noCaret });
    const draw = page(element("assign-btn", caret), fresh);

    keepingInput(draw);

    assert.equal(document.activeElement, fresh);
    assert.equal("scrollTop" in fresh, false, "and is not scrolled");
  }
});

test("when the element is gone after drawing, the keyboard is left alone", () => {
  const draw = page(element("mood-note", { selectionStart: 4, selectionEnd: 4 }), null);

  keepingInput(draw);

  assert.equal(document.activeElement, null);
});

test("a button without an id is found again by its action within its task or board", () => {
  const inTask = [{ "data-action": "complete" }, { "data-task-id": "7" }];
  const inBoard = [{ "data-action": "toggle-board" }, { "data-board": "done" }];
  // One of several alike in its task: the button under the third comment of a thread.
  const inThread = [{ "data-action": "reply", "data-comment-id": "3" }, { "data-task-id": "7" }];
  const addresses = new Map([
    [inTask, `[data-task-id="7"] [data-action="complete"]`],
    [inBoard, `[data-board="done"] [data-action="toggle-board"]`],
    [inThread, `[data-task-id="7"] [data-action="reply"][data-comment-id="3"]`],
  ]);
  for (const [[own, around], address] of addresses) {
    const fresh = button(own, around);
    const draw = page(button(own, around), fresh, address);

    keepingInput(draw);

    assert.equal(document.activeElement, fresh, address);
  }
});

test("what was typed into a form and not sent is there again after drawing", () => {
  const form = button({ "data-form": "comment" }, { "data-task-id": "7" });
  const field = (name, value, defaultValue = "") => ({
    ...element(""),
    form,
    name,
    value,
    defaultValue,
  });
  // A dialog's form has no address: what it holds is not looked for.
  const dialog = { ...element(""), getAttributeNames: () => ["class"] };
  dialog.elements = [{ ...element(""), form: dialog, name: "title", value: "不找" }];
  // A field left as it was drawn is not put back: it may be drawn from newer data.
  form.elements = [field("content", "寫到一半"), field("", "x"), field("title", "原樣", "原樣")];
  const fresh = field("content", "");
  const asked = [];
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [form, dialog],
    querySelector: (address) => {
      asked.push(address);
      return address === `[data-task-id="7"] [data-form="comment"] [name="content"]` ? fresh : null;
    },
  };

  keepingInput(() => {});

  assert.equal(fresh.value, "寫到一半");
  assert.equal(asked.length, 1, "only the field that was changed, with a name and an address");
});
