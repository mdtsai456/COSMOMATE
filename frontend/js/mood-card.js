import { api, setError, submitOnce } from "./api.js";
import { changeMoods } from "./data.js";
import { daysEnding, shortDay, todayKey, WEEKDAYS } from "./dates.js";
import { escapeHtml } from "./html.js";
import { MOODS, moodImage, moodLabel } from "./moods.js";
import { state } from "./state.js";

const moodPicture = (mood) =>
  `<img src="${moodImage(mood)}" alt="${moodLabel(mood)}" width="36" height="36" />`;

const savedOn = (day) => state.moods.find((m) => m.entry_date === day);

/** The mood in the form: what the student changed, or else what is saved. */
function draftOf(day) {
  const { moodDraft, selectedCaseId: caseId } = state;
  if (moodDraft?.day === day && moodDraft.caseId === caseId) return moodDraft;
  const saved = savedOn(day);
  return { day, caseId, mood: saved?.mood ?? null, note: saved?.note ?? "" };
}

/** Whether the form holds something that is not saved, and how that reads beside the button. */
function saving(day) {
  const { mood, note } = draftOf(day);
  const saved = savedOn(day);
  const isChanged = mood !== (saved?.mood ?? null) || note.trim() !== (saved?.note ?? "");
  return { isChanged, text: isChanged ? "尚未儲存" : saved ? "已儲存" : "" };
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
  const draft = draftOf(today);
  const { isChanged, text } = saving(today);
  const picks = MOODS.map(
    (m) => `
      <button type="button" class="mood-pick" data-mood="${m.id}"
        aria-pressed="${draft.mood === m.id}">
        <img src="${moodImage(m.id)}" alt="" width="64" height="64" />
        ${m.label}
      </button>`
  );
  return `
    <div class="mood-picks" role="group" aria-label="今天的心情">${picks.join("")}</div>
    <textarea class="mood-note" id="mood-note" maxlength="80" rows="2" aria-label="今天的一句話"
      placeholder="用一句話記下今天的感覺…">${escapeHtml(draft.note)}</textarea>
    <div class="mood-actions">
      <span class="note" id="mood-saved" role="status">${text}</span>
      <button type="button" class="btn" id="mood-save" data-day="${today}"${isChanged ? "" : " disabled"}>儲存今天的心情</button>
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
          : moodToday(savedOn(today))
      }
      ${recent.length ? `<ul class="mood-recent" aria-label="前幾天的紀錄">${recentHtml.join("")}</ul>` : ""}
    </article>`;
}

/** Shows whether the form is saved. A view without the form has nothing to show it on. */
function paintSaving(day) {
  const save = document.getElementById("mood-save");
  if (!save) return;
  const { isChanged, text } = saving(day);
  save.disabled = !isChanged;
  // The same words again would be read out again.
  const status = document.getElementById("mood-saved");
  if (status.textContent !== text) status.textContent = text;
}

export function bindMoodCard() {
  const save = document.getElementById("mood-save");
  if (!save) return;
  // The day the form was drawn for. Midnight may pass while it is filled in.
  const { day } = save.dataset;
  const change = (part) => {
    state.moodDraft = { ...draftOf(day), ...part };
    paintSaving(day);
  };

  const picks = document.querySelectorAll("[data-mood]");
  picks.forEach((pick) => {
    pick.addEventListener("click", () => {
      change({ mood: pick.dataset.mood });
      picks.forEach((el) => el.setAttribute("aria-pressed", el === pick));
    });
  });
  document.getElementById("mood-note").addEventListener("input", (e) => {
    change({ note: e.target.value });
  });

  save.addEventListener("click", async () => {
    const draft = draftOf(day);
    const { caseId, mood, note } = draft;
    if (!mood) {
      setError("請先選一個心情");
      return;
    }
    await submitOnce(save, async () => {
      const saved = await api(`/cases/${caseId}/moods`, {
        method: "PUT",
        body: { mood, note, entry_date: day },
      });
      // What was changed while this was on its way is not saved yet.
      if (state.moodDraft === draft) state.moodDraft = null;
      // The answer may arrive after the user went on to another case, or to a view without
      // the card.
      if (caseId !== state.selectedCaseId) return;
      changeMoods((moods) => [saved, ...moods.filter((m) => m.entry_date !== saved.entry_date)]);
      const week = document.querySelector(".mood-week");
      if (week) week.outerHTML = moodWeek();
    });
    paintSaving(day);
  });
}
