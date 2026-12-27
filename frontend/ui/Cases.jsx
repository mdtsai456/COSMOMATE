import { daysEnding, fromKey, taiwanDay, todayKey, WEEKDAYS } from "../js/dates.js";
import { studentLevel } from "../js/progress.js";
import { moodTrend } from "../js/report.js";
import { caseTitle, go, openOverlay, state } from "../js/store.js";
import { NewCaseDialog } from "./Assign.jsx";
import { Icon, Mood, Portrait } from "./parts.jsx";

/** Why a case should be looked at. The longer the list, the sooner. */
function concerns(c, today) {
  const moods = c.recent_moods;
  // Before a case began nobody could write in it, so a new one is not quiet yet.
  const latest = moods.map((m) => m.entry_date).sort().at(-1) ?? taiwanDay(c.created_at);
  const isQuietFor = (days) => latest < daysEnding(today, days)[0];
  const quiet = isQuietFor(14) ? "兩週" : isQuietFor(3) && "三天";
  return [
    c.overdue_count > 0 && { kind: "overdue", text: `近七天逾期 ${c.overdue_count} 個`, weight: 2 },
    moodTrend(moods, 7, today) === "down" && { kind: "down", text: "心情比上週低落", weight: 3 },
    quiet && { kind: "quiet", text: `${quiet}沒寫心情`, weight: 1 },
    c.unread_comment_count > 0 && { kind: "unread", text: `${c.unread_comment_count} 則新留言`, weight: 1 },
  ].filter(Boolean);
}

export const openNewCase = () => openOverlay((key) => <NewCaseDialog key={key} />);

function CaseCard({ item: { c, reasons }, today }) {
  const byDay = new Map(c.recent_moods.map((m) => [m.entry_date, m.mood]));
  return (
    <li>
      <button type="button" class="case-card" onClick={() => go("today", c.case_id)}>
        <Portrait level={studentLevel(c.student_done_count)} size={56} />
        <span class="case-words">
          <strong>{c.student_name}</strong>
          <small>
            {caseTitle(c)}，家長 {c.parent_name}
          </small>
          <span class="case-concerns">
            {reasons.map(({ kind, text }) => (
              <span key={kind} class={`concern is-${kind}`}>
                {text}
              </span>
            ))}
            {reasons.length === 0 && <span class="concern">一切如常</span>}
          </span>
        </span>
        <span class="case-day">
          <small>今天</small>
          <strong>{c.today_count ? `${c.today_done_count} / ${c.today_count}` : "—"}</strong>
        </span>
        <span class="case-moods" role="img" aria-label="最近七天的心情">
          {daysEnding(today, 7).map((day) => (
            <span key={day}>
              {byDay.has(day) ? <Mood mood={byDay.get(day)} size={26} /> : <i />}
              <small>{WEEKDAYS[fromKey(day).getDay()]}</small>
            </span>
          ))}
        </span>
      </button>
    </li>
  );
}

/** All cases of an expert, those that need them first. */
export function CasesView() {
  const today = todayKey();
  const weigh = (reasons) => reasons.reduce((sum, r) => sum + r.weight, 0);
  const items = state.session.cases
    .map((c) => ({ c, reasons: concerns(c, today) }))
    .sort((a, b) => weigh(b.reasons) - weigh(a.reasons) || b.c.overdue_count - a.c.overdue_count);
  // A student may have more than one case.
  const needing = new Set(items.filter((item) => item.reasons.length).map((item) => item.c.student_id)).size;
  return (
    <section class="cases">
      <header class="section-head">
        <div>
          <h1>{needing ? `${needing} 位學生需要你看一下` : "每位學生都一切如常"}</h1>
          <p>共 {items.length} 個 Case，需要留意的排在前面</p>
        </div>
        <button type="button" class="btn" onClick={openNewCase}>
          <Icon name="plus" />
          新增 Case
        </button>
      </header>
      <ul class="case-list">
        {items.map((item) => (
          <CaseCard key={item.c.case_id} item={item} today={today} />
        ))}
      </ul>
    </section>
  );
}
