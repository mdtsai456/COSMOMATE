/** The parts of the page that are built from the state, without a browser. */

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { calendarCard, moveMonth } = await import("../frontend/js/calendar.js");
const { commentPanel } = await import("../frontend/js/comments.js");
const { moodCard } = await import("../frontend/js/mood-card.js");
const { todayKey } = await import("../frontend/js/dates.js");
const { statusSection } = await import("../frontend/js/status.js");
const { clearSession, state } = await import("../frontend/js/state.js");

const comment = {
  comment_id: 1,
  parent_comment_id: null,
  author_role: "Expert",
  author_name: "專家 A",
  content: `<img src=x onerror="alert(1)">`,
  created_at: "2026-12-23 11:27:38",
  replies: [],
};

beforeEach(() => {
  clearSession();
  state.selectedCaseId = 1;
});

test("students can read comments but not write any", () => {
  state.comments = [comment];
  state.user = { role: "Student" };
  assert.match(commentPanel(), /僅供閱讀/);
  assert.doesNotMatch(commentPanel(), /<form|data-action="reply"/);

  state.user = { role: "Parent" };
  assert.match(commentPanel(), /<form/);
  assert.match(commentPanel(), /data-action="reply"/);
});

test("what people write is shown as text, never as HTML", () => {
  state.user = { role: "Parent" };
  state.comments = [comment];
  assert.doesNotMatch(commentPanel(), /<img/);
});

test("the calendar marks one-off and periodic deadlines, and its days with tasks can be pressed", () => {
  state.calendarMonth = new Date(2026, 1, 1);
  state.calendarDay = "2026-02-03";
  state.tasks = [
    { deadline: "2026-02-03", is_periodic: 0 },
    { deadline: "2026-02-04", is_periodic: 1 },
    { deadline: "2026-03-05", is_periodic: 0 },
  ];
  const html = calendarCard();
  assert.match(html, /2026年 2月/);
  const day = (kind, key, pressed, text) =>
    new RegExp(`<button type="button" class="cal-day ${kind}" data-day="${key}"\\s+aria-pressed="${pressed}">${text}</button>`);
  assert.match(html, day("has-deadline", "2026-02-03", true, `3<span class="sr-only">：任務截止</span>`));
  assert.match(html, day("has-periodic", "2026-02-04", false, `4<span class="sr-only">：週期任務</span>`));
  assert.match(html, /<div class="cal-day">5<\/div>/);
  assert.match(html, /<div class="cal-day">28<\/div>\s*<\/div>/);
});

test("the calendar moves across the end of a year", () => {
  state.calendarMonth = new Date(2026, 11, 1);
  moveMonth(1);
  assert.match(calendarCard(), /2027年 1月/);
});

test("an unsaved mood note survives rendering again, but not switching case", () => {
  state.user = { role: "Student" };
  state.moods = [{ entry_date: todayKey(), mood: "calm", note: "已儲存" }];
  assert.match(moodCard(), />已儲存<\/textarea>/);

  assert.match(moodCard(), /role="status">已儲存<\/span>[^]*id="mood-save"[^>]* disabled>/);

  state.moodDraft = { caseId: 1, day: todayKey(), mood: "calm", note: "打到一半" };
  assert.match(moodCard(), /role="status">尚未儲存<\/span>/);
  assert.doesNotMatch(moodCard(), / disabled>/);
  assert.match(moodCard(), />打到一半<\/textarea>/);

  state.selectedCaseId = 2;
  assert.match(moodCard(), />已儲存<\/textarea>/);
});

test("a day on which nothing was done has a bar, and a day without tasks has none", () => {
  state.cases = [{ case_id: 1, case_name: "Case", student_name: "學生" }];
  state.tasks = [{ deadline: `${todayKey()} 18:00`, is_done: 0 }];
  const bars = statusSection().match(/<rect [^>]*>/g);
  assert.equal(bars.length, 1);
  assert.match(bars[0], /height="3"/);
});
