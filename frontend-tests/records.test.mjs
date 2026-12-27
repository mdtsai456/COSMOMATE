import assert from "node:assert/strict";
import test from "node:test";

import { newsText } from "../frontend/js/news.js";
import { dayRecords } from "../frontend/js/records.js";

test("each day holds its mood, its tasks and its comments, latest day first", () => {
  const done = { deadline: "2026-12-20 18:00", completed_at: "2026-12-21 17:00:00", is_done: 1 };
  const missed = { deadline: "2026-12-20 18:00", completed_at: null, is_done: 0 };
  const late = { deadline: "2026-12-24 08:00", completed_at: null, is_done: 0 };
  const open = { deadline: "2026-12-24 18:00", completed_at: null, is_done: 0 };
  const undated = { deadline: null, completed_at: null, is_done: 0 };
  const mood = { entry_date: "2026-12-20", mood: "sad" };
  const comment = { created_at: "2026-12-20 17:00:00" }; // After midnight in Taiwan.
  const days = dayRecords(
    { tasks: [done, missed, late, open, undated], moods: [mood], comments: [comment] },
    new Date("2026-12-24T12:00+08:00")
  );
  const none = { mood: null, done: [], missed: [], open: [], comments: [] };
  assert.deepEqual(days, [
    { ...none, day: "2026-12-24", missed: [late], open: [open] },
    { ...none, day: "2026-12-22", done: [done] },
    { ...none, day: "2026-12-21", comments: [comment] },
    { ...none, day: "2026-12-20", mood, missed: [missed] },
  ]);
});

test("news names who did what, and to how many tasks", () => {
  const news = { type: "task_assigned", actor_name: "專家 A", task_title: "散步", task_count: 1 };
  assert.deepEqual(newsText(news), { title: "專家 A指派了新任務", body: "「散步」" });
  assert.equal(newsText({ ...news, task_count: 12 }).body, "「散步」等 12 個任務");
  const due = { type: "task_due", task_title: "散步", deadline: "2026-12-24 18:00", task_count: 1 };
  assert.equal(newsText(due).title, "18:00 截止");
});
