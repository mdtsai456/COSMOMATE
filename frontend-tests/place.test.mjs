/** Places in the browser's history, with a history and a storage that only remember. */

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const stored = new Map();
globalThis.localStorage = {
  getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: (key) => stored.delete(key),
};

let entries;
globalThis.history = {
  get state() {
    return entries.at(-1);
  },
  pushState: (place) => entries.push(place),
  replaceState: (place) => entries.splice(-1, 1, place),
  back: () => entries.pop(),
};

const { enterDialog, lastPlace, leaveDialog, recordPlace } = await import(
  "../frontend/js/place.js"
);
const { clearSession, state } = await import("../frontend/js/state.js");

beforeEach(() => {
  stored.clear();
  entries = [null];
  clearSession();
});

test("the first place fills the entry the page opened in; each later one adds an entry", () => {
  state.selectedCaseId = 1;
  recordPlace();
  assert.deepEqual(entries, [{ view: "open", caseId: 1 }]);

  recordPlace();
  assert.equal(entries.length, 1, "drawing the same place again adds nothing");

  state.view = "history";
  recordPlace();
  state.selectedCaseId = 2;
  recordPlace();
  assert.deepEqual(entries.slice(1), [
    { view: "history", caseId: 1 },
    { view: "history", caseId: 2 },
  ]);
});

test("a reload opens where the tab was; a new visit opens the case last looked at", () => {
  assert.deepEqual(lastPlace(), { view: "open", caseId: null });

  state.selectedCaseId = 3;
  state.view = "status";
  recordPlace();
  assert.deepEqual(lastPlace(), { view: "status", caseId: 3 });

  entries = [null];
  clearSession();
  assert.deepEqual(lastPlace(), { view: "open", caseId: 3 }, "signing out keeps the case");
});

test("a dialog is one step that goes when the dialog does, however it was closed", () => {
  state.selectedCaseId = 1;
  recordPlace();
  const place = { view: "open", caseId: 1 };

  enterDialog();
  assert.equal(entries.length, 2);
  entries.pop(); // Back: the browser leaves the step, and the dialog is then closed.
  leaveDialog();
  assert.deepEqual(entries, [place], "nothing more is left");

  enterDialog();
  leaveDialog(); // Cancelled.
  assert.deepEqual(entries, [place]);

  enterDialog();
  recordPlace(); // Saved: the page is drawn again in the same place.
  assert.deepEqual(entries, [place]);

  enterDialog();
  state.selectedCaseId = 2;
  recordPlace(); // Saved, and the page moved on: a new case was made.
  assert.deepEqual(entries, [place, { view: "open", caseId: 2 }]);
});
