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
};

const { enterOverlay, lastPlace, recordPlace } = await import("../frontend/js/place.js");
const { clearSession, state } = await import("../frontend/js/state.js");

/** A case is where the user is once its tasks have come. */
const arrive = (caseId) => Object.assign(state, { selectedCaseId: caseId, tasksCaseId: caseId });

beforeEach(() => {
  stored.clear();
  entries = [null];
  clearSession();
});

test("the first place fills the entry the page opened in; each later one adds an entry", () => {
  arrive(1);
  recordPlace();
  assert.deepEqual(entries, [{ view: "open", caseId: 1 }]);

  recordPlace();
  assert.equal(entries.length, 1, "drawing the same place again adds nothing");

  state.view = "history";
  recordPlace();
  arrive(2);
  recordPlace();
  assert.deepEqual(entries.slice(1), [
    { view: "history", caseId: 1 },
    { view: "history", caseId: 2 },
  ]);
});

test("a reload opens where the tab was; a new visit opens the case last looked at", () => {
  assert.deepEqual(lastPlace(), { view: "open", caseId: null });

  arrive(3);
  state.view = "status";
  recordPlace();
  assert.deepEqual(lastPlace(), { view: "status", caseId: 3 });

  entries = [null];
  clearSession();
  assert.deepEqual(lastPlace(), { view: "open", caseId: 3 }, "signing out keeps the case");
});

test("an overlay is one step, which the next overlay or the next place takes over", () => {
  arrive(1);
  recordPlace();
  const place = { view: "open", caseId: 1 };
  const step = { ...place, overlay: true };

  enterOverlay();
  assert.deepEqual(entries, [place, step]);

  recordPlace(); // Saved: the page is drawn again in the same place.
  enterOverlay(); // The next one opens on the step left behind.
  assert.deepEqual(entries, [place, step]);

  arrive(2);
  recordPlace(); // The page moved on.
  assert.deepEqual(entries, [place, { view: "open", caseId: 2 }]);
});

test("an overlay still open when the page moves on keeps a step on top of the new place", () => {
  arrive(1);
  recordPlace();
  enterOverlay();

  // Another case arrives under a dialog that was opened while it was on its way.
  arrive(2);
  recordPlace(true);
  const arrived = { view: "open", caseId: 2 };
  assert.deepEqual(entries, [{ view: "open", caseId: 1 }, arrived, { ...arrived, overlay: true }]);

  recordPlace(true);
  assert.equal(entries.length, 3, "drawing the same place again under it adds nothing");
});

test("a case that is still on its way is no place yet", () => {
  arrive(1);
  recordPlace();

  // Selected, and the page is drawn again before its tasks have come.
  state.selectedCaseId = 2;
  recordPlace();
  assert.deepEqual(entries, [{ view: "open", caseId: 1 }]);
  assert.equal(stored.get("pcp_case"), "1", "nor is it the case last looked at");

  arrive(2);
  recordPlace();
  assert.deepEqual(entries.at(-1), { view: "open", caseId: 2 });
});
