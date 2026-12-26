import { useEffect, useRef } from "preact/hooks";
import { api } from "../js/api.js";
import { formatTime } from "../js/dates.js";
import { newsText } from "../js/news.js";
import { change, closeOverlay, go, openOverlay, say, state, taskOf } from "../js/store.js";
import { openTask } from "./Tasks.jsx";

/** An Admin is told of nothing. */
export const unreadNews = () => state.session.notifications?.filter((n) => !n.is_read) ?? [];

const read = (ids) =>
  change(() => api("/notifications/read", { method: "POST", body: ids ? { ids } : {} })).catch((error) =>
    say(error.message)
  );

/** Shows what a notification is about: its task, in its case. */
export async function openNews(news) {
  // The task is over the list of the day it is in, so closing it leaves the user somewhere useful.
  // Something opened while waiting is not to be taken away.
  if ((await go("today", news.case_id)) && !state.overlay && taskOf(news.task_id)) openTask(news.task_id);
  // Only now: while a change is on its way, no other case can be shown.
  if (state.session && !news.is_read) read([news.notification_id]);
}

/** Lies over the page. A press anywhere else closes it, as Escape and Back do. */
function NewsPanel() {
  const panel = useRef(null);
  const { notifications } = state.session;
  useEffect(() => {
    const opener = document.activeElement;
    panel.current.focus();
    const press = (e) => !panel.current.contains(e.target) && closeOverlay();
    const key = (e) => e.key === "Escape" && closeOverlay();
    // Not for the press that opened it.
    const soon = setTimeout(() => document.addEventListener("click", press));
    document.addEventListener("keydown", key);
    return () => {
      clearTimeout(soon);
      document.removeEventListener("click", press);
      document.removeEventListener("keydown", key);
      if (panel.current?.contains(document.activeElement)) opener.focus();
    };
  }, []);
  return (
    <section class="news" ref={panel} tabIndex={-1} aria-label="通知">
      <header>
        <h2>通知</h2>
        {unreadNews().length > 0 && (
          <button type="button" class="btn btn--quiet btn--small" onClick={() => read()}>
            全部已讀
          </button>
        )}
      </header>
      {notifications.length === 0 && <p class="empty">目前沒有通知</p>}
      <ul>
        {notifications.map((n) => {
          const { title, body } = newsText(n);
          return (
            <li key={n.notification_id}>
              <button type="button" class={n.is_read ? undefined : "is-unread"} onClick={() => openNews(n)}>
                <strong>{title}</strong>
                <span>{body}</span>
                <small>{formatTime(n.created_at)}</small>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export const toggleNews = () =>
  state.overlay ? closeOverlay() : openOverlay((key) => <NewsPanel key={key} />);
