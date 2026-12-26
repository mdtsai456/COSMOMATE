import { levelImage, MAX_LEVEL, studentLevel, TASKS_PER_LEVEL, tasksToNextLevel } from "../js/progress.js";
import { currentCase } from "../js/store.js";
import { Icon } from "./parts.jsx";

export function AchievementsView() {
  const done = currentCase().student_done_count;
  const level = studentLevel(done);
  const left = tasksToNextLevel(done);
  return (
    <section class="achievements">
      <header class="section-head">
        <div>
          <h1>
            認識了 {level} 位夥伴
          </h1>
          <p>
            {left ? `再完成 ${left} 個任務，就會認識下一位。每 ${TASKS_PER_LEVEL} 個任務一位，共 ${MAX_LEVEL} 位。` : "所有的夥伴都到齊了！"}
          </p>
        </div>
      </header>
      <ul class="companions">
        {Array.from({ length: MAX_LEVEL }, (_, i) => {
          const n = i + 1;
          const isHere = n <= level;
          return (
            <li key={n} class={`companion${isHere ? "" : " is-locked"}${n === level ? " is-latest" : ""}`}>
              <span class="portrait">
                {isHere ? <img src={levelImage(n)} alt="" width="150" height="150" loading="lazy" /> : <Icon name="lock" />}
              </span>
              <strong>Level {n}</strong>
              <small>{n === level ? "最新的夥伴" : isHere ? "已認識" : `還要 ${(n - 1) * TASKS_PER_LEVEL - done} 個任務`}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
