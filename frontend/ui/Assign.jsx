import { useEffect, useState } from "preact/hooks";
import { api } from "../js/api.js";
import { dayLabel, planDays, todayKey, WEEKDAYS } from "../js/dates.js";
import { change, closer, go, say, set, state } from "../js/store.js";
import { Dialog, Form } from "./Dialog.jsx";
import { ErrorText } from "./parts.jsx";

/** Monday first, as a plan counts them. */
const WEEK = [1, 2, 3, 4, 5, 6, 7];

function Plan({ plan, onChange }) {
  const { start, weekdays, weeks, time } = plan;
  const days = start && weeks >= 1 && weeks <= 12 ? planDays(start, weekdays, weeks) : [];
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
        {days.length
          ? `共 ${days.length} 次：${dayLabel(days[0])}開始，${dayLabel(days.at(-1))}結束，都在 ${time} 截止。`
          : "請至少選一天。"}
      </p>
    </div>
  );
}

/** One task, or a plan that repeats it over several weeks. */
export function AssignDialog({ caseId }) {
  const [isPlan, setIsPlan] = useState(false);
  const [plan, setPlan] = useState({ start: todayKey(), weekdays: [1, 3, 5], weeks: 4, time: "18:00", duration: "" });
  const assign = async ({ title, content, deadline }) => {
    const due = isPlan ? `${plan.start}T${plan.time}` : deadline;
    const close = closer();
    const { tasks } = await change(() =>
      api(`/cases/${caseId}/assignments`, {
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
      <Form onSend={assign} action="指派" disabled={isPlan && !plan.weekdays.length}>
        <label>
          標題
          <input name="title" required maxLength="200" placeholder="例如：專注力訓練" />
        </label>
        <label>
          內容（選填）
          <textarea name="content" rows="3" maxLength="2000" placeholder="要做什麼、怎麼算完成" />
        </label>
        <div class="segments" role="group" aria-label="多久一次">
          <button type="button" aria-pressed={!isPlan} onClick={() => setIsPlan(false)}>
            只做一次
          </button>
          <button type="button" aria-pressed={isPlan} onClick={() => setIsPlan(true)}>
            每週重複
          </button>
        </div>
        {isPlan ? (
          <Plan plan={plan} onChange={(part) => setPlan({ ...plan, ...part })} />
        ) : (
          <label>
            截止時間（選填）
            <input name="deadline" type="datetime-local" />
          </label>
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
