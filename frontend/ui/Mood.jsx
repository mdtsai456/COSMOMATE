import { useRef, useState } from "preact/hooks";
import { api } from "../js/api.js";
import { dayLabel, daysEnding, fromKey, todayKey, WEEKDAYS } from "../js/dates.js";
import { MOODS, moodImage, moodLabel } from "../js/moods.js";
import { change, currentCase, drafts, isStudent, state } from "../js/store.js";
import { ErrorText, Mood, useRequest } from "./parts.jsx";

const moodOn = (day) => state.session.moods.find((m) => m.entry_date === day);

/** What the student writes of a day. A mood is kept as soon as it is picked, and the words by a button. */
function MoodForm({ day }) {
  const saved = moodOn(day);
  const savedNote = saved?.note ?? "";
  const path = `/cases/${state.session.case_id}/moods`;
  const about = `${path} ${day}`;
  const [, redraw] = useState(0);
  // Only what the student wrote here: a note saved on another device shows as it comes in.
  const note = drafts.get(about) ?? savedNote;
  const isChanged = note.trim() !== savedNote;
  const write = (text) => {
    if (text === savedNote) drafts.delete(about);
    else drafts.set(about, text);
    redraw((n) => n + 1);
  };
  const { busy, error, run } = useRequest();
  /** What was picked last. While one is being saved it waits, and is saved after it. */
  const next = useRef(null);
  const save = (mood) => {
    next.current = { mood, note, entry_date: day };
    run(async () => {
      while (next.current) {
        const body = next.current;
        next.current = null;
        try {
          await change(() => api(path, { method: "PUT", body }));
          if (drafts.get(about) === body.note) drafts.delete(about);
        } catch (failure) {
          if (!next.current) throw failure;
        }
      }
    });
  };
  return (
    <>
      <div class="mood-picks" role="group" aria-label="心情">
        {MOODS.map((m) => (
          <button key={m.id} type="button" class="mood-pick" aria-pressed={saved?.mood === m.id}
            onClick={() => save(m.id)}>
            <img src={moodImage(m.id)} alt="" width="46" height="46" />
            {m.label}
          </button>
        ))}
      </div>
      <textarea class="mood-note" data-unsaved={isChanged || undefined} maxLength="80" rows="2"
        aria-label="一句話" placeholder="用一句話記下感覺…" value={note}
        onInput={(e) => write(e.currentTarget.value)} />
      <ErrorText>{error}</ErrorText>
      <div class="mood-actions">
        <span class="note" role="status">
          {isChanged ? (saved ? "尚未儲存" : "選一個心情就會一起儲存") : saved ? "已儲存" : ""}
        </span>
        {isChanged && saved && (
          <button type="button" class="btn btn--small" disabled={busy} onClick={() => save(saved.mood)}>
            儲存這句話
          </button>
        )}
      </div>
    </>
  );
}

/** The last seven days. A student can go back to one of them, to write what was left out. */
export function MoodCard() {
  const today = todayKey();
  // Null for today, whichever day that is by now.
  const [{ chosen }, setChosen] = useState({ chosen: null });
  // The day the form was opened on. Midnight may pass while it is filled in.
  const opened = useRef(today);
  if (!document.querySelector("[data-unsaved]")) opened.current = today;
  const day = chosen ?? opened.current;
  const student = isStudent();
  const mood = moodOn(day);
  const title = day === today ? "今天的心情" : `${dayLabel(day)}的心情`;
  return (
    <article class="card mood-card">
      <h2 class="card-title">{student ? title : `${currentCase().student_name}的心情`}</h2>
      <div class="mood-week" role="group" aria-label="最近七天的心情">
        {daysEnding(today, 7).map((key) => {
          const known = moodOn(key);
          return (
            <button key={key} type="button" class="mood-day" aria-pressed={key === day}
              aria-label={`${dayLabel(key)}：${known ? moodLabel(known.mood) : "沒有紀錄"}`}
              onClick={() => {
                opened.current = today;
                setChosen({ chosen: key === today ? null : key });
              }}>
              <span>{key === today ? "今天" : WEEKDAYS[fromKey(key).getDay()]}</span>
              {known ? <Mood mood={known.mood} /> : <i />}
            </button>
          );
        })}
      </div>
      {student ? (
        <MoodForm key={`${state.session.case_id} ${day}`} day={day} />
      ) : (
        <p class="mood-said">
          {mood ? (
            <>
              <strong>{moodLabel(mood.mood)}</strong>
              {mood.note && `　${mood.note}`}
            </>
          ) : (
            `${day === today ? "今天" : dayLabel(day)}還沒有心情紀錄`
          )}
        </p>
      )}
    </article>
  );
}
