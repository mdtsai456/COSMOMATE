import { levelImage } from "./achievements.js";
import { shortDay, todayKey } from "./dates.js";
import { escapeHtml } from "./html.js";
import { moodImage } from "./moods.js";
import { completion, studentLevel } from "./progress.js";
import { buildReport } from "./report.js";
import { caseTitle, selectedCase, state } from "./state.js";

const percent = (n) => (n == null ? "—" : `${Math.round(n * 100)}%`);

function signed(n) {
  if (n == null) return "—";
  const text = n.toFixed(1);
  return Number(text) > 0 ? `+${text}` : text;
}

function trendLabel(change) {
  if (change == null) return { dir: "flat", label: "資料不足" };
  if (Math.abs(change) < 0.15) return { dir: "flat", label: "→ 持平" };
  return change < 0 ? { dir: "down", label: "↓ 下降" } : { dir: "up", label: "↑ 上升" };
}

function volatilityLabel(index) {
  if (index == null) return "—";
  if (index < 0.35) return "低";
  return index < 0.7 ? "中" : "高";
}

function deltaChip(delta, { invert = false, asPct = false } = {}) {
  if (delta == null) return `<span class="status-delta is-flat">無前期資料</span>`;
  if (Math.abs(delta) < 0.015) return `<span class="status-delta is-flat">持平</span>`;
  const down = delta < 0;
  const bad = invert ? !down : down;
  const abs = asPct
    ? `${Math.round(Math.abs(delta) * 100)}%`
    : Math.abs(delta).toFixed(1);
  return `<span class="status-delta ${bad ? "is-down" : "is-up"}">${
    down ? "↓" : "↑"
  } ${abs}</span>`;
}

const CHART = { w: 520, h: 168, left: 44, right: 12, top: 14, bottom: 34 };
const PLOT_W = CHART.w - CHART.left - CHART.right;
const PLOT_H = CHART.h - CHART.top - CHART.bottom;

/** Draws `marks` over horizontal grid lines, with day labels thinned to fit. */
function chart({ label, ticks, marks, days, xAt }) {
  const { w, h, left, right } = CHART;
  const grid = ticks
    .map(
      ({ y, text }) => `
        <line x1="${left}" x2="${w - right}" y1="${y}" y2="${y}" stroke="#edf0f3" />
        <text x="${left - 8}" y="${y + 4}" text-anchor="end" fill="#8a8a94" font-size="11">${text}</text>`
    )
    .join("");
  const step = days.length > 16 ? 4 : days.length > 8 ? 2 : 1;
  const labels = days
    .map((key, i) =>
      i % step && i !== days.length - 1
        ? ""
        : `<text x="${xAt(i)}" y="${h - 8}" text-anchor="middle" fill="#8a8a94" font-size="11">${shortDay(key)}</text>`
    )
    .join("");
  return `<svg class="status-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${grid}${marks}${labels}</svg>`;
}

function ewmaChart(series) {
  const xAt = (i) => CHART.left + (i / (series.length - 1)) * PLOT_W;
  const yAt = (score) => CHART.top + ((2 - score) / 4) * PLOT_H;
  const points = series
    .map((d, i) => (d.ewma == null ? null : `${xAt(i)},${yAt(d.ewma)}`))
    .filter(Boolean)
    .join(" ");
  return chart({
    label: "情緒趨勢 EWMA",
    ticks: [-2, -1, 0, 1, 2].map((s) => ({ y: yAt(s), text: s > 0 ? `+${s}` : s })),
    marks: `<polyline fill="none" stroke="#27c4e8" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${points}" />`,
    days: series.map((d) => d.key),
    xAt,
  });
}

function taskBars(days) {
  const slot = PLOT_W / days.length;
  const barW = slot - (days.length > 20 ? 2 : 6);
  const xAt = (i) => CHART.left + (i + 0.5) * slot;
  const yAt = (rate) => CHART.top + (1 - rate) * PLOT_H;
  const bars = days.map((d, i) =>
    d.pct == null
      ? ""
      : `<rect x="${xAt(i) - barW / 2}" y="${yAt(d.pct)}" width="${barW}" height="${
          d.pct * PLOT_H
        }" rx="4" fill="#11365C" opacity="0.88" />`
  );
  return chart({
    label: "任務完成度",
    ticks: [0, 0.25, 0.5, 0.75, 1].map((rate) => ({ y: yAt(rate), text: percent(rate) })),
    marks: bars.join(""),
    days: days.map((d) => d.key),
    xAt,
  });
}

export function statusSection() {
  const selected = selectedCase();
  if (!selected) {
    return `
      <section class="status-section">
        <div class="task-section-head">
          <div>
            <h2>狀態追蹤</h2>
            <p>請先選擇 Case</p>
          </div>
        </div>
      </section>`;
  }

  const days = state.statusRangeDays;
  const report = buildReport({
    tasks: state.tasks,
    moods: state.moods,
    days,
    today: todayKey(),
  });
  const stats = completion(state.tasks);
  const trend = trendLabel(report.trend);
  const rangeOpts = [7, 14, 30]
    .map(
      (n) =>
        `<option value="${n}"${n === days ? " selected" : ""}>近 ${n} 天</option>`
    )
    .join("");
  const sharesHtml = report.moodShares
    .map(
      (m) => `
        <li>
          <img src="${moodImage(m.id)}" alt="" />
          <span>${m.label}</span>
          <span class="status-dist-track" aria-hidden="true">
            <span class="status-dist-fill status-dist-fill--${m.id}" style="width:${percent(
              m.share
            )}"></span>
          </span>
          <strong>${percent(m.share)}</strong>
        </li>`
    )
    .join("");

  return `
    <section class="status-section">
      <div class="task-section-head">
        <div class="status-title">
          <div class="status-title-avatar">
            <img src="${levelImage(studentLevel(stats.done))}" alt="" />
          </div>
          <div>
            <h2>學生情緒與任務追蹤報表</h2>
            <p>學生：${escapeHtml(selected.student_name)} · ${escapeHtml(caseTitle(selected))}</p>
          </div>
        </div>
        <div class="status-head-actions">
          <label class="status-range">
            <span class="sr-only">統計區間</span>
            <select id="status-range" aria-label="統計區間">${rangeOpts}</select>
          </label>
        </div>
      </div>
      <div class="status-kpi">
        <article class="status-card">
          <p class="stat-label">情緒趨勢</p>
          <p class="status-kpi-value is-${trend.dir}">${trend.label}</p>
          <p class="stat-sub">EWMA ${signed(report.ewmaLast)}</p>
        </article>
        <article class="status-card">
          <p class="stat-label">7日平均情緒</p>
          <p class="status-kpi-value">${signed(report.avg7)}</p>
          ${deltaChip(report.avg7Delta)}
        </article>
        <article class="status-card">
          <p class="stat-label">任務完成度</p>
          <p class="status-kpi-value">${percent(report.taskRate)}</p>
          ${deltaChip(report.taskDelta, { asPct: true })}
        </article>
        <article class="status-card">
          <p class="stat-label">負向情緒比例</p>
          <p class="status-kpi-value">${percent(report.negRatio)}</p>
          ${deltaChip(report.negRatioDelta, { invert: true, asPct: true })}
        </article>
        <article class="status-card">
          <p class="stat-label">情緒恢復率</p>
          <p class="status-kpi-value">${percent(report.recovery)}</p>
          ${deltaChip(report.recoveryDelta, { asPct: true })}
        </article>
      </div>
      <div class="status-charts">
        <article class="status-card">
          <div class="status-chart-head">
            <div>
              <p class="stat-label">情緒趨勢</p>
              <p class="stat-sub">EWMA</p>
            </div>
            <p class="status-chart-note">趨勢：${trend.label}</p>
          </div>
          ${
            report.hasMoods
              ? ewmaChart(report.series)
              : `<p class="mood-empty">這段期間還沒有心情紀錄</p>`
          }
        </article>
        <article class="status-card">
          <div class="status-chart-head">
            <div>
              <p class="stat-label">任務完成度</p>
              <p class="stat-sub">依每日截止任務計算 · 整體 ${stats.pct}%</p>
            </div>
          </div>
          ${taskBars(report.dailyTasks)}
        </article>
      </div>
      <div class="status-split">
        <article class="status-card">
          <p class="stat-label">情緒狀態分布</p>
          ${
            report.hasMoods
              ? `<ul class="status-dist">${sharesHtml}</ul>`
              : `<p class="mood-empty">尚無分布資料</p>`
          }
        </article>
        <article class="status-card">
          <p class="stat-label">情緒波動</p>
          <div class="status-vol">
            <p>波動程度：<strong>${volatilityLabel(report.volIndex)}</strong></p>
            <p>波動指數：<strong>${
              report.volIndex == null ? "—" : report.volIndex.toFixed(2)
            }</strong></p>
            <p>情緒變化：<strong>↕ ${report.changes} 次</strong></p>
            <p>情緒恢復：<strong>${percent(report.recovery)}</strong></p>
          </div>
        </article>
      </div>
    </section>`;
}
