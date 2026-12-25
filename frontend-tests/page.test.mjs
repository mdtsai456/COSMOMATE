/** Keeping the keyboard's place when the page is drawn again, with a page that only remembers. */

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

/** A page in which `held` has the keyboard. Drawing it again puts `drawn` in its place. */
function page(held, drawn) {
  let current = held;
  globalThis.document = {
    activeElement: held,
    querySelector: (address) => (address === `#${current?.id}` ? current : null),
  };
  return () => {
    current = drawn;
    globalThis.document.activeElement = null;
  };
}

const { keepingFocus } = await import("../frontend/js/page.js");

test("a field of text gets the keyboard back with its caret where it was", () => {
  const typedIn = { selectionStart: 4, selectionEnd: 4, selectionDirection: "none", scrollTop: 0 };
  const fresh = element("mood-note", { selectionStart: 0, selectionEnd: 0, scrollTop: 0 });
  const draw = page(element("mood-note", typedIn), fresh);

  keepingFocus(draw);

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

  keepingFocus(draw);

  const { selectionStart, selectionEnd, selectionDirection, scrollTop } = fresh;
  assert.deepEqual({ selectionStart, selectionEnd, selectionDirection, scrollTop }, selected);
});

test("an element without a caret only gets the keyboard back", () => {
  const noCaret = () => assert.fail("a caret was set where there is none");
  // A button has no caret at all; a field for a date answers null for it.
  for (const caret of [{}, { selectionStart: null, selectionEnd: null }]) {
    const fresh = element("assign-btn", { ...caret, setSelectionRange: noCaret });
    const draw = page(element("assign-btn", caret), fresh);

    keepingFocus(draw);

    assert.equal(document.activeElement, fresh);
    assert.equal("scrollTop" in fresh, false, "and is not scrolled");
  }
});

test("when the element is gone after drawing, the keyboard is left alone", () => {
  const draw = page(element("mood-note", { selectionStart: 4, selectionEnd: 4 }), null);

  keepingFocus(draw);

  assert.equal(document.activeElement, null);
});
