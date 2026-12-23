import { api, setError, submitOnce } from "./api.js";
import { loadCases, loadTasks, refreshUnread } from "./data.js";
import { escapeHtml } from "./html.js";
import { closeTaskPanels, state } from "./state.js";

/** Shows a dialog until it is cancelled or the page is rendered again. */
function openModal(html) {
  const slot = document.getElementById("modal-root");
  slot.innerHTML = `<div class="modal-backdrop">${html}</div>`;
  slot.firstElementChild.addEventListener("click", (e) => {
    if (e.target !== e.currentTarget && !e.target.closest("[data-cancel]")) return;
    slot.innerHTML = "";
    setError("");
  });
  return slot.querySelector(".modal");
}

function userOptions(role, users) {
  const options = users.map(
    (u) =>
      `<option value="${u.user_id}">${escapeHtml(u.display_name)}（${escapeHtml(
        u.username
      )} · id ${u.user_id}）</option>`
  );
  return `<option value="">請選擇 ${role}</option>${options.join("")}`;
}

export async function openNewCase(onSaved) {
  const modal = openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="new-case-title">
      <h3 id="new-case-title">新增 Case</h3>
      <p class="stat-sub">綁定一位 Student 與一位 Parent，本案 Expert 為你。</p>
      <form class="assign-form">
        <label>Case 名稱（選填）
          <input name="case_name" placeholder="例如：Case-S004" />
        </label>
        <label>Student
          <select name="student_id" required><option value="">載入中…</option></select>
        </label>
        <label>Parent
          <select name="parent_id" required><option value="">載入中…</option></select>
        </label>
        <div class="modal-actions">
          <button type="button" class="dash-ghost" data-cancel>取消</button>
          <button type="submit" class="dash-btn">建立 Case</button>
        </div>
      </form>
    </div>`);

  const form = modal.querySelector("form");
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
      state.selectedCaseId = created.case_id;
      await loadCases();
      onSaved();
    });
  });

  try {
    const [students, parents] = await Promise.all([
      api("/users?role=Student"),
      api("/users?role=Parent"),
    ]);
    student_id.innerHTML = userOptions("Student", students);
    parent_id.innerHTML = userOptions("Parent", parents);
  } catch (err) {
    student_id.innerHTML = parent_id.innerHTML = `<option value="">載入失敗</option>`;
    setError(err.message);
  }
}

export function openClearHistory(onSaved) {
  const modal = openModal(`
    <div class="modal modal--confirm" role="dialog" aria-modal="true" aria-labelledby="clear-history-title">
      <h3 id="clear-history-title">清空歷史紀錄？</h3>
      <p class="stat-sub">將永久刪除本案目前 ${state.tasks.length} 筆任務，包含專家與家長指派，無法復原。</p>
      <div class="modal-actions">
        <button type="button" class="dash-ghost" data-cancel>取消</button>
        <button type="button" class="dash-btn danger" id="clear-history-confirm">永久刪除</button>
      </div>
    </div>`);

  modal.querySelector("#clear-history-confirm").addEventListener("click", (e) => {
    submitOnce(e.target, async () => {
      await api(`/cases/${state.selectedCaseId}/tasks`, { method: "DELETE" });
      closeTaskPanels();
      await loadTasks();
      await refreshUnread();
      onSaved();
    });
  });
}

export function openAssign(label, onSaved) {
  const modal = openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="assign-title">
      <h3 id="assign-title">${label}：新增任務</h3>
      <form class="assign-form" id="assign-form">
        <label>標題
          <input name="title" required placeholder="例如：專注力訓練" />
        </label>
        <div class="row">
          <label>內容
            <textarea name="content" placeholder="說明（選填）"></textarea>
          </label>
          <label>
            <span id="deadline-caption">截止</span>
            <input name="deadline" placeholder="2026-08-20 18:00:00" />
          </label>
        </div>
        <label class="assign-check">
          <input type="checkbox" name="recurring" />
          週期性計畫
        </label>
        <fieldset class="recurring-fields" id="recurring-fields" hidden disabled>
          <div class="row row-3">
            <label>一天多久
              <input name="daily_duration" required placeholder="例如：30 分鐘" />
            </label>
            <label>一周幾次
              <input name="times_per_week" type="number" min="1" max="7" value="3" required />
            </label>
            <label>幾周
              <input name="weeks" type="number" min="1" max="12" value="4" required />
            </label>
          </div>
        </fieldset>
        <div class="modal-actions">
          <button type="button" class="dash-ghost" data-cancel>取消</button>
          <button type="submit" class="dash-btn">送出 ${label}</button>
        </div>
      </form>
    </div>`);

  const form = modal.querySelector("form");
  const { title, content, deadline, recurring, daily_duration, times_per_week, weeks } =
    form.elements;

  recurring.addEventListener("change", () => {
    const on = recurring.checked;
    const fields = modal.querySelector("#recurring-fields");
    fields.hidden = !on;
    fields.disabled = !on;
    modal.querySelector("#deadline-caption").textContent = on ? "開始日期（選填）" : "截止";
    deadline.placeholder = on ? "預設今天" : "2026-08-20 18:00:00";
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submitOnce(form.querySelector("[type=submit]"), async () => {
      await api(`/cases/${state.selectedCaseId}/assignments`, {
        method: "POST",
        body: {
          tasks: [
            {
              title: title.value.trim(),
              content: content.value.trim() || null,
              deadline: deadline.value.trim() || null,
            },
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
      await loadTasks();
      await refreshUnread();
      onSaved();
    });
  });
}
