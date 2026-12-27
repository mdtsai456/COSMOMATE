/** What happened day by day: the mood, the tasks and the comments of each. */

import { deadlineKey, hasPassed, taiwanDay } from "./dates.js";
import { finishedOn, isDone } from "./progress.js";

/** A day on which there is nothing. */
export const emptyDay = (day) => ({ day, mood: null, done: [], missed: [], open: [], comments: [] });

/**
 * The days on which there is anything, latest first, days to come among them. A finished task
 * belongs to the day it was done, and one that is not to the day it is due.
 */
export function dayRecords({ tasks, moods, comments }, now = new Date()) {
  const days = new Map();
  const on = (day) => {
    if (!days.has(day)) days.set(day, emptyDay(day));
    return days.get(day);
  };
  for (const mood of moods) on(mood.entry_date).mood = mood;
  for (const task of tasks) {
    const due = deadlineKey(task.deadline);
    if (isDone(task)) on(finishedOn(task)).done.push(task);
    else if (due) on(due)[hasPassed(task.deadline, now) ? "missed" : "open"].push(task);
  }
  for (const comment of comments) on(taiwanDay(comment.created_at)).comments.push(comment);
  for (const { done, missed, open } of days.values()) {
    done.sort((a, b) => a.completed_at.localeCompare(b.completed_at));
    for (const list of [missed, open]) list.sort((a, b) => a.deadline.localeCompare(b.deadline));
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}
