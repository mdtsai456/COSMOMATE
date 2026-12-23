import { MAX_LEVEL } from "./progress.js";

export const levelImage = (level) => `/img/level${level}.webp`;

const LOCK = `
<span class="achievement-lock" aria-hidden="true">
  <svg viewBox="0 0 48 48">
<path d="M16 22v-6a8 8 0 0 1 16 0v6" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
<rect x="12" y="21" width="24" height="20" rx="4.5" fill="currentColor"/>
<circle cx="24" cy="29.5" r="2.4" fill="#eef1f4"/>
<path d="M24 32v5" stroke="#eef1f4" stroke-width="2.2" stroke-linecap="round"/>
  </svg>
</span>`;

export function achievementsSection(level) {
  const cards = Array.from({ length: MAX_LEVEL }, (_, i) => {
    const n = i + 1;
    const unlocked = n <= level;
    return `
      <article class="achievement-card${unlocked ? "" : " is-locked"}">
        <div class="achievement-frame">
          ${
            unlocked
              ? `<img src="${levelImage(n)}" alt="Level ${n}" />`
              : LOCK
          }
        </div>
        <p>Level ${n}</p>
        <small>${unlocked ? "已收集" : "未解鎖"}</small>
      </article>`;
  }).join("");
  return `
    <section class="achievement-section">
      <div class="task-section-head">
        <div>
          <h2>達成成就（${level} / ${MAX_LEVEL}）</h2>
          <p>完成任務可解鎖新的 Profile，目前已收集 ${level} 個</p>
        </div>
      </div>
      <div class="achievement-grid">${cards}</div>
    </section>`;
}
