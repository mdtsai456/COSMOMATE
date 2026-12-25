import { api, setError, submitOnce } from "./api.js";
import { changeTasks, loadNews, selectCase } from "./data.js";
import { todayKey } from "./dates.js";
import { escapeHtml } from "./html.js";
import { enterOverlay } from "./place.js";
import { closeComments, state } from "./state.js";

const ERROR = `<p class="error" role="alert" data-error></p>`;
const CANCEL = `<button type="button" class="btn btn--quiet" data-cancel>取消</button>`;

/**
 * The case the open dialog is about: the one that was selected when it was opened.
 * Null for a dialog that is about no case.
 */
let openedIn = null;

/**
 * Shows a dialog until it is cancelled or its work is done. It lies outside the page, so an
 * answer that draws the page again leaves it and what was typed in it alone.
 * The browser keeps the keyboard inside it and closes it on Escape; Back closes it too.
 * `ofCase` tells whether it is about the selected case.
 */
function openDialog(html, { kind = "", ofCase = true } = {}) {
  const slot = document.getElementById("modal-root");
  openedIn = ofCase ? state.selectedCaseId : null;
  slot.innerHTML = `<dialog class="modal ${kind}" aria-labelledby="modal-title">${html}</dialog>`;
  const dialog = slot.firstElementChild;
  const closed = () => dialog.remove();
  // Browsers from before 2022 know no <dialog>. There it is only shown and taken away.
  dialog.showModal ??= () => dialog.setAttribute("open", "");
  dialog.close ??= closed;

  dialog.addEventListener("click", (e) => {
    if (e.target.closest("[data-cancel]")) dialog.close();
  });
  dialog.addEventListener("close", closed);
  dialog.showModal();
  enterOverlay();
  return dialog;
}

/**
 * Closes a dialog whose work is done, at once: what is said next is said on the page.
 * The keyboard goes back to what opened it.
 */
function shut(dialog) {
  dialog.close();
  dialog.remove();
}

/**
 * Closes a dialog that is about another case than the selected one. A switch of case that was
 * on its way when the dialog was opened can end, or fail, under it.
 */
export function closeDialogOfAnotherCase() {
  const dialog = document.querySelector("#modal-root dialog");
  if (dialog && openedIn !== null && openedIn !== state.selectedCaseId) shut(dialog);
}

/** Signing out leaves no dialog over the login form. */
window.addEventListener("session-end", () => {
  document.getElementById("modal-root").replaceChildren();
});

/**
 * Asks before something is deleted for good, then runs `run`, which is given what closes it.
 * `more` is a second thing to choose, with an `action` and a `run` of its own.
 */
export function confirmDelete({ title, body, action, run, more }) {
  const dialog = openDialog(
    `<h2 id="modal-title">${title}</h2>
    <p>${escapeHtml(body)}</p>
    ${ERROR}
    <div class="form-actions">
      ${CANCEL}
      <button type="button" class="btn btn--danger" data-confirm>${action}</button>
      ${more ? `<button type="button" class="btn btn--danger" data-confirm-more>${more.action}</button>` : ""}
    </div>`,
    { kind: "modal--narrow" }
  );
  const close = () => shut(dialog);
  const bind = (name, act) =>
    dialog
      .querySelector(`[${name}]`)
      .addEventListener("click", (e) => submitOnce(e.target, () => act(close)));
  bind("data-confirm", run);
  if (more) bind("data-confirm-more", more.run);
}

export function openClearHistory(onSaved) {
  const caseId = state.selectedCaseId;
  confirmDelete({
    title: "清空這個 Case 的紀錄？",
    body: `專家與家長指派的 ${state.tasks.length} 筆任務和它們的留言都會刪除，無法復原。學生的等級會保留。`,
    action: "全部刪除",
    run: async (close) => {
      await api(`/cases/${caseId}/tasks`, { method: "DELETE" });
      // As with an assignment, the user may have gone on to another case meanwhile.
      if (caseId !== state.selectedCaseId) return close();
      closeComments();
      changeTasks(() => []);
      // Notifications went with the tasks, and the case now keeps what the student earned.
      await loadNews().catch(() => {});
      close();
      onSaved();
    },
  });
}

function userOptions(roleName, users) {
  const options = users.map(
    (u) => `<option value="${u.user_id}">${escapeHtml(u.display_name)}（${escapeHtml(u.username)}）</option>`
  );
  return `<option value="">請選擇${roleName}</option>${options.join("")}`;
}

/** A new case is about none of the cases there are, so it stays whichever of them is selected. */
export async function openNewCase(onSaved) {
  const dialog = openDialog(
    `
    <h2 id="modal-title">新增 Case</h2>
    <p>選好學生與家長，由你擔任本案的專家。</p>
    <form class="form">
      <label>Case 名稱（選填）
        <input name="case_name" maxlength="100" placeholder="例如：Case-S004" />
      </label>
      <label>學生
        <select name="student_id" required><option value="">載入中…</option></select>
      </label>
      <label>家長
        <select name="parent_id" required><option value="">載入中…</option></select>
      </label>
      ${ERROR}
      <div class="form-actions">
        ${CANCEL}
        <button type="submit" class="btn">建立 Case</button>
      </div>
    </form>`,
    { ofCase: false }
  );

  const form = dialog.querySelector("form");
  const { case_name, student_id, parent_id } = form.elements;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submitOnce(form.querySelector("[type=submit]"), async () => {
      const created = await api("/cases", {
        method: "POST",
        body: {
          student_id: Number(student_id.value),
          parent_id: Number(parent_id.value),
          case_name: case_name.value.trim() || null,
        },
      });
      // The case is there now, and the answer is the case as the list of cases holds it: it
      // goes first among them, as the newest. Whether or not its tasks come, the dialog has
      // done its work, and what fails from here on is told on the page.
      state.cases = [created, ...state.cases];
      try {
        await selectCase(created.case_id);
      } finally {
        shut(dialog);
        onSaved();
      }
    });
  });

  try {
    const [students, parents] = await Promise.all([
      api("/users?role=Student"),
      api("/users?role=Parent"),
    ]);
    student_id.innerHTML = userOptions("學生", students);
    parent_id.innerHTML = userOptions("家長", parents);
  } catch (err) {
    student_id.innerHTML = parent_id.innerHTML = `<option value="">載入失敗</option>`;
    // Cancelled meanwhile, the dialog has nobody left to tell.
    if (form.closest("dialog[open]")) setError(err.message, form);
  }
}

/**
 * One task with a deadline, or a plan that repeats it over several weeks.
 * `onSaved` is given the task to do first.
 */
export function openAssign(onSaved) {
  const caseId = state.selectedCaseId;
  const dialog = openDialog(`
    <h2 id="modal-title">指派任務</h2>
    <form class="form">
      <label>標題
        <input name="title" required maxlength="200" placeholder="例如：專注力訓練" />
      </label>
      <label>內容（選填）
        <textarea name="content" rows="3" maxlength="2000" placeholder="要做什麼、怎麼算完成"></textarea>
      </label>
      <label class="check">
        <input type="checkbox" name="recurring" />
        每週重複的計畫
      </label>
      <label data-for="once">截止時間（選填）
        <input name="deadline" type="datetime-local" />
      </label>
      <fieldset class="form-row" data-for="plan" hidden disabled>
        <label>開始日期
          <input name="start" type="date" value="${todayKey()}" required />
        </label>
        <label>每次多久
          <input name="daily_duration" required maxlength="40" placeholder="例如：30 分鐘" />
        </label>
        <label>每週幾次
          <input name="times_per_week" type="number" inputmode="numeric" min="1" max="7" value="3" required />
        </label>
        <label>持續幾週
          <input name="weeks" type="number" inputmode="numeric" min="1" max="12" value="4" required />
        </label>
        <p class="note" data-plan-total></p>
      </fieldset>
      ${ERROR}
      <div class="form-actions">
        ${CANCEL}
        <button type="submit" class="btn">指派</button>
      </div>
    </form>`);

  const form = dialog.querySelector("form");
  const { title, content, deadline, recurring, start, daily_duration, times_per_week, weeks } =
    form.elements;
  const once = form.querySelector("[data-for=once]");
  const plan = form.querySelector("[data-for=plan]");

  const describePlan = () => {
    const total = Number(times_per_week.value) * Number(weeks.value);
    once.hidden = recurring.checked;
    plan.hidden = plan.disabled = !recurring.checked;
    plan.querySelector("[data-plan-total]").textContent = total
      ? `會建立 ${total} 個任務，每個都在當天 18:00 截止。`
      : "";
  };
  form.addEventListener("input", describePlan);
  describePlan();

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submitOnce(form.querySelector("[type=submit]"), async () => {
      const due = recurring.checked ? start.value : deadline.value.replace("T", " ");
      const assigned = await api(`/cases/${caseId}/assignments`, {
        method: "POST",
        body: {
          tasks: [
            { title: title.value.trim(), content: content.value.trim() || null, deadline: due || null },
          ],
          recurring: recurring.checked
            ? {
                daily_duration: daily_duration.value.trim(),
                times_per_week: Number(times_per_week.value),
                weeks: Number(weeks.value),
              }
            : null,
        },
      });
      shut(dialog);
      // The answer may arrive after the user went on to another case, whose tasks these are not.
      if (assigned.case_id !== state.selectedCaseId) return;
      // Like every list of tasks, the new ones come newest first. A list that arrived while
      // the answer was on its way may hold them already.
      const added = new Set(assigned.tasks.map((t) => t.task_id));
      changeTasks((tasks) => [...assigned.tasks, ...tasks.filter((t) => !added.has(t.task_id))]);
      onSaved(assigned.tasks.at(-1));
    });
  });
}
