import { api, setError, submitOnce } from "./api.js";
import { daysEnding, shortDay, todayKey, WEEKDAYS } from "./dates.js";
import { escapeHtml } from "./html.js";
import { MOODS, moodImage, moodLabel } from "./moods.js";
import { state } from "./state.js";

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
      <div class="mood-week-day${key === today ? " is-today" : ""}" title="${
        mood ? moodLabel(mood) : "尚未紀錄"
      }">
        <span>${WEEKDAYS[new Date(`${key}T00:00`).getDay()]}</span>
        ${
          mood
            ? `<img src="${moodImage(mood)}" alt="${moodLabel(mood)}" />`
            : `<span class="mood-week-empty" aria-hidden="true"></span>`
        }
      </div>`;
  });
  return `<div class="mood-week" aria-label="本週心情">${days.join("")}</div>`;
}

export function moodCard() {
  if (!state.selectedCaseId) {
    return `
      <article class="stat-card stat-card--mood">
        <div class="mood-head"><h3>心情札記</h3></div>
        <p class="mood-empty">請先選擇 Case</p>
      </article>`;
  }

  const today = todayKey();
  startDraft(today);
  const saved = state.moods.find((m) => m.entry_date === today);
  const recent = state.moods
    .filter((m) => m.entry_date !== today)
    .slice(0, 3);

  const picksHtml = state.user.role === "Student"
    ? `<div class="mood-picks">
        ${MOODS.map(
          (m) => `
          <button type="button" class="mood-pick${
            state.moodPick === m.id ? " active" : ""
          }" data-mood="${m.id}" aria-pressed="${
            state.moodPick === m.id ? "true" : "false"
          }" aria-label="${m.label}">
            <img src="${moodImage(m.id)}" alt="" />
            <small>${m.label}</small>
          </button>`
        ).join("")}
      </div>
      <textarea class="mood-note" id="mood-note" maxlength="80" rows="2" placeholder="用一句話記下今天的感覺…">${escapeHtml(
        state.moodNote
      )}</textarea>
      <div class="mood-actions">
        <button type="button" class="dash-btn" id="mood-save">紀錄</button>
      </div>`
    : saved
      ? `<p class="mood-saved"><strong>${escapeHtml(
          moodLabel(saved.mood)
        )}</strong>${
          saved.note ? ` · ${escapeHtml(saved.note)}` : ""
        }</p>`
      : `<p class="mood-empty">這天還沒有心情紀錄</p>`;

  const recentHtml = recent.length
    ? `<ul class="mood-recent" aria-label="最近紀錄">
        ${recent
          .map(
            (m) => `
          <li>
            <img src="${moodImage(m.mood)}" alt="${escapeHtml(
              moodLabel(m.mood)
            )}" />
            <time datetime="${escapeHtml(m.entry_date)}">${shortDay(
              m.entry_date
            )}</time>
            <p>${escapeHtml(m.note || moodLabel(m.mood))}</p>
          </li>`
          )
          .join("")}
      </ul>`
    : "";

  return `
    <article class="stat-card stat-card--mood">
      <div class="mood-head">
        <h3>心情札記</h3>
        <p class="mood-date">今天</p>
      </div>
      ${moodWeek()}
      ${picksHtml}
      ${recentHtml}
    </article>`;
}

export function bindMoodCard() {
  const picks = document.querySelectorAll("[data-mood]");
  picks.forEach((pick) => {
    pick.addEventListener("click", () => {
      state.moodPick = pick.dataset.mood;
      picks.forEach((el) => {
        el.classList.toggle("active", el === pick);
        el.setAttribute("aria-pressed", el === pick);
      });
    });
  });

  document.getElementById("mood-note")?.addEventListener("input", (e) => {
    state.moodNote = e.target.value;
  });

  const save = document.getElementById("mood-save");
  save?.addEventListener("click", async () => {
    if (!state.moodPick) {
      setError("請先選一個心情");
      return;
    }
    save.textContent = "儲存中…";
    await submitOnce(save, async () => {
      const saved = await api(`/cases/${state.selectedCaseId}/moods`, {
        method: "PUT",
        body: { mood: state.moodPick, note: state.moodNote, entry_date: todayKey() },
      });
      state.moods = [saved, ...state.moods.filter((m) => m.entry_date !== saved.entry_date)];
      document.querySelector(".mood-week").outerHTML = moodWeek();
    });
    save.textContent = "紀錄";
  });
}
