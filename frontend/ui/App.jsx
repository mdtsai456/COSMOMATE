import { useLayoutEffect } from "preact/hooks";
import { caseTitle, currentCase, go, me, openOverlay, state, VIEWS_OF } from "../js/store.js";
import { AccountDialog } from "./Account.jsx";
import { AchievementsView } from "./Achievements.jsx";
import { AdminView } from "./Admin.jsx";
import { CasesView, openNewCase } from "./Cases.jsx";
import { toggleNews, unreadNews } from "./News.jsx";
import { Badge, Icon } from "./parts.jsx";
import { RecordsView } from "./Records.jsx";
import { StatusView } from "./Status.jsx";
import { TodayView } from "./Today.jsx";

const VIEWS = {
  cases: { label: "總覽", View: CasesView },
  today: { label: "今天", View: TodayView },
  records: { label: "紀錄", View: RecordsView },
  status: { label: "狀態", View: StatusView },
  achievements: { label: "夥伴", View: AchievementsView },
  accounts: { label: "帳號", View: AdminView },
};

/** What someone with no case is told. Only an Expert can do something about it. */
const NO_CASE = {
  Student: { title: "還沒有任務", body: "專家為你建立 Case 之後，任務會出現在這裡。" },
  Parent: { title: "還沒有 Case", body: "專家為你和孩子建立 Case 之後，任務會出現在這裡。" },
  Expert: { title: "建立第一個 Case", body: "選好學生與家長，就能開始指派任務。" },
};

function NoCase() {
  const { title, body } = NO_CASE[me().role];
  return (
    <section class="no-case">
      <h1>{title}</h1>
      <p>{body}</p>
      {me().role === "Expert" && (
        <button type="button" class="btn" onClick={openNewCase}>
          新增 Case
        </button>
      )}
    </section>
  );
}

/** Which case the page is about. With only one there is nothing to choose. */
function CasePicker() {
  const { cases, case_id: selected } = state.session;
  if (cases.length < 2 || state.view === "cases") return null;
  /** Named after the student, and by the case where that would not tell them apart. */
  const nameOf = (c) => {
    if (me().role === "Student") return caseTitle(c);
    const isAlone = cases.filter((other) => other.student_name === c.student_name).length === 1;
    return isAlone ? c.student_name : `${c.student_name}（${caseTitle(c)}）`;
  };
  const pick = async ({ currentTarget: field }) => {
    const hasCome = await go(state.view, Number(field.value));
    // It shows what was picked, which is not what the page shows if that did not come.
    if (!hasCome && state.session) field.value = state.session.case_id;
  };
  return (
    <select class="select" aria-label="選擇 Case" value={selected}
      onChange={pick}>
      {cases.map((c) => (
        <option key={c.case_id} value={c.case_id}>
          {nameOf(c)}
        </option>
      ))}
    </select>
  );
}

function TopBar({ hasCase }) {
  const { role, display_name: name } = me();
  const isAdmin = role === "Admin";
  const unread = unreadNews().length;
  return (
    <header class="top">
      <svg class="logo" role="img" aria-label="COSMOMATE">
        <use href="#logo" />
      </svg>
      {hasCase && (
        <nav class="nav" aria-label="檢視">
          {VIEWS_OF[role].map((view) => (
            <button key={view} type="button" aria-current={state.view === view ? "page" : undefined}
              onClick={() => go(view)}>
              <Icon name={view} />
              {VIEWS[view].label}
            </button>
          ))}
        </nav>
      )}
      <div class="top-end">
        {hasCase && <CasePicker />}
        {!isAdmin && (
          <button type="button" class="icon-btn" aria-label={unread ? `通知，${unread} 則未讀` : "通知"} onClick={toggleNews}>
            <Icon name="bell" />
            <Badge count={unread} />
          </button>
        )}
        <button type="button" class="account" aria-label={`${name}的帳號`}
          onClick={() => openOverlay((key) => <AccountDialog key={key} />)}>
          <Icon name="person" />
          <span>{name}</span>
        </button>
      </div>
    </header>
  );
}

/** The page's name as it was built. The name of the tab goes back to it when the user signs out. */
const NAME = document.title;

/** Names the tab after what it shows, so that news is seen from another tab. */
function useTitle(label) {
  const unread = unreadNews().length;
  const title = `${unread ? `(${unread}) ` : ""}${label}・CosmoMate`;
  useLayoutEffect(() => {
    document.title = title;
  }, [title]);
  useLayoutEffect(() => () => (document.title = NAME), []);
}

export function App() {
  const isAdmin = me().role === "Admin";
  const hasCase = !isAdmin && Boolean(currentCase());
  const { label, View } = VIEWS[state.view];
  useTitle(label);
  return (
    <>
      <TopBar hasCase={hasCase} />
      {/* While another case is on its way, a press would be about the one that is left. */}
      <main class={`page${state.isSlow ? " is-slow" : ""}`} tabIndex={-1} inert={state.isSlow}>
        {hasCase || isAdmin ? <View key={state.view} /> : <NoCase />}
      </main>
      {state.overlay?.()}
    </>
  );
}
