import { useState } from "preact/hooks";
import { api } from "../js/api.js";
import { dateKey, dayLabel, deadlineKey, taiwanTime, todayKey, WEEKDAYS } from "../js/dates.js";
import { moodLabel } from "../js/moods.js";
import { finishedOn } from "../js/progress.js";
import { dayRecords } from "../js/records.js";
import { change, closeOverlay, closer, currentCase, isStudent, me, openOverlay, state, taskOf } from "../js/store.js";
import { Dialog } from "./Dialog.jsx";
import { ErrorText, Icon, LongList, Mood, useRequest } from "./parts.jsx";
import { openTask } from "./Tasks.jsx";

/** How a finished task was off its day, if it was. */
function offDay(task) {
  const due = deadlineKey(task.deadline);
  const done = finishedOn(task);
  if (!due || due === done) return "";
  return due < done ? `，補做 ${dayLabel(due)}` : "，提早完成";
}

const Line = ({ kind, icon, task, children }) => (
  <li>
    <button type="button" class={`record-line is-${kind}`} onClick={() => openTask(task.task_id)}>
      <span class="record-mark">{icon && <Icon name={icon} />}</span>
      <span>
        {task.title}
        <small>{children}</small>
      </span>
    </button>
  </li>
);

/** What a student left undone can still be done, and is not held against them. */
const missedKind = () => (isStudent() ? "open" : "missed");

/** All that is known of one day. */
function Day({ record: { mood, done, missed, open, comments } }) {
  const isEmpty = !mood && ![done, missed, open, comments].some((list) => list.length);
  if (isEmpty) return <p class="note">這一天沒有紀錄。</p>;
  return (
    <>
      {mood && (
        <p class="record-mood">
          <Mood mood={mood.mood} size={40} />
          <span>
            <strong>{moodLabel(mood.mood)}</strong>
            {mood.note}
          </span>
        </p>
      )}
      <ul class="record-lines">
        {done.map((t) => (
          <Line key={t.task_id} kind="done" icon="check" task={t}>
            {taiwanTime(t.completed_at)} 完成{offDay(t)}
          </Line>
        ))}
        {missed.map((t) => (
          <Line key={t.task_id} kind={missedKind()} icon={isStudent() ? null : "close"} task={t}>
            {isStudent() ? "還沒做" : "沒有完成"}
          </Line>
        ))}
        {open.map((t) => (
          <Line key={t.task_id} kind="open" task={t}>
            {t.deadline.slice(11)} 截止
          </Line>
        ))}
        {comments.map((c) => (
          <Line key={`c${c.comment_id}`} kind="said" icon="comment" task={taskOf(c.task_id)}>
            {c.author_name}：{c.content}
          </Line>
        ))}
      </ul>
    </>
  );
}

const emptyDay = { mood: null, done: [], missed: [], open: [], comments: [] };

export const openDay = (day) =>
  openOverlay((key) => (
    <Dialog key={key} title={dayLabel(day)} light>
      <Day record={dayRecords(state.session).find((record) => record.day === day) ?? emptyDay} />
    </Dialog>
  ), state.session.case_id);

function ClearDialog({ caseId }) {
  const { busy, error, run } = useRequest();
  const clear = async () => {
    const path = `/cases/${caseId}/tasks`;
    const close = closer();
    if (await run(() => change(() => api(path, { method: "DELETE" })))) close();
  };
  return (
    <Dialog title="清空所有任務？" kind="dialog--narrow">
      <p>
        專家與家長指派的 {state.session.tasks.length} 個任務和它們的留言都會刪除，無法復原。心情與學生的等級會保留。
      </p>
      <ErrorText>{error}</ErrorText>
      <div class="form-actions">
        <button type="button" class="btn btn--quiet" onClick={closeOverlay}>
          取消
        </button>
        <button type="button" class="btn btn--danger" disabled={busy} onClick={clear}>
          全部刪除
        </button>
      </div>
    </Dialog>
  );
}

const openClear = () => {
  const { case_id } = state.session;
  openOverlay((key) => <ClearDialog key={key} caseId={case_id} />, case_id);
};

export function RecordsView() {
  const today = todayKey();
  const past = dayRecords(state.session, today).filter((record) => record.day <= today);
  return (
    <section class="records">
      <header class="section-head">
        <div>
          <h1>每天的紀錄</h1>
          <p>{isStudent() ? "你的" : `${currentCase().student_name}的`}心情、任務與留言，從最近的一天開始</p>
        </div>
        {me().role === "Expert" && state.session.tasks.length > 0 && (
          <button type="button" class="btn btn--quiet btn--small is-danger"
            onClick={openClear}>
            清空任務
          </button>
        )}
      </header>
      {past.length === 0 && <p class="card empty">還沒有任何紀錄</p>}
      <LongList class="record-days" items={past} size={14} unit="天">
        {(record) => (
          <li key={record.day}>
            <h2>
              {record.day === today ? "今天" : dayLabel(record.day)}
            </h2>
            <div class="card">
              <Day record={record} />
            </div>
          </li>
        )}
      </LongList>
    </section>
  );
}

/* ---- The calendar ---- */

/** What a day comes to: something was missed, something is still to do, or all of it is done. */
const markOf = ({ missed, open, done }) =>
  missed.length ? missedKind() : open.length ? "open" : done.length ? "done" : "";

const marks = () =>
  isStudent()
    ? { done: "都完成", open: "還有沒做的" }
    : { done: "都完成", missed: "有沒完成的", open: "還沒到期" };

export function CalendarCard() {
  const today = todayKey();
  const [month, setMonth] = useState(null);
  const [y, m] = (month ?? today.slice(0, 7)).split("-").map(Number);
  const move = (by) => setMonth(dateKey(new Date(y, m - 1 + by, 1)).slice(0, 7));
  const records = new Map(dayRecords(state.session, today).map((r) => [r.day, r]));
  const first = new Date(y, m - 1, 1);
  return (
    <article class="card calendar">
      <header class="cal-head">
        <h2 class="card-title">
          {y}年 {m}月
        </h2>
        <button type="button" class="icon-btn" aria-label="上一月" onClick={() => move(-1)}>
          <Icon name="back" />
        </button>
        <button type="button" class="icon-btn" aria-label="下一月" onClick={() => move(1)}>
          <Icon name="next" />
        </button>
      </header>
      <div class="cal-grid">
        {WEEKDAYS.map((name) => (
          <span key={name} class="cal-weekday">
            {name}
          </span>
        ))}
        {Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
          const key = dateKey(new Date(y, m - 1, i + 1));
          const record = records.get(key);
          const mark = record ? markOf(record) : "";
          const told = [record?.mood && moodLabel(record.mood.mood), marks()[mark]].filter(Boolean);
          return (
            <button key={key} type="button" class={`cal-day${mark && ` is-${mark}`}`}
              style={i ? undefined : { gridColumnStart: first.getDay() + 1 }}
              aria-current={key === today ? "date" : undefined}
              aria-label={`${dayLabel(key)}${told.length ? `：${told.join("，")}` : ""}`}
              disabled={!record} onClick={() => openDay(key)}>
              {i + 1}
              {record?.mood && <Mood mood={record.mood.mood} size={15} />}
            </button>
          );
        })}
      </div>
      <p class="cal-legend">
        {Object.entries(marks()).map(([mark, name]) => (
          <span key={mark} class={`is-${mark}`}>
            {name}
          </span>
        ))}
      </p>
    </article>
  );
}
