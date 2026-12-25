import { MAX_LEVEL, TASKS_PER_LEVEL } from "./progress.js";

export const levelImage = (level) => `/img/level${level}.webp`;

const LOCK = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
    <rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
  </svg>`;

export function achievementsSection(level) {
  const cards = Array.from({ length: MAX_LEVEL }, (_, i) => {
    const n = i + 1;
    const unlocked = n <= level;
    return `
      <article class="achievement-card${unlocked ? "" : " is-locked"}">
        <div class="portrait">
          ${unlocked ? `<img src="${levelImage(n)}" alt="" width="150" height="150" loading="lazy" />` : LOCK}
        </div>
        <p>Level ${n}</p>
        <small>${unlocked ? "已收集" : "未解鎖"}</small>
      </article>`;
  }).join("");
  return `
    <section class="achievement-section">
      <header class="section-head">
        <div>
          <h2>達成成就</h2>
          <p>每完成 ${TASKS_PER_LEVEL} 個任務解鎖一位新夥伴，已收集 ${level} / ${MAX_LEVEL}</p>
        </div>
      </header>
      <div class="achievement-grid">${cards}</div>
    </section>`;
}
