import { useEffect, useState } from "preact/hooks";
import { api } from "../js/api.js";
import { dayLabel, deadlineInputValue, dueLabel, hasPassed, planDays, todayKey, WEEKDAYS } from "../js/dates.js";
import { change, closer, go, say, sendDraft, sending, set, state } from "../js/store.js";
import { Dialog, Form } from "./Dialog.jsx";
import { ErrorText, useDraft } from "./parts.jsx";

/** Monday first, as a plan counts them. */
const WEEK = [1, 2, 3, 4, 5, 6, 7];

/** When a task is due. One that is over already is most likely a slip, and still may be meant. */
export function DeadlineField({ label, value, onChange }) {
  const [today, tomorrow] = planDays(todayKey(), WEEK, 1);
  const usual = [today, tomorrow].map((day) => `${day} 18:00`).filter((time) => !hasPassed(time));
  return (
    <div>
      <label>
        {label}
        <input name="deadline" type="datetime-local" value={value} onInput={(e) => onChange(e.currentTarget.value)} />
        <small class="note is-late" role="status">
          {value && hasPassed(value) && "這個時間已經過了，任務會直接顯示為逾期。"}
        </small>
      </label>
      <div class="shortcuts" role="group" aria-label="常用的時間">
        {usual.map((time) => {
          const isChosen = value === deadlineInputValue(time);
          return (
            <button key={time} type="button" aria-pressed={isChosen}
              onClick={() => onChange(isChosen ? "" : deadlineInputValue(time))}>
              {dueLabel(time).text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Plan({ plan, onChange }) {
  const { start, weekdays, weeks, time } = plan;
  const days = start && weeks >= 1 && weeks <= 12 ? planDays(start, weekdays, weeks) : [];
  const late = time ? days.filter((day) => hasPassed(`${day} ${time}`)).length : 0;
  const field = (name, read = String) => ({
    value: plan[name],
    onInput: (e) => onChange({ [name]: read(e.currentTarget.value) }),
  });
  const press = (day) =>
    onChange({ weekdays: weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day] });
  return (
    <div class="plan">
      <fieldset class="weekdays">
        <legend>星期幾</legend>
        {WEEK.map((day) => (
          <button key={day} type="button" aria-pressed={weekdays.includes(day)}
            aria-label={`星期${WEEKDAYS[day % 7]}`} onClick={() => press(day)}>
            {WEEKDAYS[day % 7]}
          </button>
        ))}
      </fieldset>
      <label>
        開始日期
        <input type="date" required {...field("start")} />
      </label>
      <label>
        每次幾點前完成
        <input type="time" required {...field("time")} />
      </label>
      <label>
        持續幾週
        <input type="number" inputMode="numeric" min="1" max="12" required {...field("weeks", Number)} />
      </label>
      <label>
        每次多久
        <input required maxLength="40" placeholder="例如：30 分鐘" {...field("duration")} />
      </label>
      <p class="note" role="status">
        {!weekdays.length && "請至少選一天。"}
        {days.length > 0 &&
          `共 ${days.length} 次：${dayLabel(days[0])}開始，${dayLabel(days.at(-1))}結束，都在 ${time} 截止。`}
        {late > 0 && <span class="is-late">其中 {late} 次的時間已經過了，會直接顯示為逾期。</span>}
      </p>
    </div>
  );
}

/** One task, or a plan that repeats it over several weeks. What was filled in outlives the dialog. */
export function AssignDialog({ caseId }) {
  const path = `/cases/${caseId}/assignments`;
  const [task, write] = useDraft(path, {
    title: "",
    content: "",
    deadline: "",
    isPlan: false,
    // Null for today, whichever day that is by then.
    plan: { start: null, weekdays: [1, 3, 5], weeks: 4, time: "18:00", duration: "" },
  });
  const { title, content, deadline, isPlan } = task;
  const plan = { ...task.plan, start: task.plan.start ?? todayKey() };
  const fill = (part) => write({ ...task, ...part });
  const field = (name) => ({ name, value: task[name], onInput: (e) => fill({ [name]: e.currentTarget.value }) });
  const assign = async () => {
    const due = isPlan ? `${plan.start}T${plan.time}` : deadline;
    const close = closer();
    const { tasks } = await sendDraft(path, () =>
      api(path, {
        method: "POST",
        body: {
          tasks: [{ title, content, deadline: due || null }],
          recurring: isPlan
            ? { daily_duration: plan.duration, weekdays: plan.weekdays, weeks: plan.weeks }
            : null,
        },
      })
    );
    close();
    say(tasks.length > 1 ? `已指派「${title.trim()}」，共 ${tasks.length} 次` : `已指派「${title.trim()}」`, true);
  };
  return (
    <Dialog title="指派任務">
      <Form onSend={assign} action="指派" disabled={sending.has(path) || (isPlan && !plan.weekdays.length)}>
        <label>
          標題
          <input {...field("title")} required maxLength="200" placeholder="例如：專注力訓練" />
        </label>
        <label>
          內容（選填）
          <textarea {...field("content")} rows="3" maxLength="2000" placeholder="要做什麼、怎麼算完成" />
        </label>
        <div class="segments" role="group" aria-label="多久一次">
          <button type="button" aria-pressed={!isPlan} onClick={() => fill({ isPlan: false })}>
            只做一次
          </button>
          <button type="button" aria-pressed={isPlan} onClick={() => fill({ isPlan: true })}>
            每週重複
          </button>
        </div>
        {isPlan ? (
          <Plan plan={plan} onChange={(part) => fill({ plan: { ...task.plan, ...part } })} />
        ) : (
          <DeadlineField label="截止時間（選填）" value={deadline} onChange={(value) => fill({ deadline: value })} />
        )}
      </Form>
    </Dialog>
  );
}

export function NewCaseDialog() {
  const [people, setPeople] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all(["Student", "Parent"].map((role) => api(`/users?role=${role}`))).then(
      ([students, parents]) => setPeople({ students, parents }),
      (failure) => setError(failure.message)
    );
  }, []);
  const create = async ({ student_id, parent_id, case_name }) => {
    const mine = state.overlay;
    const made = await change(() =>
      api("/cases", {
        method: "POST",
        body: { student_id: Number(student_id), parent_id: Number(parent_id), case_name },
      })
    );
    // Something else was opened meanwhile, and is not to be taken away.
    if (state.overlay && state.overlay !== mine) return;
    // It is there now, whether or not it can be shown. `go` takes the step this had in the history.
    set({ overlay: null });
    await go("today", made.case_id);
  };
  const choice = (name, label, list) => (
    <label>
      {label}
      <select name={name} required>
        <option value="">{people ? `請選擇${label}` : "載入中…"}</option>
        {list?.map((u) => (
          <option key={u.user_id} value={u.user_id}>
            {u.display_name}（{u.username}）
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Dialog title="新增 Case">
      <p class="note">選好學生與家長，由你擔任這個 Case 的專家。帳號由管理者建立。</p>
      <ErrorText>{error}</ErrorText>
      <Form onSend={create} action="建立 Case" disabled={!people}>
        {choice("student_id", "學生", people?.students)}
        {choice("parent_id", "家長", people?.parents)}
        <label>
          Case 名稱（選填）
          <input name="case_name" maxLength="100" placeholder="例如：Case-S004" />
        </label>
      </Form>
    </Dialog>
  );
}
