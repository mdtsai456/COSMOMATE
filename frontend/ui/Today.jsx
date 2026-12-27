import { useState } from "preact/hooks";
import { dueLabel } from "../js/dates.js";
import { isDone, sortTasks, studentLevel, TASKS_PER_LEVEL, tasksToNextLevel } from "../js/progress.js";
import { currentCase, go, isStudent, openOverlay, state } from "../js/store.js";
import { AssignDialog } from "./Assign.jsx";
import { MoodCard } from "./Mood.jsx";
import { Icon, LongList, Moon, Portrait } from "./parts.jsx";
import { CalendarCard } from "./Records.jsx";
import { TaskRow } from "./Tasks.jsx";

/** What the day comes to, in words a person would say. */
function headline({ today }) {
  const left = today.filter((t) => !isDone(t)).length;
  if (!state.session.tasks.length) return "還沒有任務";
  if (!today.length) return "今天沒有任務";
  return left ? `今天還有 ${left} 個任務` : "今天的任務都完成了！";
}

function subline({ today, overdue, later }) {
  if (!state.session.tasks.length) {
    return isStudent() ? "專家或家長指派之後，會出現在這裡。" : "指派第一個任務，或一個每週重複的計畫。";
  }
  if (today.some((t) => !isDone(t))) return `已經完成 ${today.filter(isDone).length} 個，共 ${today.length} 個`;
  if (overdue.length) return isStudent() ? `有空的話，之前還有 ${overdue.length} 個可以補做` : `之前還有 ${overdue.length} 個沒有完成`;
  return later.length ? `下一個：${dueLabel(later[0].deadline).text}` : "";
}

/** The student's level: a companion for every five tasks. */
function Level() {
  const done = currentCase().student_done_count;
  const level = studentLevel(done);
  const left = tasksToNextLevel(done);
  const earned = TASKS_PER_LEVEL - (left ?? 0);
  return (
    <button type="button" class="level" onClick={() => go("achievements")}>
      <Portrait level={level} size={44} />
      <span>
        <strong>Level {level}</strong>
        <small>{left ? `再 ${left} 個任務升級` : "夥伴都到齊了"}</small>
      </span>
      <span class="level-steps" aria-hidden="true">
        {Array.from({ length: TASKS_PER_LEVEL }, (_, i) => (
          <i key={i} class={i < earned ? "is-earned" : undefined} />
        ))}
      </span>
    </button>
  );
}

const openAssign = () => {
  const { case_id } = state.session;
  openOverlay((key) => <AssignDialog key={key} caseId={case_id} />, case_id);
};

/** The night above the day's work: the moon grows as the day's tasks are done. */
function Hero({ sorted }) {
  const { today } = sorted;
  const done = today.filter(isDone).length;
  return (
    <section class="hero" aria-label="今天">
      <div class="sky" aria-hidden="true" />
      <div class="hero-words">
        <h1>
          {!isStudent() && <span>{currentCase().student_name}</span>}{" "}
          <span>{headline(sorted)}</span>
        </h1>
        <p>{subline(sorted)}</p>
        {isStudent() ? (
          <Level />
        ) : (
          <button type="button" class="btn btn--light" onClick={openAssign}>
            <Icon name="plus" />
            指派任務
          </button>
        )}
      </div>
      <div class="hero-moon" role="img" aria-label={today.length ? `今天完成 ${done} / ${today.length}` : "今天沒有任務"}>
        <Moon share={today.length ? done / today.length : 1} />
      </div>
    </section>
  );
}

/**
 * A list that holds little is open at first, and then as it was left: one more task must not close
 * it under someone's hands. What is long overdue must not bury the rest.
 */
function Board({ title, tasks, opensUpTo }) {
  const [isOpen, setOpen] = useState(tasks.length <= opensUpTo);
  const unread = isOpen ? 0 : tasks.reduce((n, t) => n + t.unread_comment_count, 0);
  return (
    <section class="board">
      <h2>
        <button type="button" class="board-toggle" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          {title}
          <span>{tasks.length}</span>
          {unread > 0 && <em>{unread} 則新留言</em>}
        </button>
      </h2>
      {isOpen && (
        <LongList class="task-list" items={tasks} unit="個">
          {(task) => <TaskRow key={task.task_id} task={task} />}
        </LongList>
      )}
    </section>
  );
}

export function TodayView() {
  const student = isStudent();
  const sorted = sortTasks(state.session.tasks);
  const { today, overdue, undated, later } = sorted;
  const isBare = ![today, overdue, undated, later].some((list) => list.length);
  return (
    <>
      <Hero sorted={sorted} />
      <div class={`columns${isBare ? " is-bare" : ""}`} key={state.session.case_id}>
        <div class="column">
          {today.length > 0 && (
            <section class="board">
              <header class="section-head">
                <h2>
                  今天
                  <span>
                    {today.filter(isDone).length} / {today.length}
                  </span>
                </h2>
              </header>
              <ul class="task-list">
                {today.map((task) => (
                  <TaskRow key={task.task_id} task={task} />
                ))}
              </ul>
            </section>
          )}
          <div class="boards">
            {overdue.length > 0 && (
              <Board key="overdue" title={student ? "之前還沒做的" : "逾期"} tasks={overdue} opensUpTo={3} />
            )}
            {undated.length > 0 && <Board key="undated" title="隨時可以做" tasks={undated} opensUpTo={5} />}
            {later.length > 0 && <Board key="later" title="之後" tasks={later} opensUpTo={3} />}
          </div>
        </div>
        <div class="column">
          <MoodCard />
          <CalendarCard />
        </div>
      </div>
    </>
  );
}
