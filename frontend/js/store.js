/**
 * What the page shows, and the only ways it changes. The server's answer to one question,
 * `/session`, is all there is to know; the page asks it again and again, and after every change.
 */

import { Fragment, h } from "preact";
import { api, send } from "./api.js";
import { CASE_KEY, firstCase, sessionPath } from "./kept.js";
import { isDone, studentLevel } from "./progress.js";

export const state = {
  /** The last answer. Null until the first one, and after signing out. */
  session: null,
  view: null,
  /** Draws what is open over the page, a dialog or the notifications; null when nothing is. */
  overlay: null,
  /** Another case was asked for, and is taking long enough to say so. */
  isSlow: false,
};

let draw = () => {};
export const whenChanged = (callback) => (draw = callback);

export function set(change) {
  Object.assign(state, change);
  draw();
}

/* ---- Asking the server ---- */

/** The case the page wants to show; null for whichever the server thinks best. */
let wanted = null;
/** Questions are numbered. An answer counts only if no later one, and no change, came before it. */
let asked = 0;
let settled = 0;
/** Changes on their way, of this login. What is answered meanwhile may or may not know of them. */
let changing = new Set();
/** Which answer the page has, so the server need not send it again. */
let known = { path: "", etag: "" };
/** The case that what is open over the page would change; null if it is about no certain one. */
let overlayCase = null;

/** Brings the page up to date. Tells whether the answer was used. */
export async function sync() {
  const turn = (asked += 1);
  const caseId = wanted;
  const path = sessionPath(caseId);
  const headers = known.path === path ? { "If-None-Match": known.etag } : {};
  const answer = await send(path, { headers });
  const session = answer.status === 304 ? state.session : await answer.json();
  if (turn <= settled || changing.size || caseId !== wanted) return false;
  settled = turn;
  if (state.session && session.user.user_id !== state.session.user.user_id) {
    // Someone else signed in, in another tab. Nothing here is about them.
    location.reload();
    return true;
  }
  if (session !== state.session) {
    // Asking for the case by its name gets the same answer from now on.
    wanted = session.case_id ?? null;
    known = { path: sessionPath(wanted), etag: answer.headers.get("etag") };
    dropDeadDrafts(session);
  }
  const before = state.session?.case_id && currentCase();
  const isTaken = before && !session.cases.some((c) => c.case_id === before.case_id);
  // Drawn even when nothing changed: a deadline may have passed, or midnight.
  const isOfAnother = overlayCase !== null && overlayCase !== session.case_id;
  set(isOfAnother ? { session, overlay: null } : { session });
  if (isTaken) {
    say(`${before.student_name}的 Case 已經交給其他專家`);
    remember("replaceState");
    // What is still open keeps its step.
    if (state.overlay) history.replaceState({ ...history.state, overlay: true }, "");
  }
  return true;
}

/** Runs a request that changes something, and then shows what the server makes of it. */
export async function change(request) {
  const ours = changing;
  const sent = request();
  ours.add(sent);
  try {
    return await sent;
  } finally {
    ours.delete(sent);
    if (ours === changing) {
      settled = asked;
      if (state.session) await sync().catch(() => {});
    }
    // Whoever sent it signed out. What came of it is nothing to who is here now, so it never ends.
    if (ours !== changing) await new Promise(() => {});
  }
}

/** Shows what a change will come to before the server has said so. What it says replaces this. */
function expect(session) {
  known = { path: "", etag: "" };
  set({ session: { ...state.session, ...session } });
}

/**
 * What was written and is not saved yet, by what it is about, which begins with "/cases/" and the
 * case. It outlives the form it is in.
 */
export const drafts = new Map();

/** What a change to a task is kept by. */
export const editOf = (caseId, taskId) => `/cases/${caseId}/edits/${taskId}`;

/** The change to a task that is being written now. */
let editing = null;

/**
 * Drops what nobody could go on with or call off: whatever is about a case that is another's by
 * now, and changes to tasks that are done or deleted. One that is being written stays until its
 * form is closed.
 */
function dropDeadDrafts({ case_id, cases, tasks = [] }) {
  const mine = new Set(cases.map((c) => String(c.case_id)));
  const open = new Set(tasks.filter((t) => !isDone(t)).map((t) => editOf(case_id, t.task_id)));
  for (const about of drafts.keys()) {
    const isDead = about.startsWith(editOf(case_id, "")) && !open.has(about) && about !== editing;
    if (isDead || !mine.has(about.split("/")[2])) drafts.delete(about);
  }
}

/** Keeps a change to a task for as long as its form is open. Returns what to call when it closes. */
export function holdEdit(about) {
  editing = about;
  return () => {
    editing = null;
    if (state.session) dropDeadDrafts(state.session);
  };
}

/** What was sent is a draft no more, unless it was written on meanwhile. */
export function dropDraft(about, sent) {
  if (drafts.get(about) !== sent) return;
  drafts.delete(about);
  // Whatever shows it may be another form by now than the one it was sent from.
  draw();
}

/** The drafts on their way to the server. A form that shows one of them must not send it again. */
export const sending = new Set();

/** Sends a draft by a request that changes something. What fails, or is written on meanwhile, stays. */
export async function sendDraft(about, request) {
  const sent = drafts.get(about);
  sending.add(about);
  try {
    const made = await change(request);
    dropDraft(about, sent);
    return made;
  } finally {
    sending.delete(about);
    draw();
  }
}

/** Forgets everything about whoever was signed in. */
export function forget() {
  drafts.clear();
  sending.clear();
  clearTimeout(slow);
  chosen += 1;
  wanted = null;
  settled = asked;
  changing = new Set();
  known = { path: "", etag: "" };
  Object.assign(state, { session: null, view: null, overlay: null, isSlow: false });
}

/* ---- Who, and about whom ---- */

export const me = () => state.session.user;
export const isStudent = () => me().role === "Student";

export const currentCase = () =>
  state.session.cases.find((c) => c.case_id === state.session.case_id);

export const taskOf = (taskId) => state.session.tasks.find((t) => t.task_id === taskId);

export const ROLE_NAMES = { Student: "學生", Parent: "家長", Expert: "專家", Admin: "管理者" };

export const caseTitle = (c) => c.case_name || `Case #${c.case_id}`;

/* ---- Where the user is ---- */

/** How long a case may take before the page shows that it waits for one. */
const SLOW_MS = 150;
let slow;
/** Choices of a case are numbered. Only the last one is waited for. */
let chosen = 0;

/** The views of each role, the one it opens with first. */
export const VIEWS_OF = {
  Student: ["today", "records", "achievements"],
  Parent: ["today", "records"],
  Expert: ["cases", "today", "records", "status"],
  Admin: ["accounts"],
};

const placeNow = () => ({ view: state.view, caseId: state.session.case_id ?? null });
const isHere = (place) =>
  place.view === state.view && place.caseId === (state.session.case_id ?? null);

/** The page says itself how far down it is: the browser would not wait for a case that is on its way. */
history.scrollRestoration = "manual";

/** Keeps with the place how far down the page is, for whoever comes back to it. */
const markPlace = () => history.replaceState({ ...history.state, top: scrollY }, "");
// Back and Forward leave a place without a word before, so it is kept whenever the page comes to rest.
let resting;
window.addEventListener("scroll", () => {
  clearTimeout(resting);
  resting = setTimeout(() => state.session && markPlace(), 150);
}, { passive: true });

/** Begins at a place, for the keyboard too if what it was on is gone. */
function arrive(top = 0) {
  scrollTo(0, top);
  if (document.activeElement === document.body) document.querySelector("main").focus({ preventScroll: true });
}

/** Shows the page where this tab was before a reload, or else where the user usually begins. */
export async function open() {
  const last = history.state;
  wanted = firstCase();
  // Only a change on its way could refuse the answer, and nobody is here yet to make one.
  await sync();
  const views = VIEWS_OF[me().role];
  set({ view: views.includes(last?.view) ? last.view : views[0] });
  remember("replaceState");
  scrollTo(0, last?.top ?? 0);
}

function remember(how) {
  const place = placeNow();
  if (place.caseId) localStorage.setItem(CASE_KEY, place.caseId);
  history[how](place, "");
}

/** Waits until the page has the case. Tells whether it is still the one that is wanted. */
async function show(caseId) {
  const turn = (chosen += 1);
  wanted = caseId;
  clearTimeout(slow);
  try {
    if (caseId === state.session.case_id) return true;
    slow = setTimeout(() => set({ isSlow: true }), SLOW_MS);
    // While a change is on its way no answer counts, so it is asked for again after that.
    while (turn === chosen && !(await sync())) await Promise.allSettled(changing);
    return turn === chosen && state.session.case_id === caseId;
  } catch (error) {
    if (turn !== chosen) return false;
    wanted = state.session.case_id ?? null;
    throw error;
  } finally {
    if (turn === chosen) {
      clearTimeout(slow);
      if (state.isSlow) set({ isSlow: false });
    }
  }
}

/** Goes to a view, of another case if one is given. The page stays as it is until that is here. */
export async function go(view, caseId = state.session.case_id) {
  const before = state.overlay;
  markPlace();
  try {
    if (!(await show(caseId))) return false;
  } catch (error) {
    say(error.message);
    return false;
  }
  const isNew = view !== state.view || history.state?.caseId !== (caseId ?? null);
  // What was open over the page had a step of its own in the history, which this place takes.
  const how = history.state?.overlay || !isNew ? "replaceState" : "pushState";
  set(state.overlay === before ? { view, overlay: null } : { view });
  remember(how);
  // What was opened while waiting stays, as a step on top of this place.
  if (state.overlay) history.pushState({ ...history.state, overlay: true }, "");
  if (isNew) arrive();
  return true;
}

/**
 * Something open over the page is a step on top of its place, so Back closes it. What would change
 * a case names it, and closes when the page comes to show another.
 */
export function openOverlay(render, ofCase = null) {
  overlayCase = ofCase;
  if (!history.state?.overlay) {
    markPlace();
    history.pushState({ ...history.state, overlay: true }, "");
  }
  // Named anew each time: another dialog is another element, not this one with other words.
  const key = Symbol();
  set({ overlay: () => h(Fragment, { key }, render()) });
}

export function closeOverlay() {
  if (!state.overlay) return;
  set({ overlay: null });
  if (history.state?.overlay) history.back();
}

/** Closes what is open now, once its work is done, and nothing that was opened in its place. */
export function closer() {
  const mine = state.overlay;
  return () => state.overlay === mine && closeOverlay();
}

/** The choice of a case that Back or Forward made last. */
let returning = 0;

window.addEventListener("popstate", async ({ state: place }) => {
  if (!state.session || !place) return;
  if (state.overlay) set({ overlay: null });
  // Forward to a dialog that was closed: there is nothing to open again.
  if (place.overlay) return history.back();
  // Someone else was signed in here before, and may have been where this user cannot go.
  if (!VIEWS_OF[me().role].includes(place.view)) return;
  if (isHere(place)) {
    // Back and then Forward before the case has come: it is not waited for any more. What else is
    // waited for stays, as this may only be a dialog that was closed.
    if (returning === chosen) show(place.caseId);
    return;
  }
  returning = chosen + 1;
  try {
    if (await show(place.caseId)) {
      set({ view: place.view });
      // Had the case before become another's, this step was given the view that was left.
      history.replaceState({ ...history.state, ...placeNow(), top: place.top }, "");
      arrive(place.top);
    }
  } catch (error) {
    say(error.message);
  }
});

/* ---- Telling the user ---- */

const SAID_MS = 6000;
let sayingTimer;

/**
 * Says something over the page for a few seconds. It lies outside of what is drawn again, and
 * shown anew it is above a dialog that is open.
 */
export function say(message, isGood = false) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.toggle("is-good", isGood);
  clearTimeout(sayingTimer);
  // Browsers from before 2024 may not know this. There it lies over the page alone.
  toast.hidePopover?.();
  if (!message) return;
  toast.showPopover?.();
  sayingTimer = setTimeout(() => (toast.textContent = ""), SAID_MS);
}

/* ---- What a student does ---- */

/** Finishes a task, or takes that back. Shown at once. Tells the new level it reached, if any. */
export async function finish(task, done = !isDone(task)) {
  const { student_id, student_done_count: before } = currentCase();
  const completed_at = done ? new Date().toISOString().slice(0, 19).replace("T", " ") : null;
  const shown = { ...task, completed_at, is_done: Number(done), isSending: true };
  const swap = (from, to, by) =>
    expect({
      tasks: state.session.tasks.map((t) => (t.task_id === from.task_id ? to : t)),
      cases: state.session.cases.map((c) =>
        c.student_id === student_id ? { ...c, student_done_count: c.student_done_count + by } : c
      ),
    });
  const by = done ? 1 : -1;
  swap(task, shown, by);
  try {
    await change(() =>
      api(`/tasks/${task.task_id}/complete`, { method: done ? "POST" : "DELETE" })
    );
    const level = studentLevel(before + by);
    return level > studentLevel(before) ? level : null;
  } catch (error) {
    // Without an answer from the server since, the page still shows what did not happen.
    if (state.session.tasks.includes(shown)) swap(shown, task, -by);
    say(error.message);
    return null;
  }
}
