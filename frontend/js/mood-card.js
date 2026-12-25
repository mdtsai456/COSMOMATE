import { api, setError, submitOnce } from "./api.js";
import { changeMoods } from "./data.js";
import { daysEnding, shortDay, todayKey, WEEKDAYS } from "./dates.js";
import { escapeHtml } from "./html.js";
import { MOODS, moodImage, moodLabel } from "./moods.js";
import { state } from "./state.js";

const moodPicture = (mood) =>
  `<img src="${moodImage(mood)}" alt="${moodLabel(mood)}" width="36" height="36" />`;

/** Starts from what is saved, once per case and day, so rendering again keeps unsaved input. */
function startDraft(today) {
  const key = `${state.selectedCaseId}:${today}`;
  if (state.moodDraftKey === key) return;
  const saved = state.moods.find((m) => m.entry_date === today);
  state.moodDraftKey = key;
  state.moodPick = saved?.mood ?? null;
  state.moodNote = saved?.note ?? "";
}

function moodWeek() {
  const today = todayKey();
  const days = daysEnding(today, 7).map((key) => {
    const mood = state.moods.find((m) => m.entry_date === key)?.mood;
    return `
      <div class="mood-week-day${key === today ? " is-today" : ""}">
        <span>${WEEKDAYS[new Date(`${key}T00:00`).getDay()]}</span>
        ${mood ? moodPicture(mood) : `<span class="mood-week-empty" title="沒有紀錄"></span>`}
      </div>`;
  });
  return `<div class="mood-week" role="group" aria-label="最近七天的心情">${days.join("")}</div>`;
}

/** What the student fills in each day. */
function moodForm(today) {
  const picks = MOODS.map(
    (m) => `
      <button type="button" class="mood-pick" data-mood="${m.id}"
        aria-pressed="${state.moodPick === m.id}">
        <img src="${moodImage(m.id)}" alt="" width="64" height="64" />
        ${m.label}
      </button>`
  );
  return `
    <div class="mood-picks" role="group" aria-label="今天的心情">${picks.join("")}</div>
    <textarea class="mood-note" id="mood-note" maxlength="80" rows="2" aria-label="今天的一句話"
      placeholder="用一句話記下今天的感覺…">${escapeHtml(state.moodNote)}</textarea>
    <div class="mood-actions">
      <span class="note" id="mood-saved" role="status"></span>
      <button type="button" class="btn" id="mood-save" data-day="${today}">儲存今天的心情</button>
    </div>`;
}

/** What the parent and the expert read of today. */
function moodToday(saved) {
  if (!saved) return `<p class="empty">今天還沒有心情紀錄</p>`;
  return `<p class="mood-saved"><strong>${moodLabel(saved.mood)}</strong>${
    saved.note ? `　${escapeHtml(saved.note)}` : ""
  }</p>`;
}

export function moodCard() {
  const today = todayKey();
  startDraft(today);
  const recent = state.moods.filter((m) => m.entry_date !== today).slice(0, 3);
  const recentHtml = recent.map(
    (m) => `
      <li>
        ${moodPicture(m.mood)}
        <time datetime="${escapeHtml(m.entry_date)}">${shortDay(m.entry_date)}</time>
        <p>${escapeHtml(m.note || moodLabel(m.mood))}</p>
      </li>`
  );

  return `
    <article class="card mood-card">
      <h3 class="card-title">心情札記</h3>
      ${moodWeek()}
      ${
        state.user.role === "Student"
          ? moodForm(today)
          : moodToday(state.moods.find((m) => m.entry_date === today))
      }
      ${recent.length ? `<ul class="mood-recent" aria-label="前幾天的紀錄">${recentHtml.join("")}</ul>` : ""}
    </article>`;
}

export function bindMoodCard() {
  const picks = document.querySelectorAll("[data-mood]");
  picks.forEach((pick) => {
    pick.addEventListener("click", () => {
      state.moodPick = pick.dataset.mood;
      picks.forEach((el) => el.setAttribute("aria-pressed", el === pick));
    });
  });

  document.getElementById("mood-note")?.addEventListener("input", (e) => {
    state.moodNote = e.target.value;
  });

  const save = document.getElementById("mood-save");
  save?.addEventListener("click", () => {
    if (!state.moodPick) {
      setError("請先選一個心情");
      return;
    }
    submitOnce(save, async () => {
      const caseId = state.selectedCaseId;
      const saved = await api(`/cases/${caseId}/moods`, {
        method: "PUT",
        body: { mood: state.moodPick, note: state.moodNote, entry_date: save.dataset.day },
      });
      // The answer may arrive after the user went on to another case, or to a view without
      // the card.
      if (caseId !== state.selectedCaseId) return;
      changeMoods((moods) => [saved, ...moods.filter((m) => m.entry_date !== saved.entry_date)]);
      const week = document.querySelector(".mood-week");
      if (!week) return;
      week.outerHTML = moodWeek();
      document.getElementById("mood-saved").textContent = "已儲存";
    });
  });
}
