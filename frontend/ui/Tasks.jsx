import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { api } from "../js/api.js";
import { deadlineInputValue, dueLabel, formatTime } from "../js/dates.js";
import { isDone } from "../js/progress.js";
import {
  change, closeOverlay, closer, currentCase, drafts, editOf, finish, holdEdit, isStudent, me, openOverlay, ROLE_NAMES,
  sendDraft, sending, state, taskOf,
} from "../js/store.js";
import { DeadlineField } from "./Assign.jsx";
import { Dialog, Form } from "./Dialog.jsx";
import { ErrorText, Icon, Portrait, Sparks, useDraft, useRequest } from "./parts.jsx";

const PICTURES = 9;

/** Spreads consecutive tasks over the pictures, and always gives a task the same one. */
const picture = (taskId) => `/img/task${((taskId * 17 + 31) % PICTURES) + 1}.webp`;

const LevelUp = ({ level }) => (
  <Dialog title={`升上 Level ${level}`} light kind="dialog--narrow level-up">
    <div class="level-up-picture">
      <Portrait level={level} size={168} />
      <Sparks />
    </div>
    <p>一位新夥伴加入了你的星球。</p>
    <button type="button" class="btn btn--wide" onClick={closeOverlay}>
      太好了
    </button>
  </Dialog>
);

/** The task finished last on this page: the one to make something of. */
let latest = null;

/** Finishes a task with one press, and takes that back with another. */
function FinishButton({ task }) {
  const done = isDone(task);
  const id = `finish-${task.task_id}`;
  const press = async () => {
    // A second press on the way would take back what the first one did.
    if (task.isSending) return;
    latest = done ? null : task.task_id;
    const finished = finish(task, !done);
    // In another list by now, it is another button, and the keyboard goes along.
    if (document.activeElement === document.body) document.getElementById(id)?.focus();
    const level = await finished;
    if (level) openOverlay((key) => <LevelUp key={key} level={level} />);
  };
  return (
    <button
      type="button"
      id={id}
      class={`finish${done ? " is-done" : ""}`}
      aria-label={`${done ? "復原" : "完成"}「${task.title}」`}
      aria-disabled={task.isSending}
      onClick={press}
      // Held down, Enter would finish the task and take it back, over and over.
      onKeyDown={(e) => e.repeat && e.key === "Enter" && e.preventDefault()}
    >
      <Icon name="check" />
      <span>{done ? "已完成" : "完成"}</span>
      {done && latest === task.task_id && <Sparks />}
    </button>
  );
}

function Due({ task }) {
  if (isDone(task)) return <span>{formatTime(task.completed_at)} 完成</span>;
  if (!task.deadline) return null;
  const { text, state: urgency } = dueLabel(task.deadline);
  return <span class={`due${urgency && ` is-${urgency}`}`}>{text} 截止</span>;
}

/** A task in a list. Pressing it opens all there is to know of it. */
export function TaskRow({ task }) {
  const student = isStudent();
  const { comment_count: comments, unread_comment_count: unread } = task;
  return (
    <li class={`task-row${isDone(task) ? " is-done" : ""}`}>
      <button type="button" class="task-open" onClick={() => openTask(task.task_id)}>
        <img src={picture(task.task_id)} alt="" width="44" height="44" />
        <span class="task-words">
          <strong>{task.title}</strong>
          {task.content && <span class="task-content">{task.content}</span>}
          <span class="task-meta">
            <Due task={task} />
            {!student && <span>{task.assigned_by_name}指派</span>}
            {comments > 0 && (
              <span class={`task-comments${unread ? " is-unread" : ""}`}>
                <Icon name="comment" />
                {unread ? `${unread} 則新留言` : `${comments} 則留言`}
              </span>
            )}
          </span>
        </span>
      </button>
      {student && <FinishButton task={task} />}
    </li>
  );
}

/* ---- All there is to know of one task ---- */

export const openTask = (taskId) =>
  openOverlay((key) => <TaskDialog key={key} taskId={taskId} />, state.session.case_id);

function Comment({ comment, onReply, children }) {
  return (
    <li class="comment">
      <p class="comment-head">
        <strong>{comment.author_name}</strong>
        <span class="tag">{ROLE_NAMES[comment.author_role]}</span>
        <small>{formatTime(comment.created_at)}</small>
      </p>
      <p class="comment-text">{comment.content}</p>
      {onReply && (
        <button type="button" class="link" onClick={onReply}>
          回覆
        </button>
      )}
      {children}
    </li>
  );
}

/** Only comments that answer none can be answered. Students read them, and do not write. */
function Comments({ task }) {
  const path = `/tasks/${task.task_id}/comments`;
  const all = state.session.comments.filter((c) => c.task_id === task.task_id);
  /** Each answer is a draft of its own. One that was begun is gone on with. */
  const about = (id) => `/cases/${state.session.case_id}/comments/${task.task_id} ${id ?? ""}`;
  const [answering, setAnswering] = useState(
    () => all.find((c) => drafts.has(about(c.comment_id)))?.comment_id ?? null
  );
  const draft = about(answering);
  const [written, write] = useDraft(draft, "");
  const thread = useRef(null);
  useEffect(() => {
    if (answering) thread.current.querySelector("textarea").focus();
    // The answer's box is gone, and the keyboard with it.
    else if (document.activeElement === document.body) thread.current.focus();
  }, [answering]);
  const canWrite = !isStudent();
  const send = async ({ content }) => {
    if (!content.trim()) throw new Error("請先寫下留言");
    await sendDraft(draft, () =>
      api(path, {
        method: "POST",
        body: { content, parent_comment_id: answering },
      })
    );
    // What was written on while it was sent stays.
    if (!drafts.has(draft)) setAnswering((now) => (now === answering ? null : now));
  };
  const callOff = () => {
    drafts.delete(draft);
    setAnswering(null);
  };
  const box = (label, onCancel = null) => (
    <Form key={label} onSend={send} action="送出" onCancel={onCancel} disabled={sending.has(draft)} small>
      <textarea name="content" rows="2" required maxLength="2000" aria-label={label} placeholder={label}
        value={written} onInput={(e) => write(e.currentTarget.value)} />
    </Form>
  );
  return (
    <section class="thread" aria-label="留言" tabIndex={-1} ref={thread}>
      <h3>留言</h3>
      {all.length === 0 && <p class="note">還沒有留言。</p>}
      <ul>
        {all.filter((c) => !c.parent_comment_id).map((c) => (
          <Comment key={c.comment_id} comment={c}
            onReply={canWrite && answering !== c.comment_id && (() => setAnswering(c.comment_id))}>
            <ul>
              {all.filter((r) => r.parent_comment_id === c.comment_id).map((r) => (
                <Comment key={r.comment_id} comment={r} />
              ))}
            </ul>
            {answering === c.comment_id && box("回覆這則留言", callOff)}
          </Comment>
        ))}
      </ul>
      {canWrite && !answering && box("寫下留言，專家、家長與學生都讀得到")}
    </section>
  );
}

function EditTask({ task, onDone }) {
  const about = editOf(state.session.case_id, task.task_id);
  useLayoutEffect(() => holdEdit(about), [about]);
  const was = { title: task.title, content: task.content ?? "", deadline: deadlineInputValue(task.deadline) };
  // Only what was changed here: what is changed elsewhere shows as it comes in.
  const [changed, write] = useDraft(about, {});
  const now = { ...was, ...changed };
  const fill = (part) =>
    write(Object.fromEntries(Object.entries({ ...changed, ...part }).filter(([name, value]) => value !== was[name])));
  const field = (name) => ({ name, value: now[name], onInput: (e) => fill({ [name]: e.currentTarget.value }) });
  const save = async () => {
    if (drafts.has(about)) await sendDraft(about, () => api(`/tasks/${task.task_id}`, { method: "PATCH", body: changed }));
    // What was written on while it was sent stays.
    if (!drafts.has(about)) onDone();
  };
  const callOff = () => {
    drafts.delete(about);
    onDone();
  };
  return (
    <Form onSend={save} action="儲存" onCancel={callOff} disabled={sending.has(about) || isDone(task)}>
      <label>
        標題
        <input {...field("title")} required maxLength="200" />
      </label>
      <label>
        內容
        <textarea {...field("content")} rows="3" maxLength="2100" />
      </label>
      <DeadlineField label="截止時間" value={now.deadline} onChange={(deadline) => fill({ deadline })} />
      {isDone(task) && <ErrorText>這個任務剛剛完成了，無法再修改。你寫的內容會留到關閉這個視窗為止。</ErrorText>}
    </Form>
  );
}

function DeleteTask({ task, onCancel }) {
  const { busy, error, run } = useRequest();
  const rest = state.session.tasks.filter(
    (t) => t.assignment_id === task.assignment_id && !isDone(t)
  ).length;
  const isPlan = Boolean(task.is_periodic) && rest > 1;
  const remove = (path) => async () => {
    const close = closer();
    if (await run(() => change(() => api(path, { method: "DELETE" })))) close();
  };
  return (
    <>
      <p>
        {isPlan
          ? `「${task.title}」還有 ${rest} 次沒有完成。任務和留言刪除後無法復原，已經完成的會保留。`
          : `「${task.title}」和它的留言會一併刪除，無法復原。`}
      </p>
      <ErrorText>{error}</ErrorText>
      <div class="form-actions">
        <button type="button" class="btn btn--quiet" onClick={onCancel}>
          取消
        </button>
        <button type="button" class="btn btn--danger" aria-disabled={busy} onClick={remove(`/tasks/${task.task_id}`)}>
          {isPlan ? "只刪這一次" : "刪除任務"}
        </button>
        {isPlan && (
          <button type="button" class="btn btn--danger" aria-disabled={busy}
            onClick={remove(`/cases/${state.session.case_id}/assignments/${task.assignment_id}`)}>
            刪除剩下的 {rest} 次
          </button>
        )}
      </div>
    </>
  );
}

function TaskDialog({ taskId }) {
  const [doing, setDoing] = useState("reading");
  const task = taskOf(taskId);
  // Kept for its last words, in case someone else deletes it while it is read.
  const last = useRef(task);
  last.current = task ?? last.current;
  const unread = task?.unread_comment_count;
  useEffect(() => {
    // What fails is tried again when there are more.
    if (unread) change(() => api(`/tasks/${taskId}/comments/read`, { method: "POST" })).catch(() => {});
  }, [unread]);

  if (!task) {
    return (
      <Dialog title={last.current?.title ?? "任務"} light kind="dialog--narrow">
        <p>這個任務已經被刪除了。</p>
      </Dialog>
    );
  }
  const read = () => setDoing("reading");
  // Each is a dialog of its own, so the keyboard begins at its top.
  if (doing === "editing") {
    return (
      <Dialog key="editing" title="編輯任務">
        <EditTask task={task} onDone={read} />
      </Dialog>
    );
  }
  if (doing === "deleting") {
    return (
      <Dialog key="deleting" title="刪除任務？" kind="dialog--narrow">
        <DeleteTask task={task} onCancel={read} />
      </Dialog>
    );
  }
  // What the parent did not assign is the expert's, also when it was another expert at the time.
  const { parent_id, expert_id } = currentCase();
  const isMine = me().user_id === (task.assigned_by === parent_id ? parent_id : expert_id);
  return (
    <Dialog title={task.title} light={isStudent()}>
      <p class="task-meta">
        <Due task={task} />
        <span>
          {task.assigned_by_name}（{ROLE_NAMES[task.assigned_by_role]}）指派
        </span>
        {Boolean(task.is_periodic) && <span class="tag">每週計畫</span>}
      </p>
      {task.content && <p class="task-text">{task.content}</p>}
      {isStudent() && <FinishButton task={task} />}
      {isMine && !isDone(task) && (
        <div class="task-tools">
          <button type="button" class="btn btn--quiet btn--small" onClick={() => setDoing("editing")}>
            編輯
          </button>
          <button type="button" class="btn btn--quiet btn--small is-danger" onClick={() => setDoing("deleting")}>
            刪除
          </button>
        </div>
      )}
      <Comments task={task} />
    </Dialog>
  );
}
